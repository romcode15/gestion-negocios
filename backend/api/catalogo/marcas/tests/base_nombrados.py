"""Casos comunes de marcas y fabricantes; cada catálogo los ejecuta con sus permisos y modelo."""
from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from accesos.models import Membresia
from api.catalogo.configuracion.services import actualizar_configuracion
from api.common.access import resolver_contexto_negocio
from catalogo.models import ConfiguracionProductos
from tests.support.api import crear_rol
from tests.support.factories import crear_dos_negocios
from tests.support.fase2 import crear_producto_prueba

CAMPOS = {"id", "negocio_id", "nombre", "activo"}


def habilitar(contexto_negocio, **capacidades):
    contexto = resolver_contexto_negocio(contexto_negocio.administrador, contexto_negocio.negocio.pk)
    version = ConfiguracionProductos.objects.get(negocio=contexto_negocio.negocio).version
    return actualizar_configuracion(contexto, {"version_esperada": version, **capacidades})


class CasosNombrados:
    """Mixin: definir modelo, ruta, capacidad, singular, plural y campo_producto."""

    modelo = ruta = capacidad = singular = plural = campo_producto = None

    @classmethod
    def setUpTestData(cls):
        cls.tienda, cls.ferreteria = crear_dos_negocios()
        cls.negocio = cls.tienda.negocio
        habilitar(cls.tienda, **{cls.capacidad: True})
        habilitar(cls.ferreteria, **{cls.capacidad: True})
        cls.uno = cls.modelo.objects.create(negocio=cls.negocio, nombre="Andina")
        cls.dos = cls.modelo.objects.create(negocio=cls.negocio, nombre="Del Valle")
        cls.inactivo = cls.modelo.objects.create(negocio=cls.negocio, nombre="Antigua", activo=False)
        cls.ajeno = cls.modelo.objects.create(negocio=cls.ferreteria.negocio, nombre="Andina")

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.login(self.tienda.administrador)

    # --- utilidades ---
    def login(self, usuario):
        self.client.force_login(usuario)
        self.client.get("/api/v1/auth/csrf/")
        self.csrf = self.client.cookies["csrftoken"].value

    def miembro(self, username, codigos, ctx=None):
        ctx = ctx or self.tienda
        usuario = get_user_model().objects.create_user(username=f"{username}_{ctx.negocio.pk}")
        Membresia.objects.create(usuario=usuario, negocio=ctx.negocio, rol=crear_rol(ctx.negocio, f"Rol {username}", codigos))
        return usuario

    def url(self, sufijo="", negocio_id=None):
        return f"/api/v1/negocios/{negocio_id or self.negocio.pk}/{self.ruta}/{sufijo}"

    def post(self, datos, negocio_id=None, csrf=True):
        extra = {"HTTP_X_CSRFTOKEN": self.csrf} if csrf else {}
        return self.client.post(self.url(negocio_id=negocio_id), datos, format="json", **extra)

    def patch(self, pk, datos, csrf=True):
        extra = {"HTTP_X_CSRFTOKEN": self.csrf} if csrf else {}
        return self.client.patch(self.url(f"{pk}/"), datos, format="json", **extra)

    def assert_error(self, response, status, code, campos=None):
        self.assertEqual(response.status_code, status, response.content)
        self.assertEqual(set(response.data), {"code", "detail", "errors"})
        self.assertEqual(response.data["code"], code)
        if campos is not None:
            self.assertEqual(set(response.data["errors"]), set(campos), response.data)

    def ids(self, sufijo=""):
        respuesta = self.client.get(self.url(sufijo))
        self.assertEqual(respuesta.status_code, 200, respuesta.content)
        resultados = list(respuesta.data["results"])
        while respuesta.data["next"]:
            respuesta = self.client.get(respuesta.data["next"])
            resultados += respuesta.data["results"]
        self.assertTrue(all(set(r) == CAMPOS for r in resultados))
        return [r["id"] for r in resultados]

    def estado(self):
        return list(self.modelo.objects.order_by("id").values_list("id", "negocio_id", "nombre", "activo"))

    # --- listado ---
    def test_listado_paginado_con_inactivos_solo_del_negocio(self):
        primera = self.client.get(self.url())
        self.assertEqual((primera.data["count"], len(primera.data["results"])), (3, 2))
        self.assertEqual(self.ids(), [self.uno.pk, self.dos.pk, self.inactivo.pk])

    def test_busqueda_y_filtro_activo(self):
        self.assertEqual(self.ids("?search=ANDI"), [self.uno.pk])
        self.assertEqual(self.ids("?search=%20valle%20"), [self.dos.pk])
        self.assertEqual(self.ids("?activo=false"), [self.inactivo.pk])
        self.assertEqual(self.ids("?activo=true&search=a"), [self.uno.pk, self.dos.pk])
        self.assertEqual(self.client.get(self.url("?search=zzz")).data["count"], 0)

    def test_parametros_invalidos(self):
        for query, campo in (("?activo=1", "activo"), ("?orden=id", "orden"), ("?search=a&search=b", "search"),
                             (f"?search={'x' * 151}", "search"), ("?page_size=10", "page_size")):
            with self.subTest(query=query):
                self.assert_error(self.client.get(self.url(query)), 400, "validation_error", [campo])
        for page in ("0", "9", "x"):
            with self.subTest(page=page):
                self.assert_error(self.client.get(self.url(f"?page={page}")), 404, "not_found")

    # --- alta ---
    def test_alta_normalizada_y_activa(self):
        response = self.post({"nombre": "  Sol Naciente  "})
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(set(response.data), CAMPOS)
        self.assertEqual((response.data["nombre"], response.data["activo"], response.data["negocio_id"]),
                         ("Sol Naciente", True, self.negocio.pk))
        self.assertTrue(self.modelo.objects.filter(pk=response.data["id"], negocio=self.negocio).exists())

    def test_unicidad_sin_mayusculas_incluye_inactivos_y_es_por_negocio(self):
        antes = self.estado()
        for nombre in ("Andina", "ANDINA", "  andina ", "antigua"):
            with self.subTest(nombre=nombre):
                self.assert_error(self.post({"nombre": nombre}), 400, "validation_error", ["nombre"])
        self.assertEqual(self.estado(), antes)
        self.login(self.ferreteria.administrador)
        self.assertEqual(self.post({"nombre": "Del Valle"}, self.ferreteria.negocio.pk).status_code, 201)

    def test_alta_invalida_sin_cambios(self):
        antes = self.estado()
        casos = [({}, ["nombre"]), ({"nombre": ""}, ["nombre"]), ({"nombre": "   "}, ["nombre"]),
                 ({"nombre": "x" * 151}, ["nombre"]), ({"nombre": 5}, ["nombre"]), ({"nombre": None}, ["nombre"]),
                 ({"nombre": "Con\x00nul"}, ["nombre"]), ({"nombre": "Con\x07control"}, ["nombre"]),
                 ({"nombre": "Ok", "activo": False}, ["activo"]), ({"nombre": "Ok", "negocio_id": 1}, ["negocio_id"])]
        for datos, campos in casos:
            with self.subTest(datos=datos):
                self.assert_error(self.post(datos), 400, "validation_error", campos)
        self.assertEqual(self.estado(), antes)

    def test_capacidad_apagada_impide_altas_pero_conserva_lectura(self):
        habilitar(self.tienda, **{self.capacidad: False})
        antes = self.estado()
        self.assert_error(self.post({"nombre": "Nueva"}), 400, "validation_error", ["non_field_errors"])
        self.assertEqual(self.estado(), antes)
        self.assertEqual(self.ids(), [self.uno.pk, self.dos.pk, self.inactivo.pk])
        self.assertEqual(self.client.get(self.url(f"{self.uno.pk}/")).status_code, 200)
        self.assertEqual(self.client.get(self.url("opciones/")).data["count"], 0)

    def test_crear_sin_listar(self):
        self.login(self.miembro("creador", [f"crear_{self.singular}"]))
        self.assertEqual(self.post({"nombre": "Nueva"}).status_code, 201)
        self.assert_error(self.client.get(self.url()), 403, "permission_denied")
        self.assert_error(self.client.get(self.url(f"{self.uno.pk}/")), 403, "permission_denied")

    # --- detalle y edición ---
    def test_detalle_y_aislamiento(self):
        response = self.client.get(self.url(f"{self.uno.pk}/"))
        self.assertEqual(response.data, {"id": self.uno.pk, "negocio_id": self.negocio.pk, "nombre": "Andina", "activo": True})
        for pk in (self.ajeno.pk, 999999):
            with self.subTest(pk=pk):
                self.assert_error(self.client.get(self.url(f"{pk}/")), 404, "not_found")
                self.assert_error(self.patch(pk, {"nombre": "Robado"}), 404, "not_found")
        self.assert_error(self.client.get(self.url(f"{self.uno.pk}/?x=1")), 400, "validation_error", ["x"])
        self.assertEqual(self.modelo.objects.get(pk=self.ajeno.pk).nombre, "Andina")

    def test_renombrar_y_desactivar_conserva_relaciones(self):
        habilitar(self.tienda, **{self.capacidad: True})
        producto = crear_producto_prueba(self.negocio, **{self.campo_producto: self.uno})
        response = self.patch(self.uno.pk, {"nombre": "Andina Plus", "activo": False})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual((response.data["nombre"], response.data["activo"]), ("Andina Plus", False))
        producto.refresh_from_db()
        self.assertEqual(getattr(producto, f"{self.campo_producto}_id"), self.uno.pk)
        self.assertTrue(self.patch(self.uno.pk, {"activo": True}).data["activo"])
        self.assertEqual(self.patch(self.uno.pk, {"nombre": "andina plus"}).status_code, 200)

    def test_patch_invalido_sin_cambios(self):
        antes = self.estado()
        casos = [({}, ["non_field_errors"]), ({"nombre": "del valle"}, ["nombre"]), ({"nombre": "ANTIGUA"}, ["nombre"]),
                 ({"activo": "false"}, ["activo"]), ({"activo": None}, ["activo"]), ({"nombre": ""}, ["nombre"]),
                 ({"negocio_id": 2}, ["negocio_id"]), ({"id": 9, "nombre": "X"}, ["id"])]
        for datos, campos in casos:
            with self.subTest(datos=datos):
                self.assert_error(self.patch(self.uno.pk, datos), 400, "validation_error", campos)
        self.assertEqual(self.estado(), antes)

    def test_editar_no_amplia_listado_y_listar_no_edita(self):
        self.login(self.miembro("editor", [f"editar_{self.singular}"]))
        self.assertEqual(self.client.get(self.url(f"{self.uno.pk}/")).status_code, 200)
        self.assertEqual(self.patch(self.uno.pk, {"nombre": "Renombrada"}).status_code, 200)
        self.assert_error(self.client.get(self.url()), 403, "permission_denied")
        self.assert_error(self.post({"nombre": "X"}), 403, "permission_denied")
        self.login(self.miembro("lector", [f"listar_{self.plural}"]))
        self.assert_error(self.patch(self.uno.pk, {"nombre": "X"}), 403, "permission_denied")

    def test_metodos_no_publicados(self):
        h = {"HTTP_X_CSRFTOKEN": self.csrf}
        for url, metodo in ((self.url(f"{self.uno.pk}/"), "delete"), (self.url(f"{self.uno.pk}/"), "put"),
                            (self.url(), "delete"), (self.url(), "patch"), (self.url("opciones/"), "post")):
            with self.subTest(url=url, metodo=metodo):
                self.assert_error(getattr(self.client, metodo)(url, {}, format="json", **h), 405, "method_not_allowed")
        self.assertTrue(self.modelo.objects.filter(pk=self.uno.pk).exists())

    # --- opciones ---
    def test_opciones_con_permisos_minimos_solo_activos(self):
        for codigo in ("crear_producto", "editar_producto", f"crear_{self.singular}", f"editar_{self.singular}"):
            with self.subTest(codigo=codigo):
                self.login(self.miembro(f"op_{codigo}", [codigo]))
                self.assertEqual(self.ids("opciones/"), [self.uno.pk, self.dos.pk])
                self.assertEqual(self.ids("opciones/?activo=true&search=valle"), [self.dos.pk])
                self.assert_error(self.client.get(self.url("opciones/?activo=false")), 400, "validation_error",
                                  ["activo"])
                if not codigo.startswith("editar_"):
                    self.assert_error(self.client.get(self.url()), 403, "permission_denied")

    def test_opciones_rechazan_otros_permisos(self):
        self.login(self.miembro("otros", ["listar_productos", f"listar_{self.plural}", "registrar_venta"]))
        self.assert_error(self.client.get(self.url("opciones/")), 403, "permission_denied")

    # --- acceso ---
    def test_sin_sesion_csrf_inactivos_y_otro_negocio(self):
        anonimo = APIClient(enforce_csrf_checks=True)
        self.assert_error(anonimo.get(self.url()), 403, "not_authenticated")
        antes = self.estado()
        self.assert_error(self.post({"nombre": "X"}, csrf=False), 403, "csrf_failed")
        self.assert_error(self.patch(self.uno.pk, {"nombre": "X"}, csrf=False), 403, "csrf_failed")
        for objeto in (self.tienda.negocio, self.tienda.membresia):
            objeto.activo = False
            objeto.save()
            with self.subTest(objeto=type(objeto).__name__):
                self.assert_error(self.client.get(self.url()), 403, "permission_denied")
                self.assert_error(self.post({"nombre": "X"}), 403, "permission_denied")
            objeto.activo = True
            objeto.save()
        self.assert_error(self.client.get(self.url(negocio_id=self.ferreteria.negocio.pk)), 403, "permission_denied")
        self.assert_error(self.post({"nombre": "X"}, self.ferreteria.negocio.pk), 403, "permission_denied")
        self.assertEqual(self.estado(), antes)
