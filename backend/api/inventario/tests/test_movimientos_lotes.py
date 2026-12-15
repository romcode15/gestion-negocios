from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal
from threading import Barrier
from uuid import uuid4

from django.db import connection, connections
from django.test import TestCase, TransactionTestCase
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from api.common.access import resolver_contexto_negocio
from api.inventario.exceptions import ConflictoInventario
from api.inventario.services import registrar_movimiento
from catalogo.configuracion import preparar_configuracion
from catalogo.models import ConfiguracionProductos, Presentacion
from inventario.models import AsignacionMovimientoLote, Existencia, Lote, MovimientoInventario, SaldoLote
from inventario.tests.test_lotes import preparar_lotes
from tests.support.factories import crear_dos_negocios
from tests.support.fase2 import crear_producto_prueba

D = Decimal


def configurar(negocio):
    configuracion = preparar_configuracion(negocio)
    configuracion.presentaciones = configuracion.lotes = configuracion.vencimientos = True
    configuracion.unidades_habilitadas = ["unidad", "kg", "g", "litro"]
    configuracion.save()
    return configuracion


class BaseMovimientosLotes:
    @classmethod
    def preparar(cls):
        cls.a, cls.b = crear_dos_negocios()
        cls.configuracion = configurar(cls.a.negocio)
        cls.contexto = resolver_contexto_negocio(cls.a.administrador, cls.a.negocio.pk)

    def version_configuracion(self):
        return ConfiguracionProductos.objects.get(negocio=self.a.negocio).version

    def producto_lotes(self, **datos):
        datos.setdefault("control_lotes", True)
        return preparar_lotes(self.a.negocio, **datos)

    def presentacion(self, producto, nombre="Caja de 12", factor="12"):
        return Presentacion.objects.create(
            negocio=self.a.negocio, producto=producto, nombre=nombre, factor=D(factor), precio_venta=D("0"))

    def mover(self, producto, tipo="entrada", **cambios):
        datos = {
            "producto_id": producto.pk, "tipo": tipo, "motivo": "Prueba F4", "clave_operacion": uuid4(),
            "configuracion_version_esperada": self.version_configuracion(), "unidad_esperada": producto.unidad,
        }
        if tipo == "ajuste":
            datos["stock_objetivo"] = "0"
        else:
            datos["cantidad"] = "1"
        datos.update(cambios)
        return registrar_movimiento(self.contexto, **datos)

    def existencia(self, producto):
        return Existencia.objects.get(producto=producto)

    def saldo(self, codigo, producto):
        return SaldoLote.objects.get(lote__producto=producto, lote__codigo=codigo)


class MovimientosConPresentacionTests(BaseMovimientosLotes, TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.preparar()

    def test_presentacion_convierte_y_guarda_snapshots_firmados(self):
        producto = crear_producto_prueba(self.a.negocio)
        caja = self.presentacion(producto)
        entrada = self.mover(producto, cantidad="2.000", presentacion_id=caja.pk, factor_esperado="12.000000")
        salida = self.mover(producto, "salida", cantidad="0.500", presentacion_id=caja.pk, factor_esperado="12")
        self.assertEqual((entrada.cantidad, entrada.cantidad_operacion, entrada.factor_conversion), (24, 2, 12))
        self.assertEqual((entrada.presentacion_id, entrada.presentacion_nombre, entrada.unidad_operacion),
                         (caja.pk, "Caja de 12", "unidad"))
        self.assertEqual((salida.cantidad, salida.cantidad_operacion, salida.saldo_posterior), (-6, D("-0.5"), 18))
        self.assertEqual(self.existencia(producto).version, 2)
        self.assertFalse(entrada.asignaciones_lote.exists())

    def test_unidad_de_operacion_compatible_y_conversiones_imposibles(self):
        kg = crear_producto_prueba(self.a.negocio, unidad="kg")
        movimiento = self.mover(kg, cantidad="500.000", unidad_operacion="g")
        self.assertEqual((movimiento.cantidad, movimiento.unidad_operacion, movimiento.factor_conversion,
                          movimiento.presentacion_id), (D("0.5"), "g", D("0.001"), None))
        unidades = crear_producto_prueba(self.a.negocio)
        media = self.presentacion(unidades, "Media", "0.5")
        casos = [
            (kg, {"unidad_operacion": "litro"}, "unidad_operacion"),
            (kg, {"unidad_operacion": "ml"}, "unidad_operacion"),
            (kg, {"cantidad": "0.0004", "unidad_operacion": "g"}, "cantidad"),
            (unidades, {"cantidad": "1", "presentacion_id": media.pk, "factor_esperado": "0.5"}, "cantidad"),
            (unidades, {"presentacion_id": 999999, "factor_esperado": "1"}, "presentacion_id"),
            (unidades, {"presentacion_id": media.pk, "unidad_operacion": "unidad", "factor_esperado": "0.5"},
             "unidad_operacion"),
        ]
        for producto, cambios, campo in casos:
            with self.subTest(cambios=cambios), self.assertRaises(ValidationError) as error:
                self.mover(producto, **cambios)
            self.assertIn(campo, error.exception.detail)
        self.assertEqual(MovimientoInventario.objects.count(), 1)

    def test_valores_esperados_obligatorios_y_conflictos(self):
        producto = crear_producto_prueba(self.a.negocio)
        caja = self.presentacion(producto)
        for cambios, campo in [
            ({"configuracion_version_esperada": None}, "configuracion_version_esperada"),
            ({"unidad_esperada": None}, "unidad_esperada"),
            ({"factor_esperado": None}, "factor_esperado"),
        ]:
            datos = dict({"presentacion_id": caja.pk, "factor_esperado": "12"}, **cambios)
            with self.subTest(cambios=cambios), self.assertRaises(ValidationError) as error:
                self.mover(producto, **datos)
            self.assertIn(campo, error.exception.detail)
        for cambios in [{"configuracion_version_esperada": 777}, {"unidad_esperada": "kg"},
                        {"factor_esperado": "11.000000"}, {"version_esperada": 5}]:
            with self.subTest(cambios=cambios), self.assertRaises(ConflictoInventario):
                self.mover(producto, **dict({"presentacion_id": caja.pk, "factor_esperado": "12"}, **cambios))
        self.assertEqual(MovimientoInventario.objects.count(), 0)

    def test_capacidad_apagada_y_presentacion_inactiva(self):
        producto = crear_producto_prueba(self.a.negocio)
        caja = self.presentacion(producto)
        caja.activo = False
        caja.save()
        with self.assertRaises(ValidationError) as error:
            self.mover(producto, presentacion_id=caja.pk, factor_esperado="12")
        self.assertIn("presentacion_id", error.exception.detail)

    def test_ajuste_rechaza_presentacion_y_guarda_unidad_base(self):
        producto = crear_producto_prueba(self.a.negocio)
        caja = self.presentacion(producto)
        for cambios in ({"presentacion_id": caja.pk}, {"unidad_operacion": "unidad"}, {"factor_esperado": "1"}):
            with self.assertRaises(ValidationError):
                self.mover(producto, "ajuste", stock_objetivo="3", version_esperada=0, **cambios)
        ajuste = self.mover(producto, "ajuste", stock_objetivo="3", version_esperada=0)
        self.assertEqual((ajuste.cantidad_operacion, ajuste.unidad_operacion, ajuste.factor_conversion),
                         (3, "unidad", 1))

    def test_solicitud_f2_conserva_snapshots_nulos(self):
        producto = crear_producto_prueba(self.a.negocio)
        movimiento = registrar_movimiento(
            self.contexto, producto_id=producto.pk, tipo="entrada", cantidad="2", motivo="F2", clave_operacion=uuid4())
        self.assertIsNone(movimiento.cantidad_operacion)
        self.assertIsNone(movimiento.unidad_operacion)


class MovimientosPorLoteTests(BaseMovimientosLotes, TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.preparar()

    def entrar(self, producto, lotes, **cambios):
        version = self.existencia(producto).version
        total = sum(D(f["cantidad"]) for f in lotes)
        return self.mover(producto, cantidad=str(total), version_esperada=version, lotes=lotes, **cambios)

    def estado(self, producto):
        return (
            Existencia.objects.get(producto=producto).cantidad, Existencia.objects.get(producto=producto).version,
            sorted(SaldoLote.objects.filter(producto=producto).values_list("lote__codigo", "cantidad", "version")),
            MovimientoInventario.objects.count(), AsignacionMovimientoLote.objects.count(), Lote.objects.count(),
        )

    def test_entrada_con_lotes_nuevos_y_existentes_concilia_todo(self):
        producto = self.producto_lotes()
        entrada = self.entrar(producto, [
            {"codigo": "A", "fecha_vencimiento": date(2030, 1, 1), "cantidad": "5"},
            {"codigo": "B", "fecha_vencimiento": "2031-02-02", "cantidad": "3"},
        ])
        lote_a = Lote.objects.get(producto=producto, codigo="A")
        self.entrar(producto, [{"lote_id": lote_a.pk, "cantidad": "2"}])
        self.assertEqual(entrada.cantidad, 8)
        self.assertEqual([(a.codigo, a.cantidad, a.saldo_anterior, a.saldo_posterior)
                          for a in entrada.asignaciones_lote.all()], [("A", 5, 0, 5), ("B", 3, 0, 3)])
        existencia, version, saldos, movimientos, asignaciones, _ = self.estado(producto)
        self.assertEqual((existencia, version, movimientos, asignaciones), (10, 2, 2, 3))
        self.assertEqual(saldos, [("A", 7, 2), ("B", 3, 1)])
        self.assertEqual(sum(s[1] for s in saldos), existencia)

    def test_presentacion_con_lotes_expresados_en_base(self):
        producto = self.producto_lotes()
        caja = self.presentacion(producto)
        entrada = self.mover(
            producto, cantidad="1.000", presentacion_id=caja.pk, factor_esperado="12.000000", version_esperada=0,
            lotes=[{"codigo": "F-03", "fecha_vencimiento": "2029-12-31", "cantidad": "12.000"}],
        )
        self.assertEqual((entrada.cantidad, entrada.cantidad_operacion), (12, 1))
        self.assertEqual(self.saldo("F-03", producto).cantidad, 12)
        with self.assertRaises(ValidationError) as error:
            self.mover(producto, cantidad="1.000", presentacion_id=caja.pk, factor_esperado="12", version_esperada=1,
                       lotes=[{"codigo": "F-03", "fecha_vencimiento": "2029-12-31", "cantidad": "1.000"}])
        self.assertIn("lotes", error.exception.detail)

    def test_producto_controlado_exige_version_y_lotes_y_basico_los_rechaza(self):
        producto = self.producto_lotes()
        basico = crear_producto_prueba(self.a.negocio)
        lote = [{"codigo": "A", "fecha_vencimiento": "2030-01-01", "cantidad": "1"}]
        casos = [
            (producto, {}, "lotes"),
            (producto, {"lotes": []}, "lotes"),
            (producto, {"lotes": lote}, "version_esperada"),
            (producto, {"lotes": lote, "version_esperada": 0, "configuracion_version_esperada": None},
             "configuracion_version_esperada"),
            (producto, {"lotes": lote, "version_esperada": 0, "unidad_esperada": None}, "unidad_esperada"),
            (basico, {"lotes": lote, "version_esperada": 0}, "lotes"),
        ]
        for objetivo, cambios, campo in casos:
            with self.subTest(cambios=cambios), self.assertRaises(ValidationError) as error:
                self.mover(objetivo, **cambios)
            self.assertIn(campo, error.exception.detail)
        self.assertEqual(self.estado(producto)[3:], (0, 0, 0))

    def test_forma_de_lotes_y_rutas_planas_de_error(self):
        producto = self.producto_lotes()
        valido = {"codigo": "A", "fecha_vencimiento": "2030-01-01", "cantidad": "1"}
        casos = [
            ([valido, {"lote_id": 1, "codigo": "B", "cantidad": "1"}], "lotes.1.lote_id"),
            ([valido, {"codigo": "A", "fecha_vencimiento": "2030-01-01", "cantidad": "1"}], "lotes.1.codigo"),
            ([valido, {"codigo": "B", "fecha_vencimiento": "2030-01-01", "cantidad": "0"}], "lotes.1.cantidad"),
            ([valido, {"codigo": "B", "fecha_vencimiento": "2030-01-01", "cantidad": "-1"}], "lotes.1.cantidad"),
            ([valido, {"codigo": "B", "fecha_vencimiento": "2030-01-01", "cantidad": "1.0001"}], "lotes.1.cantidad"),
            ([valido, {"codigo": "B", "fecha_vencimiento": "30/01/2030", "cantidad": "1"}],
             "lotes.1.fecha_vencimiento"),
            ([valido, {"codigo": "B", "fecha_vencimiento": "2030-01-01", "cantidad": "1", "extra": 1}], "lotes.1.extra"),
            ([valido, {"lote_id": 5, "fecha_vencimiento": "2030-01-01", "cantidad": "1"}],
             "lotes.1.fecha_vencimiento"),
            ([valido, "texto"], "lotes.1"),
            ([dict(valido, cantidad=1)], "lotes.0.cantidad"),
            ([dict(valido, codigo="   ")], "lotes.0.codigo"),
            ([valido] * 101, "lotes"),
        ]
        for lotes, ruta in casos:
            with self.subTest(ruta=ruta), self.assertRaises(ValidationError) as error:
                self.mover(producto, cantidad="2", version_esperada=0, lotes=lotes)
            self.assertIn(ruta, error.exception.detail)
        self.assertEqual(self.estado(producto)[3:], (0, 0, 0))

    def test_producto_con_vencimiento_exige_fecha_en_lote_nuevo(self):
        producto = self.producto_lotes(control_vencimiento=True)
        with self.assertRaises(ValidationError) as error:
            self.mover(producto, cantidad="1", version_esperada=0, lotes=[{"codigo": "A", "cantidad": "1"}])
        self.assertIn("lotes.0.fecha_vencimiento", error.exception.detail)
        self.assertEqual(self.estado(producto)[3:], (0, 0, 0))

    def test_suma_distinta_de_la_cantidad_base_no_deja_cambios(self):
        producto = self.producto_lotes()
        with self.assertRaises(ValidationError) as error:
            self.mover(producto, cantidad="5", version_esperada=0,
                       lotes=[{"codigo": "A", "fecha_vencimiento": "2030-01-01", "cantidad": "4"}])
        self.assertIn("lotes", error.exception.detail)
        self.assertEqual(self.estado(producto)[3:], (0, 0, 0))

    def test_fallo_en_ultima_asignacion_revierte_total_lotes_y_lotes_nuevos(self):
        producto = self.producto_lotes()
        otro = self.producto_lotes()
        ajeno = Lote.objects.create(negocio=self.a.negocio, producto=otro, codigo="X")
        SaldoLote.objects.create(negocio=self.a.negocio, producto=otro, lote=ajeno)
        self.entrar(producto, [{"codigo": "A", "fecha_vencimiento": "2030-01-01", "cantidad": "5"}])
        antes = self.estado(producto)
        lote_a = Lote.objects.get(producto=producto, codigo="A")
        casos = [
            ("entrada", [{"codigo": "NUEVO", "fecha_vencimiento": "2030-01-01", "cantidad": "1"},
                         {"lote_id": ajeno.pk, "cantidad": "1"}], "lotes.1.lote_id"),
            ("entrada", [{"codigo": "NUEVO", "fecha_vencimiento": "2030-01-01", "cantidad": "1"},
                         {"codigo": "A", "fecha_vencimiento": "2031-01-01", "cantidad": "1"}],
             "lotes.1.fecha_vencimiento"),
            ("salida", [{"lote_id": lote_a.pk, "cantidad": "2"}, {"lote_id": ajeno.pk, "cantidad": "2"}],
             "lotes.1.lote_id"),
            ("salida", [{"lote_id": lote_a.pk, "cantidad": "6"}], "cantidad"),
        ]
        for tipo, lotes, ruta in casos:
            total = str(sum(D(f["cantidad"]) for f in lotes))
            with self.subTest(lotes=lotes), self.assertRaises(ValidationError) as error:
                self.mover(producto, tipo, cantidad=total, version_esperada=1, lotes=lotes)
            self.assertIn(ruta, error.exception.detail)
            self.assertEqual(self.estado(producto), antes)
            self.assertFalse(Lote.objects.filter(codigo="NUEVO").exists())

    def test_salida_por_lote_stock_insuficiente_y_version(self):
        producto = self.producto_lotes()
        self.entrar(producto, [{"codigo": "A", "fecha_vencimiento": "2030-01-01", "cantidad": "5"},
                               {"codigo": "B", "fecha_vencimiento": "2030-06-01", "cantidad": "5"}])
        lote_a, lote_b = (Lote.objects.get(producto=producto, codigo=c) for c in "AB")
        antes = self.estado(producto)
        with self.assertRaises(ValidationError) as error:
            self.mover(producto, "salida", cantidad="7", version_esperada=1,
                       lotes=[{"lote_id": lote_a.pk, "cantidad": "6"}, {"lote_id": lote_b.pk, "cantidad": "1"}])
        self.assertIn("lotes.0.cantidad", error.exception.detail)
        with self.assertRaises(ConflictoInventario):
            self.mover(producto, "salida", cantidad="1", version_esperada=0, lotes=[{"lote_id": lote_a.pk, "cantidad": "1"}])
        with self.assertRaises(ValidationError):
            self.mover(producto, "salida", cantidad="1", version_esperada=1,
                       lotes=[{"codigo": "A", "fecha_vencimiento": "2030-01-01", "cantidad": "1"}])
        self.assertEqual(self.estado(producto), antes)
        salida = self.mover(producto, "salida", cantidad="7", version_esperada=1,
                            lotes=[{"lote_id": lote_a.pk, "cantidad": "5"}, {"lote_id": lote_b.pk, "cantidad": "2"}])
        self.assertEqual([(a.cantidad, a.saldo_posterior) for a in salida.asignaciones_lote.all()], [(-5, 0), (-2, 3)])
        self.assertEqual(self.estado(producto)[:3], (3, 2, [("A", 0, 2), ("B", 3, 2)]))

    def test_ajuste_por_lote_objetivos_no_deltas(self):
        producto = self.producto_lotes()
        self.entrar(producto, [{"codigo": "A", "fecha_vencimiento": "2030-01-01", "cantidad": "20"},
                               {"codigo": "B", "fecha_vencimiento": "2030-06-01", "cantidad": "80"}])
        lote_a, lote_b = (Lote.objects.get(producto=producto, codigo=c) for c in "AB")
        ajuste = self.mover(producto, "ajuste", stock_objetivo="98", version_esperada=1,
                            lotes=[{"lote_id": lote_a.pk, "stock_objetivo": "18"}])
        self.assertEqual((ajuste.cantidad, ajuste.saldo_posterior, ajuste.cantidad_operacion), (-2, 98, -2))
        self.assertEqual(self.estado(producto)[:3], (98, 2, [("A", 18, 2), ("B", 80, 1)]))
        antes = self.estado(producto)
        casos = [
            ({"stock_objetivo": "97", "lotes": [{"lote_id": lote_a.pk, "stock_objetivo": "20"}]}, "stock_objetivo"),
            ({"stock_objetivo": "98", "lotes": [{"lote_id": lote_a.pk, "stock_objetivo": "19"},
                                                {"lote_id": lote_b.pk, "stock_objetivo": "79"}]}, "stock_objetivo"),
            ({"stock_objetivo": "100", "lotes": [{"lote_id": lote_a.pk, "stock_objetivo": "18"}]},
             "lotes.0.stock_objetivo"),
            ({"stock_objetivo": "99", "lotes": [{"lote_id": lote_a.pk, "stock_objetivo": "-1"}]},
             "lotes.0.stock_objetivo"),
            ({"stock_objetivo": "99", "lotes": [{"lote_id": lote_a.pk, "stock_objetivo": "19"},
                                                {"lote_id": lote_a.pk, "stock_objetivo": "19"}]}, "lotes.1.lote_id"),
            ({"stock_objetivo": "99", "lotes": [{"lote_id": lote_a.pk, "cantidad": "19"}]}, "lotes.0.cantidad"),
            ({"stock_objetivo": "99"}, "lotes"),
        ]
        for cambios, ruta in casos:
            with self.subTest(cambios=cambios), self.assertRaises(ValidationError) as error:
                self.mover(producto, "ajuste", version_esperada=2, **cambios)
            self.assertIn(ruta, error.exception.detail)
        with self.assertRaises(ConflictoInventario):
            self.mover(producto, "ajuste", stock_objetivo="99", version_esperada=1,
                       lotes=[{"lote_id": lote_a.pk, "stock_objetivo": "19"}])
        self.assertEqual(self.estado(producto), antes)

    def test_ajuste_puede_crear_lote_y_mezclar_deltas(self):
        producto = self.producto_lotes()
        self.entrar(producto, [{"codigo": "A", "fecha_vencimiento": "2030-01-01", "cantidad": "10"}])
        lote_a = Lote.objects.get(producto=producto, codigo="A")
        ajuste = self.mover(producto, "ajuste", stock_objetivo="12", version_esperada=1, lotes=[
            {"lote_id": lote_a.pk, "stock_objetivo": "4"},
            {"codigo": "N", "fecha_vencimiento": "2032-01-01", "stock_objetivo": "8"},
        ])
        self.assertEqual([(a.codigo, a.cantidad) for a in ajuste.asignaciones_lote.all()], [("A", -6), ("N", 8)])
        self.assertEqual(self.estado(producto)[2], [("A", 4, 2), ("N", 8, 1)])

    def test_idempotencia_clave_incompatible_y_replay_sin_estado_actual(self):
        producto = self.producto_lotes()
        clave = uuid4()
        lotes = [{"codigo": "A", "fecha_vencimiento": "2030-01-01", "cantidad": "5"}]
        primera = self.mover(producto, cantidad="5", version_esperada=0, lotes=lotes, clave_operacion=clave)
        despues = self.estado(producto)
        # Mismo contenido con distinto orden de claves: la huella no cambia.
        repetida = self.mover(
            producto, cantidad="5", version_esperada=0, clave_operacion=clave,
            lotes=[{"cantidad": "5", "fecha_vencimiento": date(2030, 1, 1), "codigo": " A "}])
        self.assertEqual(repetida.pk, primera.pk)
        self.assertEqual(self.estado(producto), despues)
        for cambios in ({"lotes": [dict(lotes[0], cantidad="4")], "cantidad": "4"},
                        {"lotes": [dict(lotes[0], codigo="B")]}, {"motivo": "Otro motivo"}):
            with self.subTest(cambios=cambios), self.assertRaises(ConflictoInventario):
                self.mover(producto, **dict({"cantidad": "5", "version_esperada": 0, "lotes": lotes,
                                             "clave_operacion": clave}, **cambios))
        self.assertEqual(self.estado(producto), despues)

    def test_ajuste_sobre_producto_sin_lotes_exige_vacio_y_valida_esperados(self):
        basico = crear_producto_prueba(self.a.negocio)
        with self.assertRaises(ValidationError) as error:
            self.mover(basico, "ajuste", stock_objetivo="2", version_esperada=0, lotes=[{"lote_id": 1, "stock_objetivo": "2"}])
        self.assertIn("lotes", error.exception.detail)
        with self.assertRaises(ConflictoInventario):
            self.mover(basico, "ajuste", stock_objetivo="2", version_esperada=0, configuracion_version_esperada=9)
        self.assertEqual(self.mover(basico, "ajuste", stock_objetivo="2", version_esperada=0).cantidad, 2)


class MovimientosLotesApiTests(BaseMovimientosLotes, TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.preparar()

    def setUp(self):
        self.cliente = APIClient()
        self.cliente.force_authenticate(self.a.administrador)
        self.url = f"/api/v1/negocios/{self.a.negocio.pk}/movimientos/"

    def test_post_con_lotes_devuelve_snapshots_y_asignaciones(self):
        producto = self.producto_lotes()
        caja = self.presentacion(producto)
        respuesta = self.cliente.post(self.url, {
            "producto_id": producto.pk, "tipo": "entrada", "cantidad": "1.000", "presentacion_id": caja.pk,
            "factor_esperado": "12.000000", "unidad_esperada": "unidad", "configuracion_version_esperada": self.version_configuracion(),
            "version_esperada": 0, "motivo": "Recepción ficticia", "clave_operacion": str(uuid4()),
            "lotes": [{"codigo": "F-03", "fecha_vencimiento": "2029-12-31", "cantidad": "12.000"}],
        }, format="json")
        self.assertEqual(respuesta.status_code, 201, respuesta.content)
        datos = respuesta.data
        self.assertEqual((datos["cantidad"], datos["cantidad_operacion"], datos["factor_conversion"],
                          datos["presentacion_nombre"], datos["presentacion_id"]),
                         ("12.000", "1.000", "12.000000", "Caja de 12", caja.pk))
        self.assertEqual([(f["codigo"], f["cantidad"], f["saldo_anterior"], f["saldo_posterior"])
                          for f in datos["lotes"]], [("F-03", "12.000", "0.000", "12.000")])
        historial = self.cliente.get(self.url, {"producto_id": producto.pk}).data["results"][0]
        self.assertEqual(historial["lotes"][0]["codigo"], "F-03")

    def test_errores_http_conservan_rutas_y_codigos(self):
        producto = self.producto_lotes()
        base = {"producto_id": producto.pk, "tipo": "entrada", "cantidad": "2.000", "unidad_esperada": "unidad",
                "configuracion_version_esperada": self.version_configuracion(), "version_esperada": 0, "motivo": "Prueba",
                "lotes": [{"codigo": "A", "fecha_vencimiento": "2030-01-01", "cantidad": "1.000"},
                          {"codigo": "B", "fecha_vencimiento": "2030-01-01", "cantidad": "0.000"}]}
        respuesta = self.cliente.post(self.url, dict(base, clave_operacion=str(uuid4())), format="json")
        self.assertEqual((respuesta.status_code, respuesta.data["code"]), (400, "validation_error"))
        self.assertIn("lotes.1.cantidad", respuesta.data["errors"])
        conflicto = self.cliente.post(self.url, dict(base, clave_operacion=str(uuid4()), version_esperada=3,
                                                     lotes=base["lotes"][:1], cantidad="1.000"), format="json")
        self.assertEqual((conflicto.status_code, conflicto.data["code"]), (409, "conflict"))
        for cambios in ({"lotes": "no"}, {"presentacion_id": "x"}, {"unidad_operacion": "xx"}, {"extra": 1},
                        {"factor_esperado": "1,5"}, {"lotes": [{}] * 101}):
            self.assertEqual(self.cliente.post(
                self.url, dict(base, clave_operacion=str(uuid4()), **cambios), format="json").status_code, 400, cambios)
        ajuste = self.cliente.post(f"/api/v1/negocios/{self.a.negocio.pk}/ajustes/", {
            "producto_id": producto.pk, "stock_objetivo": "1.000", "version_esperada": 0, "motivo": "x",
            "clave_operacion": str(uuid4()), "presentacion_id": 1}, format="json")
        self.assertEqual(ajuste.status_code, 400)
        self.assertEqual(MovimientoInventario.objects.count(), 0)


class ConcurrenciaMovimientosLotesTests(BaseMovimientosLotes, TransactionTestCase):
    def en_paralelo(self, operacion, repeticiones=2):
        barrera = Barrier(repeticiones, timeout=10)

        def ejecutar(indice):
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '10s'")
                barrera.wait()
                try:
                    return operacion(indice)
                except (ValidationError, ConflictoInventario) as error:
                    return error
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=repeticiones) as pool:
            return list(pool.map(ejecutar, range(repeticiones), timeout=30))

    def test_mismo_lote_nuevo_y_misma_version_solo_confirma_una_operacion(self):
        self.preparar()
        producto = self.producto_lotes()
        lotes = [{"codigo": "MISMO", "fecha_vencimiento": "2030-01-01", "cantidad": "5"}]
        resultados = self.en_paralelo(lambda _: self.mover(
            producto, cantidad="5", version_esperada=0, lotes=lotes))
        self.assertEqual(sum(isinstance(r, MovimientoInventario) for r in resultados), 1)
        self.assertEqual(sum(isinstance(r, ConflictoInventario) for r in resultados), 1)
        self.assertEqual((self.existencia(producto).cantidad, self.existencia(producto).version), (5, 1))
        self.assertEqual((Lote.objects.count(), self.saldo("MISMO", producto).cantidad,
                          self.saldo("MISMO", producto).version), (1, 5, 1))
        self.assertEqual(AsignacionMovimientoLote.objects.count(), 1)

    def test_salidas_concurrentes_del_mismo_lote_no_pierden_saldo_ni_versiones(self):
        self.preparar()
        producto = self.producto_lotes()
        self.mover(producto, cantidad="10", version_esperada=0,
                   lotes=[{"codigo": "A", "fecha_vencimiento": "2030-01-01", "cantidad": "10"}])
        lote = Lote.objects.get()
        # Sin versión compartida compiten por el saldo: solo caben dos de seis, nunca queda negativo.
        resultados = self.en_paralelo(lambda _: self.mover(
            producto, "salida", cantidad="6", version_esperada=self.existencia(producto).version,
            lotes=[{"lote_id": lote.pk, "cantidad": "6"}]), repeticiones=3)
        confirmadas = [r for r in resultados if isinstance(r, MovimientoInventario)]
        self.assertEqual(len(confirmadas), 1)
        self.assertEqual((self.existencia(producto).cantidad, self.existencia(producto).version), (4, 2))
        self.assertEqual((self.saldo("A", producto).cantidad, self.saldo("A", producto).version), (4, 2))
        self.assertEqual(MovimientoInventario.objects.count(), 2)
        self.assertEqual(AsignacionMovimientoLote.objects.count(), 2)
