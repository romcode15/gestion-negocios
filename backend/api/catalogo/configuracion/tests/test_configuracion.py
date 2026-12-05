import time
from concurrent.futures import ThreadPoolExecutor
from threading import Event

from django.contrib.auth import get_user_model
from django.db import close_old_connections, connections, transaction
from django.test import TestCase, TransactionTestCase, override_settings
from rest_framework.exceptions import APIException
from rest_framework.test import APIClient

from accesos.models import Membresia
from api.catalogo.configuracion.services import actualizar_configuracion
from api.common.access import resolver_contexto_negocio
from catalogo.configuracion import bloquear_configuracion
from catalogo.models import Categoria, ConfiguracionProductos, Marca
from catalogo.unidades import CODIGOS_UNIDAD
from tests.support.api import crear_rol
from tests.support.factories import crear_contexto_negocio, crear_dos_negocios
from tests.support.fase2 import crear_producto_prueba

CAPACIDADES = ["marcas", "fabricantes", "atributos", "presentaciones", "codigos_barras", "imagenes", "documentos",
               "lotes", "vencimientos"]
CAMPOS = {"negocio_id", "version", "unidades_habilitadas", *CAPACIDADES, "dias_alerta_vencimiento", "unidades_disponibles"}
TODO = {"unidades_habilitadas": list(CODIGOS_UNIDAD), **{c: True for c in CAPACIDADES}, "dias_alerta_vencimiento": 30}


def url(negocio_id):
    return f"/api/v1/negocios/{negocio_id}/configuracion/productos/"


class BaseConfiguracion(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.tienda, cls.ferreteria = crear_dos_negocios()
        cls.negocio = cls.tienda.negocio

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.login(self.tienda.administrador)

    def login(self, usuario):
        self.client.force_login(usuario)
        self.client.get("/api/v1/auth/csrf/")
        self.csrf = self.client.cookies["csrftoken"].value

    def miembro(self, username, codigos, ctx=None):
        ctx = ctx or self.tienda
        usuario = get_user_model().objects.create_user(username=f"{username}_{ctx.negocio.pk}")
        Membresia.objects.create(usuario=usuario, negocio=ctx.negocio, rol=crear_rol(ctx.negocio, f"Rol {username}", codigos))
        return usuario

    def patch(self, datos, negocio_id=None, csrf=True):
        extra = {"HTTP_X_CSRFTOKEN": self.csrf} if csrf else {}
        return self.client.patch(url(negocio_id or self.negocio.pk), datos, format="json", **extra)

    def assert_error(self, response, status, code, campos=None):
        self.assertEqual(response.status_code, status, response.content)
        self.assertEqual(set(response.data), {"code", "detail", "errors"})
        self.assertEqual(response.data["code"], code)
        if campos is not None:
            self.assertEqual(set(response.data["errors"]), set(campos), response.data)

    def estado(self, negocio=None):
        return ConfiguracionProductos.objects.filter(negocio=negocio or self.negocio).values().get()


class LecturaTests(BaseConfiguracion):
    def test_valores_iniciales_y_catalogo_de_unidades(self):
        response = self.client.get(url(self.negocio.pk))
        self.assertEqual(response.status_code, 200, response.content)
        datos = response.data
        self.assertEqual(set(datos), CAMPOS)
        self.assertEqual((datos["negocio_id"], datos["version"], datos["unidades_habilitadas"],
                          datos["dias_alerta_vencimiento"]), (self.negocio.pk, 0, ["unidad", "kg", "litro"], 30))
        self.assertTrue(all(datos[c] is False for c in CAPACIDADES))
        self.assertEqual([u["codigo"] for u in datos["unidades_disponibles"]], list(CODIGOS_UNIDAD))
        self.assertEqual(datos["unidades_disponibles"][9],
                         {"codigo": "m3", "nombre": "Metro cúbico", "dimension": "volumen", "factor_referencia": "1000.000000"})

    def test_lectura_con_permisos_operativos_minimos(self):
        for codigo in ("registrar_venta", "consultar_existencias", "listar_marcas", "crear_fabricante",
                       "listar_categorias", "editar_configuracion_productos", "transicionar_lotes"):
            with self.subTest(codigo=codigo):
                self.login(self.miembro(f"con_{codigo}", [codigo]))
                self.assertEqual(self.client.get(url(self.negocio.pk)).status_code, 200)

    def test_permisos_administrativos_de_accesos_no_bastan(self):
        self.login(self.miembro("accesos", ["listar_roles", "crear_rol", "listar_membresias", "crear_membresia",
                                            "asignar_rol"]))
        self.assert_error(self.client.get(url(self.negocio.pk)), 403, "permission_denied")

    def test_get_no_crea_filas_ni_acepta_parametros(self):
        ConfiguracionProductos.objects.filter(negocio=self.negocio).delete()
        self.assert_error(self.client.get(url(self.negocio.pk)), 400, "validation_error")
        self.assertFalse(ConfiguracionProductos.objects.filter(negocio=self.negocio).exists())
        self.assert_error(self.client.get(url(self.ferreteria.negocio.pk)), 403, "permission_denied")
        self.login(self.ferreteria.administrador)
        self.assert_error(self.client.get(url(self.ferreteria.negocio.pk) + "?version=1"), 400, "validation_error",
                          ["version"])

    def test_sin_sesion_inactivos_y_metodos(self):
        self.assert_error(APIClient().get(url(self.negocio.pk)), 403, "not_authenticated")
        self.tienda.membresia.activo = False
        self.tienda.membresia.save()
        self.assert_error(self.client.get(url(self.negocio.pk)), 403, "permission_denied")
        self.tienda.membresia.activo = True
        self.tienda.membresia.save()
        h = {"HTTP_X_CSRFTOKEN": self.csrf}
        for metodo in ("post", "put", "delete"):
            with self.subTest(metodo=metodo):
                self.assert_error(getattr(self.client, metodo)(url(self.negocio.pk), {}, format="json", **h),
                                  405, "method_not_allowed")


class EdicionTests(BaseConfiguracion):
    def test_cambio_efectivo_incrementa_version_una_vez(self):
        response = self.patch({"version_esperada": 0, **TODO})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data["version"], 1)
        self.assertTrue(all(response.data[c] for c in CAPACIDADES))
        self.assertEqual(response.data["unidades_habilitadas"], list(CODIGOS_UNIDAD))
        self.assertEqual(self.estado()["version"], 1)

    def test_no_op_y_otro_orden_de_unidades_conservan_la_version(self):
        for datos in ({"version_esperada": 0}, {"version_esperada": 0, "marcas": False},
                      {"version_esperada": 0, "unidades_habilitadas": ["litro", "unidad", "kg"]}):
            with self.subTest(datos=datos):
                response = self.patch(datos)
                self.assertEqual(response.status_code, 200, response.content)
                self.assertEqual(response.data["version"], 0)
        self.assertEqual(self.estado()["version"], 0)

    def test_omitir_campos_conserva_valores(self):
        self.assertEqual(self.patch({"version_esperada": 0, "marcas": True}).data["version"], 1)
        response = self.patch({"version_esperada": 1, "dias_alerta_vencimiento": 0})
        self.assertEqual((response.data["marcas"], response.data["dias_alerta_vencimiento"], response.data["version"]),
                         (True, 0, 2))

    def test_version_desactualizada_es_409_sin_cambios(self):
        self.patch({"version_esperada": 0, "marcas": True})
        antes = self.estado()
        response = self.patch({"version_esperada": 0, "fabricantes": True})
        self.assert_error(response, 409, "conflict", [])
        self.assertEqual(self.estado(), antes)

    def test_vencimientos_exige_lotes(self):
        antes = self.estado()
        self.assert_error(self.patch({"version_esperada": 0, "vencimientos": True}), 400, "validation_error",
                          ["vencimientos"])
        self.assertEqual(self.estado(), antes)
        response = self.patch({"version_esperada": 0, "lotes": True, "vencimientos": True})
        self.assertEqual(response.status_code, 200, response.content)

    def test_no_deshabilita_lotes_ni_vencimientos_en_uso_y_explica_el_procedimiento(self):
        self.patch({"version_esperada": 0, "lotes": True, "vencimientos": True})
        crear_producto_prueba(self.negocio, control_lotes=True, control_vencimiento=True)
        antes = self.estado()
        response = self.patch({"version_esperada": 1, "lotes": False, "vencimientos": False})
        self.assert_error(response, 400, "validation_error", ["lotes", "vencimientos"])
        self.assertIn("crea productos básicos", response.data["errors"]["lotes"][0])
        self.assert_error(self.patch({"version_esperada": 1, "vencimientos": False}), 400, "validation_error",
                          ["vencimientos"])
        self.assertEqual(self.estado(), antes)

    def test_no_retira_unidades_en_uso_incluso_de_productos_inactivos(self):
        producto = crear_producto_prueba(self.negocio, unidad="litro")
        producto.activo = False
        producto.save()
        antes = self.estado()
        response = self.patch({"version_esperada": 0, "unidades_habilitadas": ["unidad", "kg"]})
        self.assert_error(response, 400, "validation_error", ["unidades_habilitadas"])
        self.assertIn("litro", response.data["errors"]["unidades_habilitadas"][0])
        self.assertEqual(self.estado(), antes)

    def test_deshabilitar_otra_capacidad_conserva_datos(self):
        self.patch({"version_esperada": 0, "marcas": True})
        marca = Marca.objects.create(negocio=self.negocio, nombre="Andina")
        producto = crear_producto_prueba(self.negocio, marca=marca)
        self.assertEqual(self.patch({"version_esperada": 1, "marcas": False}).status_code, 200)
        producto.refresh_from_db()
        self.assertEqual(producto.marca_id, marca.pk)
        self.assertTrue(Marca.objects.filter(pk=marca.pk, activo=True).exists())

    def test_entradas_invalidas_no_modifican_nada(self):
        antes = self.estado()
        casos = [
            ({}, ["version_esperada"]), ({"marcas": True}, ["version_esperada"]),
            ({"version_esperada": "0"}, ["version_esperada"]), ({"version_esperada": True}, ["version_esperada"]),
            ({"version_esperada": -1}, ["version_esperada"]), ({"version_esperada": 0.0}, ["version_esperada"]),
            ({"version_esperada": 2 ** 53}, ["version_esperada"]),
            ({"version_esperada": 0, "marcas": "true"}, ["marcas"]), ({"version_esperada": 0, "lotes": 1}, ["lotes"]),
            ({"version_esperada": 0, "marcas": None}, ["marcas"]),
            ({"version_esperada": 0, "dias_alerta_vencimiento": 366}, ["dias_alerta_vencimiento"]),
            ({"version_esperada": 0, "dias_alerta_vencimiento": -1}, ["dias_alerta_vencimiento"]),
            ({"version_esperada": 0, "dias_alerta_vencimiento": "30"}, ["dias_alerta_vencimiento"]),
            ({"version_esperada": 0, "dias_alerta_vencimiento": True}, ["dias_alerta_vencimiento"]),
            ({"version_esperada": 0, "unidades_habilitadas": []}, ["unidades_habilitadas"]),
            ({"version_esperada": 0, "unidades_habilitadas": "kg"}, ["unidades_habilitadas"]),
            ({"version_esperada": 0, "unidades_habilitadas": ["kg", "kg", "unidad", "litro"]}, ["unidades_habilitadas"]),
            ({"version_esperada": 0, "unidades_habilitadas": ["unidad", "kg", "litro", "ton"]}, ["unidades_habilitadas"]),
            ({"version_esperada": 0, "unidades_habilitadas": [1]}, ["unidades_habilitadas"]),
            ({"version_esperada": 0, "negocio_id": 2, "version": 5, "unidades_disponibles": []},
             ["negocio_id", "version", "unidades_disponibles"]),
        ]
        for datos, campos in casos:
            with self.subTest(datos=datos):
                self.assert_error(self.patch(datos), 400, "validation_error", campos)
        self.assert_error(self.patch([{"version_esperada": 0}]), 400, "validation_error")
        self.assertEqual(self.estado(), antes)

    def test_permiso_csrf_y_aislamiento(self):
        self.login(self.miembro("lector", ["consultar_configuracion_productos"]))
        self.assert_error(self.patch({"version_esperada": 0, "marcas": True}), 403, "permission_denied")
        self.login(self.miembro("editor", ["editar_configuracion_productos"]))
        self.assert_error(self.patch({"version_esperada": 0, "marcas": True}, csrf=False), 403, "csrf_failed")
        self.assertEqual(self.patch({"version_esperada": 0, "marcas": True}).status_code, 200)
        self.assertEqual(self.estado(self.ferreteria.negocio)["version"], 0)
        self.assert_error(self.patch({"version_esperada": 0, "marcas": True}, self.ferreteria.negocio.pk),
                          403, "permission_denied")
        self.assertEqual(self.estado(self.ferreteria.negocio)["marcas"], False)


@override_settings(DEBUG=True)
class DocumentacionConfiguracionTests(TestCase):
    def test_esquema(self):
        schema = APIClient().get("/api/schema/?format=json").data
        ruta = schema["paths"]["/api/v1/negocios/{negocio_id}/configuracion/productos/"]
        self.assertEqual(set(ruta), {"get", "patch"})
        self.assertEqual(set(ruta["patch"]["responses"]), {"200", "400", "403", "409"})
        componentes = schema["components"]["schemas"]
        self.assertEqual(set(componentes["ConfiguracionProductos"]["properties"]), CAMPOS)
        entrada = componentes["PatchedActualizarConfiguracionRequest"]
        self.assertEqual(set(entrada["properties"]),
                         {"version_esperada", "unidades_habilitadas", *CAPACIDADES, "dias_alerta_vencimiento"})


class ConcurrenciaConfiguracionTests(TransactionTestCase):
    def test_patch_espera_operaciones_en_curso_y_dos_ediciones_no_se_pisan(self):
        ctx = crear_contexto_negocio()
        contexto = resolver_contexto_negocio(ctx.administrador, ctx.negocio.pk)
        bloqueado, continuar = Event(), Event()

        def operacion_en_curso():
            close_old_connections()
            try:
                with transaction.atomic():
                    bloquear_configuracion(ctx.negocio.pk)  # modo compartido, como una venta o movimiento
                    bloqueado.set()
                    continuar.wait(10)
            finally:
                connections.close_all()

        def editar(cambios):
            close_old_connections()
            try:
                return actualizar_configuracion(contexto, {"version_esperada": 0, **cambios}).version
            except APIException as error:
                return error.default_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=3) as pool:
            operacion = pool.submit(operacion_en_curso)
            self.assertTrue(bloqueado.wait(10))
            primera = pool.submit(editar, {"marcas": True})
            segunda = pool.submit(editar, {"fabricantes": True})
            time.sleep(0.5)
            self.assertFalse(primera.done() or segunda.done(), "El PATCH debe esperar el bloqueo compartido.")
            continuar.set()
            operacion.result(timeout=15)
            resultados = sorted([primera.result(timeout=15), segunda.result(timeout=15)], key=str)

        self.assertEqual(resultados, [1, "conflict"])
        configuracion = ConfiguracionProductos.objects.get(negocio=ctx.negocio)
        self.assertEqual(configuracion.version, 1)
        self.assertNotEqual(configuracion.marcas, configuracion.fabricantes)
