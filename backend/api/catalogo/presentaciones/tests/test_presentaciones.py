from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accesos.models import Membresia
from api.catalogo.marcas.tests.base_nombrados import habilitar
from catalogo.models import CodigoBarras, Presentacion
from inventario.models import MovimientoInventario
from tests.support.api import crear_rol
from tests.support.factories import crear_dos_negocios
from tests.support.fase2 import crear_movimiento_prueba, crear_producto_prueba

CAMPOS = {"id", "negocio_id", "producto_id", "nombre", "factor", "precio_venta", "codigo_barras", "activo"}
CAJA = {"nombre": "Caja x12", "factor": "12", "precio_venta": "5.40", "codigo_barras": "000123"}


class BasePresentaciones(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.ctx, cls.otro = crear_dos_negocios()
        cls.negocio = cls.ctx.negocio
        habilitar(cls.ctx, presentaciones=True, codigos_barras=True)
        cls.producto = crear_producto_prueba(cls.negocio, sku="AGUA", precio_venta=Decimal("0.50"))
        cls.ajeno = crear_producto_prueba(cls.otro.negocio, sku="AGUA")

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.login(self.ctx.administrador)

    def login(self, usuario):
        self.client.force_login(usuario)
        self.client.get("/api/v1/auth/csrf/")
        self.csrf = self.client.cookies["csrftoken"].value

    def url(self, producto_id=None, extra=""):
        return f"/api/v1/negocios/{self.negocio.pk}/productos/{producto_id or self.producto.pk}/presentaciones/{extra}"

    def post(self, datos, producto_id=None):
        return self.client.post(self.url(producto_id), datos, format="json", HTTP_X_CSRFTOKEN=self.csrf)

    def patch(self, presentacion_id, datos):
        return self.client.patch(self.url(extra=f"{presentacion_id}/"), datos, format="json",
                                 HTTP_X_CSRFTOKEN=self.csrf)

    def assert_error(self, response, status, code, campo=None):
        self.assertEqual(response.status_code, status, response.data)
        self.assertEqual(response.data["code"], code)
        if campo:
            self.assertIn(campo, response.data["errors"])


class AltaPresentacionesTests(BasePresentaciones):
    def test_crea_con_factor_precio_explicito_y_codigo_con_ceros(self):
        response = self.post(CAJA)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(set(response.data), CAMPOS)
        self.assertEqual((response.data["factor"], response.data["precio_venta"], response.data["codigo_barras"]),
                         ("12.000000", "5.40", "000123"))
        reserva = CodigoBarras.objects.get()
        self.assertEqual((reserva.codigo, reserva.presentacion_id), ("000123", response.data["id"]))

    def test_rechaza_factor_precision_y_formatos(self):
        casos = [({**CAJA, "factor": "0"}, "factor"), ({**CAJA, "factor": "-1"}, "factor"),
                 ({**CAJA, "factor": 12}, "factor"), ({**CAJA, "factor": "0.0000001"}, "factor"),
                 ({**CAJA, "factor": "1e3"}, "factor"), ({**CAJA, "precio_venta": "1.001"}, "precio_venta"),
                 ({**CAJA, "codigo_barras": 123}, "codigo_barras"), ({**CAJA, "codigo_barras": "  "}, "codigo_barras"),
                 ({k: v for k, v in CAJA.items() if k != "precio_venta"}, "precio_venta"),
                 ({**CAJA, "producto_id": 1}, "producto_id")]
        for datos, campo in casos:
            with self.subTest(campo=campo, datos=datos):
                self.assert_error(self.post(datos), 400, "validation_error", campo)
        self.assertFalse(Presentacion.objects.exists())

    def test_nombre_y_codigo_unicos_sin_escrituras_parciales(self):
        self.assertEqual(self.post(CAJA).status_code, 201)
        self.assert_error(self.post({**CAJA, "nombre": " caja X12 ", "codigo_barras": None}), 400,
                          "validation_error", "nombre")
        otro = crear_producto_prueba(self.negocio, sku="JUGO")
        self.assert_error(self.post({**CAJA, "nombre": "Pack"}, otro.pk), 400, "validation_error", "codigo_barras")
        # El código choca: la presentación tampoco queda creada.
        self.assertEqual(Presentacion.objects.count(), 1)
        self.assertEqual(self.post({**CAJA, "codigo_barras": "123"}, otro.pk).status_code, 201)

    def test_capacidades_y_producto_ajeno(self):
        habilitar(self.ctx, codigos_barras=False)
        self.assert_error(self.post(CAJA), 400, "validation_error", "codigo_barras")
        self.assertEqual(self.post({**CAJA, "codigo_barras": None}).status_code, 201)
        habilitar(self.ctx, presentaciones=False)
        self.assert_error(self.post({**CAJA, "nombre": "Pack 6", "codigo_barras": None}), 400,
                          "validation_error", "non_field_errors")
        self.assertEqual(self.client.get(self.url(extra="opciones/")).data["count"], 0)
        self.assert_error(self.post(CAJA, self.ajeno.pk), 404, "not_found")

    def test_permisos_de_opciones_para_operar(self):
        self.post(CAJA)
        usuario = get_user_model().objects.create_user(username="cajero")
        Membresia.objects.create(usuario=usuario, negocio=self.negocio,
                                 rol=crear_rol(self.negocio, "Cajero", ["registrar_venta"]))
        self.login(usuario)
        self.assertEqual(self.client.get(self.url(extra="opciones/")).data["count"], 1)
        self.assert_error(self.client.get(self.url()), 403, "permission_denied")
        self.assert_error(self.post({**CAJA, "nombre": "Otra"}), 403, "permission_denied")


class EdicionPresentacionesTests(BasePresentaciones):
    def setUp(self):
        super().setUp()
        self.caja = Presentacion.objects.get(pk=self.post(CAJA).data["id"])

    def usar(self):
        movimiento = crear_movimiento_prueba(self.producto, self.ctx.administrador, tipo="entrada",
                                             cantidad=Decimal("12"))
        # Doble de datos: B10 registrará movimientos por presentación; aquí solo marcamos su uso.
        MovimientoInventario.objects.filter(pk=movimiento.pk).update(
            presentacion=self.caja, presentacion_nombre=self.caja.nombre, cantidad_operacion=Decimal("1"),
            factor_conversion=Decimal("12"), unidad_operacion="unidad")

    def test_factor_libre_antes_de_usar_y_protegido_despues(self):
        self.assertEqual(self.patch(self.caja.pk, {"factor": "24"}).data["factor"], "24.000000")
        self.patch(self.caja.pk, {"factor": "12"})
        self.usar()
        self.assert_error(self.patch(self.caja.pk, {"factor": "6", "nombre": "Caja x6"}), 409, "conflict")
        self.caja.refresh_from_db()
        self.assertEqual((self.caja.factor, self.caja.nombre), (Decimal("12"), "Caja x12"))
        response = self.patch(self.caja.pk, {"precio_venta": "5.00", "factor": "12.000"})
        self.assertEqual(response.status_code, 200, response.data)

    def test_codigo_null_archiva_y_reactivar_conserva_reserva(self):
        self.assertIsNone(self.patch(self.caja.pk, {"codigo_barras": None}).data["codigo_barras"])
        self.assertFalse(CodigoBarras.objects.get().activo)
        otro = crear_producto_prueba(self.negocio, sku="JUGO")
        # Archivada sigue reservada para su artículo.
        self.assert_error(self.post({**CAJA, "nombre": "Pack"}, otro.pk), 400, "validation_error", "codigo_barras")
        self.assertEqual(self.patch(self.caja.pk, {"codigo_barras": "000123"}).data["codigo_barras"], "000123")
        self.assertEqual(CodigoBarras.objects.count(), 1)

    def test_desactivar_y_filtros(self):
        self.patch(self.caja.pk, {"activo": False})
        self.assertEqual(self.client.get(self.url(), {"activo": "false"}).data["count"], 1)
        self.assertEqual(self.client.get(self.url(extra="opciones/")).data["count"], 0)
        self.assert_error(self.client.get(self.url(extra="opciones/"), {"activo": "false"}), 400,
                          "validation_error", "activo")
        self.assert_error(self.patch(self.caja.pk, {}), 400, "validation_error")


@override_settings(DEBUG=True)
class DocumentacionPresentacionesTests(TestCase):
    def test_rutas_documentadas(self):
        schema = APIClient().get("/api/schema/?format=json").data
        base = "/api/v1/negocios/{negocio_id}/productos/{producto_id}/presentaciones/"
        self.assertEqual(set(schema["paths"][base]), {"get", "post"})
        self.assertIn("409", schema["paths"][base + "{presentacion_id}/"]["patch"]["responses"])
        alta = schema["components"]["schemas"]["CrearPresentacionRequest"]
        self.assertEqual(alta["properties"]["factor"]["type"], "string")
        self.assertEqual(set(alta["required"]), {"nombre", "factor", "precio_venta"})
