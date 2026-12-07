"""Ventas F4 con PostgreSQL y servicios reales de catálogo/inventario."""
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.test import APIClient

from api.catalogo.productos.services import crear_producto
from api.common.access import resolver_contexto_negocio
from api.inventario.services import registrar_movimiento
from api.inventario.transicion import transicionar_stock_a_lotes
from api.ventas.serializers import VentaDetalleSerializer
from catalogo.configuracion import preparar_configuracion
from catalogo.models import Categoria, ConfiguracionProductos, Presentacion
from inventario.models import AsignacionMovimientoLote, Existencia, Lote, MovimientoInventario, SaldoLote
from inventario.vencimientos import fecha_operacion
from tests.support.api import crear_rol
from tests.support.factories import crear_dos_negocios
from ventas.models import AnulacionVenta, DetalleVenta, Venta, VinculoMovimientoVenta
from ventas.services.anulacion import anular_venta
from ventas.services.common import ConflictoVenta, huella_venta
from ventas.services.confirmacion import confirmar_venta

D = Decimal


class EscenarioVentasF4:
    def preparar(self):
        self.a, self.b = crear_dos_negocios()
        self.contexto = resolver_contexto_negocio(self.a.administrador, self.a.negocio.pk)
        self.hoy = fecha_operacion()
        cfg = preparar_configuracion(self.a.negocio)
        cfg.presentaciones = cfg.lotes = cfg.vencimientos = cfg.codigos_barras = True
        cfg.save()
        self.categoria = Categoria.objects.create(negocio=self.a.negocio, nombre="Ventas F4")

    def version(self):
        return ConfiguracionProductos.objects.get(negocio=self.a.negocio).version

    def producto(self, **cambios):
        datos = {"categoria_id": self.categoria.pk, "sku": uuid4().hex, "nombre": "Producto F4",
                 "unidad": "unidad", "precio_venta": D("2.50"), "control_lotes": True}
        datos.update(cambios)
        return crear_producto(self.contexto, **datos)

    def entrada(self, producto, cantidad="30", lotes=None):
        datos = {"producto_id": producto.pk, "tipo": "entrada", "cantidad": cantidad,
                 "motivo": "Recepción F4", "clave_operacion": uuid4()}
        if producto.control_lotes:
            datos.update(configuracion_version_esperada=self.version(), unidad_esperada=producto.unidad,
                         version_esperada=Existencia.objects.get(producto=producto).version,
                         lotes=lotes or [{"codigo": "ORIGINAL", "fecha_vencimiento": str(self.hoy + timedelta(days=30)),
                                          "cantidad": cantidad}])
        return registrar_movimiento(self.contexto, **datos)

    def caja(self, producto, **datos):
        return Presentacion.objects.create(negocio=self.a.negocio, producto=producto,
            **dict({"nombre": "Caja de 12", "factor": D("12"), "precio_venta": D("30.00")}, **datos))

    def linea(self, producto, **datos):
        return dict({"producto_id": producto.pk, "cantidad": "1", "precio_unitario_esperado": str(producto.precio_venta),
                     "unidad_esperada": producto.unidad, "factor_esperado": "1"}, **datos)

    def vender(self, producto, **datos):
        return confirmar_venta(self.contexto, **dict({"detalles": [self.linea(producto)], "clave_operacion": uuid4(),
            "configuracion_version_esperada": self.version()}, **datos))

    def anular(self, venta, **datos):
        return anular_venta(self.contexto, venta.pk, **dict({"clave_operacion": uuid4(), "motivo": "Devolución"}, **datos))

    def instantanea(self):
        return tuple(list(modelo.objects.order_by("pk").values()) for modelo in (
            Venta, DetalleVenta, AnulacionVenta, VinculoMovimientoVenta, MovimientoInventario,
            Existencia, Lote, SaldoLote, AsignacionMovimientoLote))

    def historial(self):
        producto = self.producto(control_lotes=False)
        self.entrada(producto, "10")
        linea = {"producto_id": producto.pk, "cantidad": "2", "precio_unitario_esperado": "2.50"}
        clave = uuid4()
        venta = confirmar_venta(self.contexto, detalles=[linea], clave_operacion=clave, observaciones="Histórica")
        detalle = venta.detalles.get()
        huella = venta.huella_solicitud
        transicionar_stock_a_lotes(self.contexto, producto_id=producto.pk, version_esperada=2,
            configuracion_version_esperada=self.version(), unidad_esperada="unidad", clave_operacion=uuid4(),
            motivo="Conteo físico", control_vencimiento=True,
            lotes=[{"codigo": "FISICO", "fecha_vencimiento": str(self.hoy + timedelta(days=5)), "cantidad": "8"}])
        producto.refresh_from_db()
        return producto, venta, detalle, huella, clave, linea


class VentasF4Tests(EscenarioVentasF4, TestCase):
    @classmethod
    def setUpTestData(cls):
        EscenarioVentasF4.preparar(cls)

    def test_cajas_fefo_y_anulacion_a_lotes_originales_con_snapshots(self):
        producto = self.producto(control_vencimiento=True)
        self.entrada(producto, "30", [
            {"codigo": "DESPUES", "fecha_vencimiento": str(self.hoy + timedelta(days=10)), "cantidad": "20"},
            {"codigo": "PRIMERO", "fecha_vencimiento": str(self.hoy), "cantidad": "10"},
        ])
        caja = self.caja(producto)
        venta = self.vender(producto, detalles=[self.linea(producto, cantidad="2", presentacion_id=caja.pk,
            factor_esperado="12", precio_unitario_esperado="30.00")])
        detalle = venta.detalles.get()
        self.assertEqual((venta.version_contrato, venta.total, detalle.cantidad, detalle.cantidad_base), (2, 60, 2, 24))
        self.assertEqual((detalle.factor_conversion, detalle.presentacion_nombre, detalle.origen_stock),
                         (12, "Caja de 12", "con_lotes"))
        salida = detalle.vinculos_movimientos.get(operacion="venta").movimiento
        self.assertEqual((salida.cantidad, salida.cantidad_operacion, salida.factor_conversion), (-24, -2, 12))
        originales = list(salida.asignaciones_lote.order_by("codigo"))
        self.assertEqual([(a.codigo, a.cantidad) for a in originales], [("DESPUES", -14), ("PRIMERO", -10)])
        self.assertEqual(Existencia.objects.get(producto=producto).cantidad, 6)
        producto.activo = False
        producto.save()
        caja.activo, caja.nombre = False, "Nombre nuevo"
        caja.save()
        with patch("inventario.vencimientos.fecha_operacion", return_value=self.hoy + timedelta(days=100)):
            self.anular(venta)
        entrada = detalle.vinculos_movimientos.get(operacion="anulacion").movimiento
        self.assertEqual((entrada.cantidad, entrada.cantidad_operacion, entrada.presentacion_nombre), (24, 2, "Caja de 12"))
        self.assertEqual({(a.origen_asignacion_id, a.lote_id, a.cantidad) for a in entrada.asignaciones_lote.all()},
                         {(a.pk, a.lote_id, -a.cantidad) for a in originales})
        self.assertEqual(list(SaldoLote.objects.filter(producto=producto).order_by("lote__codigo").values_list("cantidad", flat=True)),
                         [20, 10])
        self.assertEqual(Existencia.objects.get(producto=producto).cantidad, 30)

    def test_saldo_fisico_no_permite_vender_vencidos_y_fecha_inclusiva(self):
        producto = self.producto(control_vencimiento=True)
        self.entrada(producto, "10", [
            {"codigo": "AYER", "fecha_vencimiento": str(self.hoy - timedelta(days=1)), "cantidad": "8"},
            {"codigo": "HOY", "fecha_vencimiento": str(self.hoy), "cantidad": "2"}])
        antes = self.instantanea()
        with self.assertRaises(ValidationError) as error:
            self.vender(producto, detalles=[self.linea(producto, cantidad="3")])
        self.assertIn("detalles.0.cantidad", error.exception.detail)
        self.assertEqual(self.instantanea(), antes)
        venta = self.vender(producto, detalles=[self.linea(producto, cantidad="2")])
        self.assertEqual(venta.detalles.get().vinculos_movimientos.get().movimiento.asignaciones_lote.get().codigo, "HOY")

    def test_fefo_desempate_por_id_y_sin_fecha_al_final(self):
        producto = self.producto()
        self.entrada(producto, "9", [
            {"codigo": "SIN-FECHA", "cantidad": "3"},
            {"codigo": "A", "fecha_vencimiento": str(self.hoy), "cantidad": "3"},
            {"codigo": "B", "fecha_vencimiento": str(self.hoy), "cantidad": "3"}])
        venta = self.vender(producto, detalles=[self.linea(producto, cantidad="4")])
        asignaciones = venta.detalles.get().vinculos_movimientos.get().movimiento.asignaciones_lote
        self.assertEqual(dict(asignaciones.values_list("codigo", "cantidad")), {"A": -3, "B": -1})

    def test_ultima_linea_invalida_revierte_toda_la_venta(self):
        primero, segundo = self.producto(), self.producto()
        self.entrada(primero)
        self.entrada(segundo, "1")
        antes = self.instantanea()
        with self.assertRaises(ValidationError):
            self.vender(primero, detalles=[self.linea(primero), self.linea(segundo, cantidad="2")])
        self.assertEqual(self.instantanea(), antes)

    def test_error_durante_asignacion_revierte_cabecera_movimientos_y_versiones(self):
        producto = self.producto()
        self.entrada(producto)
        antes = self.instantanea()
        with patch("ventas.services.confirmacion.aplicar_asignaciones_lote", side_effect=ValidationError({"lotes": "Fallo"})):
            with self.assertRaises(ValidationError):
                self.vender(producto)
        self.assertEqual(self.instantanea(), antes)

    def test_fraccion_de_presentacion_y_redondeo_half_up(self):
        producto = self.producto(unidad="kg", control_lotes=False)
        self.entrada(producto, "2")
        paquete = self.caja(producto, factor=D("0.500000"), precio_venta=D("1.01"))
        venta = self.vender(producto, detalles=[self.linea(producto, cantidad="0.5", presentacion_id=paquete.pk,
            factor_esperado="0.5", precio_unitario_esperado="1.01")])
        self.assertEqual((venta.total, venta.detalles.get().cantidad_base), (D("0.51"), D("0.250")))
        self.anular(venta)
        self.assertEqual(Existencia.objects.get(producto=producto).cantidad, 2)

    def test_conversion_no_entera_de_conteo_no_es_aceptada(self):
        producto = self.producto(control_lotes=False)
        self.entrada(producto)
        caja = self.caja(producto, factor=D("0.5"))
        with self.assertRaises(ValidationError) as error:
            self.vender(producto, detalles=[self.linea(producto, presentacion_id=caja.pk, factor_esperado="0.5",
                precio_unitario_esperado="30")])
        self.assertIn("detalles.0.cantidad", error.exception.detail)
        self.assertFalse(Venta.objects.exists())

    def test_esperados_diferentes_producen_conflicto_sin_escrituras(self):
        producto = self.producto()
        self.entrada(producto)
        caja = self.caja(producto)
        linea = self.linea(producto, presentacion_id=caja.pk, factor_esperado="12", precio_unitario_esperado="30")
        antes = self.instantanea()
        casos = [dict(detalles=[dict(linea, factor_esperado="11")]),
                 dict(detalles=[dict(linea, unidad_esperada="kg")]),
                 dict(detalles=[dict(linea, precio_unitario_esperado="29")]),
                 dict(detalles=[linea], configuracion_version_esperada=self.version() + 1)]
        for datos in casos:
            with self.subTest(datos=datos), self.assertRaises(ConflictoVenta):
                self.vender(producto, **datos)
            self.assertEqual(self.instantanea(), antes)

    def test_presentacion_inactiva_de_otro_producto_o_negocio_se_rechaza(self):
        producto, otro = self.producto(), self.producto()
        self.entrada(producto)
        caja = self.caja(otro)
        for activo in (True, False):
            caja.activo = activo
            caja.save()
            with self.assertRaises(ValidationError) as error:
                self.vender(producto, detalles=[self.linea(producto, presentacion_id=caja.pk,
                    factor_esperado="12", precio_unitario_esperado="30")])
            self.assertIn("detalles.0.presentacion_id", error.exception.detail)
        ajeno = self.producto()
        # La FK existe; el ámbito de negocio debe descartarla antes de usarla.
        with self.assertRaises(ValidationError):
            confirmar_venta(resolver_contexto_negocio(self.b.administrador, self.b.negocio.pk),
                detalles=[self.linea(ajeno, presentacion_id=caja.pk, factor_esperado="12")],
                clave_operacion=uuid4(), configuracion_version_esperada=0)
        self.assertFalse(Venta.objects.exists())

    def test_cualquier_ampliacion_exige_version_y_presentacion_exige_sus_esperados(self):
        producto = self.producto()
        self.entrada(producto)
        caja = self.caja(producto)
        with self.assertRaises(ValidationError) as error:
            confirmar_venta(self.contexto, detalles=[self.linea(producto)], clave_operacion=uuid4())
        self.assertIn("configuracion_version_esperada", error.exception.detail)
        with self.assertRaises(ValidationError) as error:
            self.vender(producto, detalles=[{"producto_id": producto.pk, "cantidad": "1",
                "precio_unitario_esperado": "30", "presentacion_id": caja.pk}])
        self.assertEqual(set(error.exception.detail), {"detalles.0.unidad_esperada", "detalles.0.factor_esperado"})

    def test_reintento_canonico_ignora_estado_actual_pero_revalida_autorizacion(self):
        producto = self.producto()
        self.entrada(producto)
        caja = self.caja(producto)
        clave = uuid4()
        linea = self.linea(producto, cantidad="2", presentacion_id=caja.pk, factor_esperado="12", precio_unitario_esperado="30")
        version = self.version()
        venta = self.vender(producto, detalles=[linea], clave_operacion=clave)
        producto.activo, producto.precio_venta = False, D("99")
        producto.save()
        caja.activo, caja.precio_venta = False, D("99")
        caja.save()
        cfg = ConfiguracionProductos.objects.get(negocio=self.a.negocio)
        cfg.version += 1
        cfg.save()
        antes = self.instantanea()
        replay = self.vender(producto, detalles=[dict(linea, cantidad="2.000", factor_esperado="12.000000",
            precio_unitario_esperado="30.00")], clave_operacion=clave, configuracion_version_esperada=version)
        self.assertEqual(replay.pk, venta.pk)
        self.assertEqual(self.instantanea(), antes)
        with self.assertRaises(ConflictoVenta):
            self.vender(producto, detalles=[dict(linea, cantidad="1")], clave_operacion=clave,
                        configuracion_version_esperada=version)
        self.a.membresia.rol = crear_rol(self.a.negocio, "Sin ventas", ["listar_ventas"])
        self.a.membresia.save()
        with self.assertRaises(PermissionDenied):
            self.vender(producto, detalles=[linea], clave_operacion=clave, configuracion_version_esperada=version)

    def test_historica_sin_identificacion_no_devuelve_y_replay_v1_se_conserva(self):
        producto, venta, detalle, huella, clave, linea = self.historial()
        self.assertIsNone(detalle.cantidad_base)
        self.assertEqual(huella, huella_venta(self.a.administrador.pk, [dict(linea,
            cantidad=D("2"), precio_unitario_esperado=D("2.50"))], "Histórica"))
        antes = self.instantanea()
        with self.assertRaises(ValidationError) as error:
            self.anular(venta)
        self.assertIn("asignaciones_historicas", error.exception.detail)
        self.assertEqual(self.instantanea(), antes)
        replay = confirmar_venta(self.contexto, detalles=[linea], clave_operacion=clave, observaciones="Histórica")
        self.assertEqual((replay.pk, replay.huella_solicitud, replay.version_contrato), (venta.pk, huella, 1))
        self.assertEqual(VentaDetalleSerializer(venta).data["requiere_asignacion_historica"], [detalle.pk])

    def test_historica_retorna_a_lote_identificado_y_reintento_no_duplica(self):
        producto, venta, detalle, huella, _, _ = self.historial()
        lote = Lote.objects.get(producto=producto)
        clave = uuid4()
        datos = [{"detalle_id": detalle.pk, "lotes": [{"lote_id": lote.pk, "cantidad": "2"}]}]
        self.anular(venta, asignaciones_historicas=datos, clave_operacion=clave)
        entrada = detalle.vinculos_movimientos.get(operacion="anulacion").movimiento
        asignacion = entrada.asignaciones_lote.get()
        self.assertEqual((asignacion.lote_id, asignacion.cantidad, asignacion.devolucion_historica,
                          asignacion.origen_asignacion_id), (lote.pk, 2, True, None))
        antes = self.instantanea()
        self.anular(venta, asignaciones_historicas=[{"detalle_id": detalle.pk, "lotes": [
            {"lote_id": lote.pk, "cantidad": "2.000"}]}], clave_operacion=clave)
        self.assertEqual(self.instantanea(), antes)
        detalle.refresh_from_db()
        venta.refresh_from_db()
        self.assertIsNone(detalle.cantidad_base)
        self.assertEqual((venta.huella_solicitud, Existencia.objects.get(producto=producto).cantidad), (huella, 10))
        with self.assertRaises(ConflictoVenta):
            self.anular(venta, clave_operacion=uuid4(), asignaciones_historicas=datos)

    def test_historica_admite_lote_fisico_nuevo_y_vencido(self):
        producto, venta, detalle, _, _, _ = self.historial()
        self.anular(venta, asignaciones_historicas=[{"detalle_id": detalle.pk, "lotes": [
            {"codigo": "DEVUELTO", "fecha_vencimiento": str(self.hoy - timedelta(days=2)), "cantidad": "2"}]}])
        self.assertEqual(SaldoLote.objects.get(producto=producto, lote__codigo="DEVUELTO").cantidad, 2)
        self.assertEqual(Existencia.objects.get(producto=producto).cantidad, 10)

    def test_historica_rechaza_sumatoria_detalle_extra_y_lote_ajeno_sin_parciales(self):
        producto, venta, detalle, _, _, _ = self.historial()
        otro = self.producto()
        self.entrada(otro)
        lote = Lote.objects.get(producto=otro)
        antes = self.instantanea()
        casos = [
            [{"detalle_id": detalle.pk, "lotes": [{"codigo": "SIN-FECHA", "cantidad": "2"}]}],
            [{"detalle_id": detalle.pk, "lotes": [{"lote_id": lote.pk, "cantidad": "2"}]}],
            [{"detalle_id": detalle.pk, "lotes": [{"codigo": "X", "cantidad": "1"}]}],
            [{"detalle_id": detalle.pk + 99999, "lotes": [{"codigo": "X", "cantidad": "2"}]}],
        ]
        for datos in casos:
            with self.subTest(datos=datos), self.assertRaises(ValidationError):
                self.anular(venta, asignaciones_historicas=datos)
            self.assertEqual(self.instantanea(), antes)


class VentasF4HTTPTests(EscenarioVentasF4, TestCase):
    @classmethod
    def setUpTestData(cls):
        EscenarioVentasF4.preparar(cls)

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.client.force_login(self.a.administrador)
        self.client.get("/api/v1/auth/csrf/")
        self.headers = {"HTTP_X_CSRFTOKEN": self.client.cookies["csrftoken"].value}
        self.url = f"/api/v1/negocios/{self.a.negocio.pk}/ventas/"

    def permiso(self, codigo):
        self.a.membresia.rol = crear_rol(self.a.negocio, "Permiso mínimo " + codigo, [codigo])
        self.a.membresia.save()

    def test_post_y_anulacion_con_permisos_independientes_y_csrf(self):
        producto = self.producto()
        self.entrada(producto)
        self.permiso("registrar_venta")
        datos = {"clave_operacion": str(uuid4()), "configuracion_version_esperada": self.version(),
                 "detalles": [self.linea(producto)]}
        self.assertEqual(self.client.post(self.url, datos, format="json").status_code, 403)
        respuesta = self.client.post(self.url, datos, format="json", **self.headers)
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
        detalle = respuesta.data["detalles"][0]
        self.assertEqual((detalle["cantidad_base"], detalle["factor_conversion"], detalle["origen_stock"]),
                         ("1.000", "1.000000", "con_lotes"))
        self.assertEqual(detalle["lotes"][0]["cantidad"], "1.000")
        self.assertEqual(self.client.get(self.url + str(respuesta.data["id"]) + "/").status_code, 200)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.permiso("anular_venta")
        anulacion = {"clave_operacion": str(uuid4()), "motivo": "API F4"}
        url = self.url + str(respuesta.data["id"]) + "/anulacion/"
        for _ in range(2):
            resultado = self.client.post(url, anulacion, format="json", **self.headers)
            self.assertEqual(resultado.status_code, 200, resultado.data)
            self.assertEqual(resultado.data["estado"], "anulada")
        self.assertEqual(Existencia.objects.get(producto=producto).cantidad, 30)

    def test_validacion_estricta_tipos_y_campos_f4(self):
        producto = self.producto()
        self.entrada(producto)
        self.caja(producto)
        self.permiso("registrar_venta")
        antes = self.instantanea()
        casos = [(dict(presentacion_id=True), "detalles.0.presentacion_id"),
                 (dict(presentacion_id=2**53), "detalles.0.presentacion_id"),
                 (dict(factor_esperado=True), "detalles.0.factor_esperado"),
                 (dict(factor_esperado="1e999"), "detalles.0.factor_esperado"),
                 (dict(unidad_esperada=None), "detalles.0.unidad_esperada"),
                 (dict(lotes=[]), "detalles.0.lotes")]
        for cambios, campo in casos:
            datos = {"clave_operacion": str(uuid4()), "configuracion_version_esperada": self.version(),
                     "detalles": [self.linea(producto, **cambios)]}
            resultado = self.client.post(self.url, datos, format="json", **self.headers)
            self.assertEqual(resultado.status_code, 400, resultado.data)
            self.assertIn(campo, resultado.data["errors"])
        self.assertEqual(self.instantanea(), antes)

    def test_opciones_solo_vendible_y_presentaciones_codigos_sin_permiso_catalogo(self):
        producto = self.producto(codigo_barras="00001234")
        self.entrada(producto, "10", [
            {"codigo": "VENCIDO", "fecha_vencimiento": str(self.hoy - timedelta(days=1)), "cantidad": "7"},
            {"codigo": "UTIL", "fecha_vencimiento": str(self.hoy), "cantidad": "3"}])
        caja = self.caja(producto)
        self.permiso("registrar_venta")
        resultado = self.client.get(self.url + "productos/opciones/?search=00001234")
        self.assertEqual(resultado.status_code, 200, resultado.data)
        opcion = resultado.data["results"][0]
        self.assertEqual((opcion["id"], opcion["disponible"], opcion["control_lotes"], opcion["codigo_barras"]),
                         (producto.pk, "3.000", True, "00001234"))
        self.assertEqual(opcion["presentaciones"][0]["id"], caja.pk)
        self.assertEqual(opcion["configuracion_version"], self.version())

    def test_opciones_historicas_scoped_sin_saldos_con_permiso_anular(self):
        producto, venta, detalle, _, _, _ = self.historial()
        self.permiso("anular_venta")
        url = self.url + f"{venta.pk}/lotes-devolucion/opciones/"
        resultado = self.client.get(url, {"detalle_id": detalle.pk})
        self.assertEqual(resultado.status_code, 200, resultado.data)
        self.assertEqual(set(resultado.data["results"][0]), {"id", "producto_id", "codigo", "fecha_vencimiento"})
        for query, codigo in [({}, 400), ({"detalle_id": detalle.pk + 99999}, 404),
                              ({"detalle_id": detalle.pk, "saldo": "true"}, 400)]:
            self.assertEqual(self.client.get(url, query).status_code, codigo)
        self.assertEqual(self.client.get(url.replace(f"/{venta.pk}/lotes", "/999999/lotes"),
                                         {"detalle_id": detalle.pk}).status_code, 404)

    def test_decimal_excesivo_en_inventario_es_400_y_no_error_interno(self):
        producto = self.producto()
        antes = self.instantanea()
        url = f"/api/v1/negocios/{self.a.negocio.pk}/movimientos/"
        datos = {"producto_id": producto.pk, "tipo": "entrada", "cantidad": "1", "motivo": "Límite",
                 "clave_operacion": str(uuid4()), "unidad_esperada": "unidad",
                 "configuracion_version_esperada": self.version(),
                 "lotes": [{"codigo": "EXCESO", "cantidad": "9" * 100}]}
        respuesta = self.client.post(url, datos, format="json", **self.headers)
        self.assertEqual(respuesta.status_code, 400, respuesta.data)
        self.assertIn("lotes.0.cantidad", respuesta.data["errors"])
        self.assertEqual(self.instantanea(), antes)
