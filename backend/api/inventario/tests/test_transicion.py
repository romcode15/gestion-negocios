from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal
from threading import Barrier
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.db import connection, connections, transaction
from django.test import TestCase, TransactionTestCase
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from accesos.models import Membresia
from api.common.access import resolver_contexto_negocio
from api.inventario.ampliaciones import aplicar_devolucion_historica, normalizar_lotes_devolucion
from api.inventario.exceptions import ConflictoInventario
from api.inventario.services import registrar_movimiento
from api.inventario.transicion import transicionar_stock_a_lotes
from catalogo.configuracion import preparar_configuracion
from catalogo.models import Producto
from inventario.lotes import disponibilidad_por_lotes
from inventario.models import (
    AsignacionMovimientoLote, AsignacionTransicionLote, Existencia, Lote, MovimientoInventario, SaldoLote,
    TransicionLotes,
)
from inventario.operaciones import aplicar_delta_bloqueado, bloquear_existencias
from tests.support.api import crear_rol
from tests.support.factories import crear_dos_negocios
from tests.support.fase2 import crear_movimiento_prueba, crear_producto_prueba

D = Decimal
LOTES = [
    {"codigo": "F-01", "fecha_vencimiento": "2027-12-31", "cantidad": "20.000"},
    {"codigo": "F-02", "fecha_vencimiento": "2028-12-31", "cantidad": "80.000"},
]


class BaseTransicion:
    @classmethod
    def preparar(cls):
        cls.a, cls.b = crear_dos_negocios()
        cls.config = preparar_configuracion(cls.a.negocio)
        cls.config.lotes = cls.config.vencimientos = True
        cls.config.save()
        cls.contexto = resolver_contexto_negocio(cls.a.administrador, cls.a.negocio.pk)

    def version_config(self):
        from catalogo.models import ConfiguracionProductos
        return ConfiguracionProductos.objects.get(negocio=self.a.negocio).version

    def producto_con_stock(self, cantidad="100", **datos):
        producto = crear_producto_prueba(self.a.negocio, **datos)
        if D(cantidad):
            crear_movimiento_prueba(producto, self.a.administrador, tipo="entrada", cantidad=D(cantidad))
        return producto

    def transicionar(self, producto, **cambios):
        existencia = Existencia.objects.get(producto=producto)
        datos = {
            "producto_id": producto.pk, "version_esperada": existencia.version,
            "configuracion_version_esperada": self.version_config(), "unidad_esperada": "unidad",
            "clave_operacion": uuid4(), "motivo": "Identificación del stock existente",
            "control_vencimiento": True, "lotes": [dict(lote) for lote in LOTES],
        }
        datos.update(cambios)
        return transicionar_stock_a_lotes(self.contexto, **datos)

    def estado(self, producto):
        existencia = Existencia.objects.get(producto=producto)
        producto.refresh_from_db()
        return (
            existencia.pk, existencia.cantidad, existencia.version, producto.control_lotes,
            producto.control_vencimiento, MovimientoInventario.objects.count(), Lote.objects.count(),
            TransicionLotes.objects.count(), AsignacionTransicionLote.objects.count(),
            sorted(SaldoLote.objects.values_list("lote__codigo", "cantidad", "version")),
        )


class TransicionTests(BaseTransicion, TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.preparar()

    def test_transicion_conserva_saldo_ids_historial_y_versiona_una_vez(self):
        producto = self.producto_con_stock()
        existencia_id = Existencia.objects.get(producto=producto).pk
        movimientos = list(MovimientoInventario.objects.values_list("pk", flat=True))
        transicion = self.transicionar(producto)

        existencia = Existencia.objects.get(producto=producto)
        self.assertEqual((existencia.pk, existencia.cantidad, existencia.version), (existencia_id, 100, 2))
        self.assertEqual(list(MovimientoInventario.objects.values_list("pk", flat=True)), movimientos)
        self.assertEqual((transicion.cantidad, transicion.version_anterior, transicion.version_posterior), (100, 1, 2))
        producto.refresh_from_db()
        self.assertEqual((producto.control_lotes, producto.control_vencimiento), (True, True))
        self.assertEqual([(a.codigo, a.fecha_vencimiento, a.cantidad) for a in transicion.asignaciones.order_by("id")],
                         [("F-01", date(2027, 12, 31), 20), ("F-02", date(2028, 12, 31), 80)])
        self.assertEqual(list(SaldoLote.objects.order_by("lote__codigo").values_list("cantidad", "version")),
                         [(20, 1), (80, 1)])
        # Conciliación del contrato: versión = movimientos + transiciones y suma de lotes = existencia.
        self.assertEqual(existencia.version, producto.movimientos.count() + TransicionLotes.objects.count())
        self.assertEqual(sum(SaldoLote.objects.values_list("cantidad", flat=True)), existencia.cantidad)
        self.assertFalse(AsignacionMovimientoLote.objects.exists())

    def test_repeticion_idempotente_no_redistribuye_y_claves_incompatibles_son_conflicto(self):
        producto = self.producto_con_stock()
        clave = uuid4()
        primera = self.transicionar(producto, clave_operacion=clave)
        despues = self.estado(producto)
        repetida = self.transicionar(
            producto, clave_operacion=clave, version_esperada=1,
            lotes=[{"cantidad": "80", "codigo": " F-02 ", "fecha_vencimiento": date(2028, 12, 31)},
                   {"cantidad": "20", "codigo": "F-01", "fecha_vencimiento": "2027-12-31"}])
        self.assertEqual(repetida.pk, primera.pk)
        self.assertEqual(self.estado(producto), despues)
        for cambios in ({"motivo": "Otro motivo"}, {"lotes": [dict(LOTES[0], cantidad="100.000")]},
                        {"control_vencimiento": False}):
            with self.subTest(cambios=cambios), self.assertRaises(ConflictoInventario):
                self.transicionar(producto, clave_operacion=clave, version_esperada=1, **cambios)
        with self.assertRaises(ConflictoInventario):
            self.transicionar(producto, version_esperada=2)  # clave nueva sobre producto ya transicionado
        self.assertEqual(self.estado(producto), despues)

    def test_suma_incompleta_excesiva_y_datos_invalidos_no_dejan_cambios(self):
        producto = self.producto_con_stock()
        antes = self.estado(producto)
        casos = [
            ({"lotes": [dict(LOTES[0])]}, "lotes"),
            ({"lotes": [dict(LOTES[0]), dict(LOTES[1], cantidad="80.001")]}, "lotes"),
            ({"lotes": []}, "lotes"),
            ({"lotes": None}, "lotes"),
            ({"lotes": [dict(LOTES[0]), dict(LOTES[0])]}, "lotes.1.codigo"),
            ({"lotes": [dict(LOTES[0], cantidad="0")]}, "lotes.0.cantidad"),
            ({"lotes": [dict(LOTES[0], cantidad="-20"), dict(LOTES[1], cantidad="120")]}, "lotes.0.cantidad"),
            ({"lotes": [dict(LOTES[0], fecha_vencimiento=None), dict(LOTES[1])]}, "lotes.0.fecha_vencimiento"),
            ({"lotes": [dict(LOTES[0], lote_id=1), dict(LOTES[1])]}, "lotes.0.lote_id"),
            ({"lotes": [dict(LOTES[0], extra=1), dict(LOTES[1])]}, "lotes.0.extra"),
            ({"lotes": [dict(LOTES[0], fecha_vencimiento="31/12/2027"), dict(LOTES[1])]},
             "lotes.0.fecha_vencimiento"),
            ({"control_vencimiento": "true"}, "control_vencimiento"),
            ({"motivo": "  "}, "motivo"),
            ({"clave_operacion": "no"}, "clave_operacion"),
            ({"unidad_esperada": "xx"}, "unidad_esperada"),
            ({"version_esperada": True}, "version_esperada"),
            ({"producto_id": 999999}, "producto_id"),
        ]
        for cambios, campo in casos:
            with self.subTest(cambios=cambios), self.assertRaises(ValidationError) as error:
                self.transicionar(producto, **cambios)
            self.assertIn(campo, error.exception.detail)
        for cambios in ({"version_esperada": 0}, {"configuracion_version_esperada": 99}, {"unidad_esperada": "kg"}):
            with self.subTest(cambios=cambios), self.assertRaises(ConflictoInventario):
                self.transicionar(producto, **cambios)
        self.assertEqual(self.estado(producto), antes)

    def test_saldo_cero_usa_lista_vacia_y_vencimiento_opcional(self):
        vacio = self.producto_con_stock("0")
        with self.assertRaises(ValidationError):
            self.transicionar(vacio)
        transicion = self.transicionar(vacio, lotes=[], control_vencimiento=False)
        self.assertEqual((transicion.cantidad, transicion.version_posterior, transicion.asignaciones.count()), (0, 1, 0))
        sin_fecha = self.producto_con_stock("10")
        self.transicionar(sin_fecha, control_vencimiento=False, lotes=[{"codigo": "S", "cantidad": "10"}])
        self.assertEqual(SaldoLote.objects.get(lote__producto=sin_fecha).lote.fecha_vencimiento, None)

    def test_negocio_sin_capacidades_y_producto_ajeno(self):
        producto = self.producto_con_stock()
        self.config.vencimientos = False
        self.config.save()
        version = self.version_config()
        with self.assertRaises(ValidationError) as error:
            self.transicionar(producto, configuracion_version_esperada=version)
        self.assertIn("control_vencimiento", error.exception.detail)
        self.config.lotes = False
        self.config.save()
        with self.assertRaises(ValidationError) as error:
            self.transicionar(producto, configuracion_version_esperada=self.version_config(), control_vencimiento=False)
        self.assertIn("configuracion", error.exception.detail)
        self.config.lotes = self.config.vencimientos = True
        self.config.save()
        otro = crear_producto_prueba(self.b.negocio)
        with self.assertRaises(ValidationError) as error:
            self.transicionar(otro)
        self.assertIn("producto_id", error.exception.detail)
        self.assertFalse(TransicionLotes.objects.exists())

    def test_despues_de_la_transicion_las_operaciones_exigen_lotes_y_conservan_trazabilidad(self):
        producto = self.producto_con_stock()
        self.transicionar(producto)
        version = Existencia.objects.get(producto=producto).version
        base = {"producto_id": producto.pk, "motivo": "Operación", "clave_operacion": uuid4(),
                "configuracion_version_esperada": self.version_config(), "unidad_esperada": "unidad",
                "version_esperada": version}
        with self.assertRaises(ValidationError):
            registrar_movimiento(self.contexto, tipo="entrada", cantidad="1", **base)
        lote = Lote.objects.get(codigo="F-01")
        movimiento = registrar_movimiento(
            self.contexto, tipo="salida", cantidad="5", lotes=[{"lote_id": lote.pk, "cantidad": "5"}], **base)
        self.assertEqual((movimiento.saldo_posterior, SaldoLote.objects.get(lote=lote).cantidad), (95, 15))
        existencia = Existencia.objects.get(producto=producto)
        self.assertEqual(existencia.version, producto.movimientos.count() + TransicionLotes.objects.count())

    def test_producto_creado_con_control_completa_politica_y_con_lotes_es_inmutable(self):
        controlado = crear_producto_prueba(self.a.negocio, control_lotes=True)
        transicion = self.transicionar(controlado, lotes=[], control_vencimiento=True)
        controlado.refresh_from_db()
        self.assertEqual((controlado.control_vencimiento, transicion.version_posterior), (True, 1))
        con_lotes = crear_producto_prueba(self.a.negocio, control_lotes=True)
        Lote.objects.create(negocio=self.a.negocio, producto=con_lotes, codigo="L")
        with self.assertRaises(ConflictoInventario):
            self.transicionar(con_lotes, lotes=[])

    def test_devolucion_historica_exige_lotes_verificables_y_no_inventa_lote(self):
        producto = self.producto_con_stock()
        self.transicionar(producto, lotes=[dict(LOTES[0], cantidad="40"), dict(LOTES[1], cantidad="60")])
        vencido = Lote.objects.create(negocio=self.a.negocio, producto=producto, codigo="VIEJO",
                                      fecha_vencimiento=date(2020, 1, 1))
        SaldoLote.objects.create(negocio=self.a.negocio, producto=producto, lote=vencido)

        def devolver(lotes, delta=D("3")):
            with transaction.atomic():
                existencia = bloquear_existencias(self.a.negocio.pk, [producto.pk])[producto.pk]
                movimiento = aplicar_delta_bloqueado(
                    self.contexto, existencia, tipo="entrada", delta=delta, motivo="Devolución histórica",
                    clave_operacion=uuid4(), huella_solicitud="a" * 64)
                return aplicar_devolucion_historica(movimiento, producto, normalizar_lotes_devolucion(lotes))

        antes = self.estado(producto)
        for lotes in ([{"codigo": "NUEVO", "cantidad": "2"}], [{"lote_id": vencido.pk, "cantidad": "2"}],
                      [{"codigo": "SIN", "cantidad": "3"}]):
            with self.subTest(lotes=lotes), self.assertRaises(ValidationError):
                devolver(lotes)
        self.assertEqual(self.estado(producto), antes)  # sin fecha en producto que la exige, o suma distinta
        asignaciones = devolver([{"lote_id": vencido.pk, "cantidad": "1"},
                                 {"codigo": "REC", "fecha_vencimiento": "2030-01-01", "cantidad": "2"}])
        self.assertTrue(all(a.devolucion_historica and a.cantidad > 0 for a in asignaciones))
        producto.refresh_from_db()
        # Restaurar stock vencido no lo vuelve vendible.
        disponibilidad = disponibilidad_por_lotes(producto, hoy=date(2026, 12, 5))
        self.assertEqual((disponibilidad["fisica"], disponibilidad["no_vendible"]), (103, 1))


class TransicionApiTests(BaseTransicion, TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.preparar()

    def cliente(self, *permisos):
        usuario = get_user_model().objects.create_user(username=f"op-{uuid4().hex[:10]}")
        Membresia.objects.create(negocio=self.a.negocio, usuario=usuario, rol=crear_rol(self.a.negocio, usuario.username, permisos))
        cliente = APIClient()
        cliente.force_authenticate(usuario)
        return cliente

    def url(self, producto):
        return f"/api/v1/negocios/{self.a.negocio.pk}/productos/{producto.pk}/transicion-lotes/"

    def cuerpo(self, producto, **cambios):
        datos = {
            "version_esperada": Existencia.objects.get(producto=producto).version,
            "configuracion_version_esperada": self.version_config(), "unidad_esperada": "unidad",
            "clave_operacion": str(uuid4()), "motivo": "Identificación del stock existente",
            "control_vencimiento": True, "lotes": LOTES,
        }
        return dict(datos, **cambios)

    def test_post_y_get_con_permisos_minimos_y_formato_normativo(self):
        producto = self.producto_con_stock()
        clave = str(uuid4())
        escribir = self.cliente("transicionar_lotes")
        respuesta = escribir.post(self.url(producto), self.cuerpo(producto, clave_operacion=clave), format="json")
        self.assertEqual(respuesta.status_code, 201, respuesta.content)
        datos = respuesta.data
        self.assertEqual({k: datos[k] for k in ("cantidad", "version_anterior", "version_posterior",
                                                "control_vencimiento", "clave_operacion", "producto_id")},
                         {"cantidad": "100.000", "version_anterior": 1, "version_posterior": 2,
                          "control_vencimiento": True, "clave_operacion": clave, "producto_id": producto.pk})
        self.assertEqual(set(datos), {"id", "negocio_id", "producto_id", "usuario", "motivo", "clave_operacion",
                                      "cantidad", "version_anterior", "version_posterior", "control_vencimiento",
                                      "lotes", "creado_en"})
        self.assertEqual([(f["codigo"], f["cantidad"], f["fecha_vencimiento"]) for f in datos["lotes"]],
                         [("F-01", "20.000", "2027-12-31"), ("F-02", "80.000", "2028-12-31")])
        self.assertEqual({f["lote_id"] for f in datos["lotes"]}, set(Lote.objects.values_list("pk", flat=True)))
        repetida = escribir.post(self.url(producto), self.cuerpo(producto, clave_operacion=clave, version_esperada=1),
                                 format="json")
        self.assertEqual((repetida.status_code, repetida.data["id"]), (201, datos["id"]))
        conflicto = escribir.post(self.url(producto), self.cuerpo(producto, version_esperada=2), format="json")
        self.assertEqual((conflicto.status_code, conflicto.data["code"]), (409, "conflict"))
        for permiso in ("transicionar_lotes", "consultar_existencias"):
            lectura = self.cliente(permiso).get(self.url(producto))
            self.assertEqual((lectura.status_code, lectura.data["id"]), (200, datos["id"]), permiso)
        self.assertEqual(self.cliente("consultar_existencias").post(self.url(producto), self.cuerpo(producto), format="json").status_code, 403)
        self.assertEqual(self.cliente("ajustar_inventario").get(self.url(producto)).status_code, 403)
        self.assertEqual(APIClient().get(self.url(producto)).status_code, 403)

    def test_errores_404_400_y_metodos(self):
        producto = self.producto_con_stock()
        ajeno = crear_producto_prueba(self.b.negocio)
        cliente = self.cliente("transicionar_lotes")
        self.assertEqual(cliente.get(self.url(producto)).status_code, 404)  # todavía sin transición
        self.assertEqual(cliente.get(self.url(ajeno)).status_code, 404)
        self.assertEqual(cliente.post(self.url(ajeno), self.cuerpo(producto), format="json").status_code, 404)
        self.assertEqual(cliente.get(self.url(producto), {"x": 1}).status_code, 400)
        self.assertEqual(cliente.put(self.url(producto), {}, format="json").status_code, 405)
        cuerpo = self.cuerpo(producto)
        for cambios in ({"extra": 1}, {"control_vencimiento": "true"}, {"lotes": "no"}, {"unidad_esperada": "xx"},
                        {"version_esperada": "1"}, {"lotes": [{}] * 101}):
            self.assertEqual(cliente.post(self.url(producto), dict(cuerpo, **cambios), format="json").status_code, 400, cambios)
        faltante = {k: v for k, v in cuerpo.items() if k != "motivo"}
        self.assertEqual(cliente.post(self.url(producto), faltante, format="json").status_code, 400)
        error = cliente.post(self.url(producto), dict(cuerpo, lotes=[LOTES[0], dict(LOTES[1], cantidad="0.000")]),
                             format="json")
        self.assertIn("lotes.1.cantidad", error.data["errors"])
        self.assertFalse(TransicionLotes.objects.exists())


class ConcurrenciaTransicionTests(BaseTransicion, TransactionTestCase):
    def en_paralelo(self, operaciones):
        barrera = Barrier(len(operaciones), timeout=10)

        def ejecutar(operacion):
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '10s'")
                barrera.wait()
                try:
                    return operacion()
                except (ValidationError, ConflictoInventario) as error:
                    return error
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=len(operaciones)) as pool:
            return list(pool.map(ejecutar, operaciones, timeout=30))

    def test_misma_solicitud_simultanea_confirma_una_sola_transicion(self):
        self.preparar()
        producto = self.producto_con_stock()
        clave, version, config = uuid4(), Existencia.objects.get(producto=producto).version, self.version_config()
        resultados = self.en_paralelo([lambda: self.transicionar(
            producto, clave_operacion=clave, version_esperada=version, configuracion_version_esperada=config)] * 2)
        self.assertTrue(all(isinstance(r, TransicionLotes) for r in resultados), resultados)
        self.assertEqual(resultados[0].pk, resultados[1].pk)
        self.assertEqual((TransicionLotes.objects.count(), Lote.objects.count(), AsignacionTransicionLote.objects.count()),
                         (1, 2, 2))
        self.assertEqual(Existencia.objects.get(producto=producto).version, 2)

    def test_transicion_contra_entrada_o_salida_no_deja_estado_intermedio(self):
        self.preparar()
        for tipo in ("entrada", "salida"):
            with self.subTest(tipo=tipo):
                producto = self.producto_con_stock()
                version, config = Existencia.objects.get(producto=producto).version, self.version_config()
                movimiento = lambda: registrar_movimiento(
                    self.contexto, producto_id=producto.pk, tipo=tipo, cantidad="1", motivo="Carrera",
                    clave_operacion=uuid4(), version_esperada=version)
                resultados = self.en_paralelo([
                    lambda: self.transicionar(producto, version_esperada=version, configuracion_version_esperada=config),
                    movimiento,
                ])
                transiciones = TransicionLotes.objects.filter(producto=producto).count()
                existencia = Existencia.objects.get(producto=producto)
                producto.refresh_from_db()
                saldos = list(SaldoLote.objects.filter(producto=producto).values_list("cantidad", flat=True))
                if transiciones:  # ganó la transición: el movimiento sin lotes ya no es válido
                    self.assertEqual((existencia.cantidad, existencia.version, producto.control_lotes), (100, 2, True))
                    self.assertEqual(sum(saldos), existencia.cantidad)
                    self.assertFalse(isinstance(resultados[1], MovimientoInventario))
                else:  # ganó el movimiento: la versión cambió y la transición pierde sin escribir nada
                    self.assertIsInstance(resultados[0], ConflictoInventario)
                    self.assertEqual((producto.control_lotes, saldos, existencia.version), (False, [], 2))
                    self.assertEqual(existencia.cantidad, 101 if tipo == "entrada" else 99)
                self.assertEqual(AsignacionTransicionLote.objects.filter(producto=producto).count(), 2 * transiciones)
