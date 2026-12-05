from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accesos.models import Membresia
from api.catalogo.marcas.tests.base_nombrados import habilitar
from catalogo.models import AtributoCategoria, Categoria, ValorAtributo
from tests.support.api import crear_rol
from tests.support.factories import crear_dos_negocios
from tests.support.fase2 import crear_producto_prueba

CAMPOS = {"id", "negocio_id", "categoria_id", "codigo", "etiqueta", "tipo", "obligatorio", "activo", "opciones"}
COLOR = {"codigo": "color", "etiqueta": "Color", "tipo": "seleccion", "opciones": [
    {"codigo": "rojo", "etiqueta": "Rojo", "activo": True}, {"codigo": "azul", "etiqueta": "Azul", "activo": True}]}


class BaseAtributos(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.ctx, cls.otro = crear_dos_negocios()
        cls.negocio = cls.ctx.negocio
        cls.herramientas = Categoria.objects.create(negocio=cls.negocio, nombre="Herramientas")
        cls.ajena = Categoria.objects.create(negocio=cls.otro.negocio, nombre="Herramientas")
        habilitar(cls.ctx, atributos=True)

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.login(self.ctx.administrador)

    def login(self, usuario):
        self.client.force_login(usuario)
        self.client.get("/api/v1/auth/csrf/")
        self.csrf = self.client.cookies["csrftoken"].value

    def url(self, categoria_id=None, extra=""):
        return f"/api/v1/negocios/{self.negocio.pk}/categorias/{categoria_id or self.herramientas.pk}/atributos/{extra}"

    def post(self, datos, categoria_id=None):
        return self.client.post(self.url(categoria_id), datos, format="json", HTTP_X_CSRFTOKEN=self.csrf)

    def patch(self, atributo_id, datos):
        return self.client.patch(self.url(extra=f"{atributo_id}/"), datos, format="json", HTTP_X_CSRFTOKEN=self.csrf)

    def assert_error(self, response, status, code, campo=None):
        self.assertEqual(response.status_code, status, response.data)
        self.assertEqual(response.data["code"], code)
        if campo:
            self.assertIn(campo, response.data["errors"])


class AltaAtributosTests(BaseAtributos):
    def test_crea_los_cuatro_tipos(self):
        for datos in ({"codigo": "material", "etiqueta": " Material ", "tipo": "texto", "obligatorio": True},
                      {"codigo": "peso_neto", "etiqueta": "Peso neto", "tipo": "decimal"},
                      {"codigo": "inalambrico", "etiqueta": "Inalámbrico", "tipo": "booleano"}, COLOR):
            response = self.post(datos)
            self.assertEqual(response.status_code, 201, response.data)
            self.assertEqual(set(response.data), CAMPOS)
        material = AtributoCategoria.objects.get(codigo="material")
        self.assertEqual((material.etiqueta, material.obligatorio, material.negocio_id), ("Material", True, self.negocio.pk))
        self.assertEqual(len(AtributoCategoria.objects.get(codigo="color").opciones), 2)

    def test_rechaza_entradas_invalidas_sin_escribir(self):
        casos = [
            ({"codigo": "Color", "etiqueta": "C", "tipo": "texto"}, "codigo"),
            ({"codigo": "c", "etiqueta": "C", "tipo": "otro"}, "tipo"),
            ({"codigo": "c", "etiqueta": "C", "tipo": "seleccion"}, "opciones"),
            ({"codigo": "c", "etiqueta": "C", "tipo": "texto", "opciones": COLOR["opciones"]}, "opciones"),
            ({**COLOR, "opciones": [{"codigo": "rojo", "etiqueta": "R", "activo": False}]}, "opciones"),
            ({**COLOR, "opciones": [{"codigo": "rojo", "etiqueta": "R", "activo": True},
                                    {"codigo": "rojo", "etiqueta": "R2", "activo": True}]}, "opciones.1.codigo"),
            ({**COLOR, "opciones": [{"codigo": "rojo", "etiqueta": "R", "activo": "si"}]}, "opciones.0.activo"),
            ({"codigo": "c", "etiqueta": "C", "tipo": "texto", "extra": 1}, "extra"),
            ({"codigo": "c", "etiqueta": "C", "tipo": "texto", "obligatorio": "true"}, "obligatorio"),
        ]
        for datos, campo in casos:
            with self.subTest(campo=campo):
                self.assert_error(self.post(datos), 400, "validation_error", campo)
        self.assertFalse(AtributoCategoria.objects.exists())

    def test_codigo_unico_por_categoria_incluso_archivado(self):
        self.assertEqual(self.post(COLOR).status_code, 201)
        atributo = AtributoCategoria.objects.get()
        self.patch(atributo.pk, {"activo": False})
        self.assert_error(self.post(COLOR), 400, "validation_error", "codigo")
        otra = Categoria.objects.create(negocio=self.negocio, nombre="Pinturas")
        self.assertEqual(self.post(COLOR, otra.pk).status_code, 201)

    def test_capacidad_apagada_y_categoria_ajena(self):
        habilitar(self.ctx, atributos=False)
        self.assert_error(self.post(COLOR), 400, "validation_error", "non_field_errors")
        habilitar(self.ctx, atributos=True)
        self.assert_error(self.post(COLOR, self.ajena.pk), 404, "not_found")
        self.assert_error(self.client.get(self.url(self.ajena.pk)), 404, "not_found")
        self.assertFalse(AtributoCategoria.objects.exists())

    def test_permisos(self):
        usuario = get_user_model().objects.create_user(username="lector")
        Membresia.objects.create(usuario=usuario, negocio=self.negocio,
                                 rol=crear_rol(self.negocio, "Lector", ["listar_categorias"]))
        self.login(usuario)
        self.assertEqual(self.client.get(self.url()).status_code, 200)
        self.assert_error(self.post(COLOR), 403, "permission_denied")
        self.assert_error(self.client.get(self.url(extra="opciones/")), 403, "permission_denied")
        self.client.logout()
        self.assert_error(self.client.get(self.url()), 403, "not_authenticated")


class EdicionAtributosTests(BaseAtributos):
    def setUp(self):
        super().setUp()
        self.color = AtributoCategoria.objects.get(pk=self.post(COLOR).data["id"])
        self.producto = crear_producto_prueba(self.negocio, categoria=self.herramientas)

    def usar(self, opcion="rojo"):
        ValorAtributo.objects.create(negocio=self.negocio, producto=self.producto, atributo=self.color,
                                     tipo="seleccion", etiqueta="Color", valor_opcion=opcion)

    def test_codigo_y_tipo_libres_sin_valores_y_bloqueados_con_valores(self):
        response = self.patch(self.color.pk, {"codigo": "tono"})
        self.assertEqual(response.data["codigo"], "tono")
        self.usar()
        self.assert_error(self.patch(self.color.pk, {"tipo": "texto"}), 409, "conflict")
        self.assert_error(self.patch(self.color.pk, {"codigo": "color"}), 409, "conflict")
        self.color.refresh_from_db()
        self.assertEqual((self.color.codigo, self.color.tipo), ("tono", "seleccion"))

    def test_opcion_usada_se_desactiva_pero_no_se_quita(self):
        self.usar("rojo")
        sin_rojo = [{"codigo": "azul", "etiqueta": "Azul", "activo": True}]
        self.assert_error(self.patch(self.color.pk, {"opciones": sin_rojo}), 400, "validation_error", "opciones")
        desactivada = [{"codigo": "rojo", "etiqueta": "Rojo", "activo": False}, sin_rojo[0]]
        self.assertEqual(self.patch(self.color.pk, {"opciones": desactivada}).status_code, 200)
        opciones = self.client.get(self.url(extra="opciones/")).data["results"][0]["opciones"]
        self.assertEqual([o["codigo"] for o in opciones], ["azul"])
        self.assertTrue(ValorAtributo.objects.filter(valor_opcion="rojo").exists())

    def test_archivar_conserva_valores_y_patch_estricto(self):
        self.usar()
        response = self.patch(self.color.pk, {"activo": False, "etiqueta": "Color de pintura"})
        self.assertEqual((response.data["activo"], response.data["etiqueta"]), (False, "Color de pintura"))
        self.assertEqual(ValorAtributo.objects.count(), 1)
        self.assert_error(self.patch(self.color.pk, {}), 400, "validation_error")
        self.assert_error(self.client.put(self.url(extra=f"{self.color.pk}/"), {}, format="json",
                                          HTTP_X_CSRFTOKEN=self.csrf), 405, "method_not_allowed")
        self.assert_error(self.client.get(self.url(extra=f"{self.color.pk}/?x=1")), 400, "validation_error", "x")

    def test_listado_filtros_y_opciones(self):
        self.post({"codigo": "material", "etiqueta": "Material", "tipo": "texto", "obligatorio": True})
        self.patch(self.color.pk, {"activo": False})
        datos = self.client.get(self.url(), {"activo": "true"}).data
        self.assertEqual([a["codigo"] for a in datos["results"]], ["material"])
        self.assertEqual(self.client.get(self.url(), {"tipo": "seleccion"}).data["count"], 1)
        self.assertEqual(self.client.get(self.url(), {"obligatorio": "true"}).data["count"], 1)
        self.assertEqual(self.client.get(self.url(), {"search": "MATER"}).data["count"], 1)
        self.assert_error(self.client.get(self.url(), {"tipo": "x"}), 400, "validation_error", "tipo")
        self.assertEqual(self.client.get(self.url(extra="opciones/")).data["count"], 1)
        habilitar(self.ctx, atributos=False)
        self.assertEqual(self.client.get(self.url(extra="opciones/")).data["count"], 0)


@override_settings(DEBUG=True)
class DocumentacionAtributosTests(TestCase):
    def test_rutas_documentadas(self):
        paths = APIClient().get("/api/schema/?format=json").data["paths"]
        base = "/api/v1/negocios/{negocio_id}/categorias/{categoria_id}/atributos/"
        self.assertEqual(set(paths[base]), {"get", "post"})
        self.assertEqual(set(paths[base + "opciones/"]), {"get"})
        self.assertEqual(set(paths[base + "{atributo_id}/"]), {"get", "patch"})
        self.assertIn("409", paths[base + "{atributo_id}/"]["patch"]["responses"])
