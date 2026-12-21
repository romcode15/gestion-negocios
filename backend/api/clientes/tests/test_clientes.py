from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from accesos.models import Membresia
from clientes.models import Cliente
from tests.support.api import crear_rol
from tests.support.factories import crear_dos_negocios

CAMPOS = {"id", "negocio_id", "nombre", "documento", "telefono", "email", "direccion", "activo", "creado_en"}


class ClientesApiTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.tienda, cls.ferreteria = crear_dos_negocios()
        cls.negocio = cls.tienda.negocio
        cls.ana = Cliente.objects.create(negocio=cls.negocio, nombre="Ana Pérez", documento="0912345678")
        cls.luis = Cliente.objects.create(negocio=cls.negocio, nombre="Luis Mora", activo=False)
        cls.ajeno = Cliente.objects.create(negocio=cls.ferreteria.negocio, nombre="Ana Pérez", documento="0912345678")

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.login(self.tienda.administrador)

    def login(self, usuario):
        self.client.force_login(usuario)
        self.client.get("/api/v1/auth/csrf/")
        self.csrf = self.client.cookies["csrftoken"].value

    def url(self, sufijo="", negocio_id=None):
        return f"/api/v1/negocios/{negocio_id or self.negocio.pk}/clientes/{sufijo}"

    def post(self, datos):
        return self.client.post(self.url(), datos, format="json", HTTP_X_CSRFTOKEN=self.csrf)

    def patch(self, pk, datos):
        return self.client.patch(self.url(f"{pk}/"), datos, format="json", HTTP_X_CSRFTOKEN=self.csrf)

    def miembro(self, codigos):
        usuario = get_user_model().objects.create_user(username="cajero_clientes")
        Membresia.objects.create(usuario=usuario, negocio=self.negocio, rol=crear_rol(self.negocio, "Cajero", codigos))
        return usuario

    def test_lista_solo_del_negocio_con_filtros(self):
        respuesta = self.client.get(self.url())
        self.assertEqual(respuesta.status_code, 200)
        self.assertEqual({c["id"] for c in respuesta.data["results"]}, {self.ana.pk, self.luis.pk})
        self.assertEqual(set(respuesta.data["results"][0]), CAMPOS)
        self.assertEqual([c["id"] for c in self.client.get(self.url(), {"activo": "false"}).data["results"]], [self.luis.pk])
        self.assertEqual([c["id"] for c in self.client.get(self.url(), {"search": "09123"}).data["results"]], [self.ana.pk])
        self.assertEqual(self.client.get(self.url(), {"otro": "x"}).status_code, 400)

    def test_crear_cliente_y_documento_unico(self):
        respuesta = self.post({"nombre": "  Rosa Vera ", "email": "rosa@example.com", "telefono": "0991112222"})
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
        self.assertEqual(respuesta.data["nombre"], "Rosa Vera")
        self.assertTrue(respuesta.data["activo"])
        self.assertEqual(respuesta.data["negocio_id"], self.negocio.pk)
        duplicado = self.post({"nombre": "Otra", "documento": " 0912345678 "})
        self.assertEqual(duplicado.status_code, 400)
        self.assertIn("documento", duplicado.data["errors"])
        # Sin documento se pueden repetir.
        self.assertEqual(self.post({"nombre": "Sin doc"}).status_code, 201)
        self.assertEqual(self.post({"nombre": "Sin doc 2", "documento": ""}).status_code, 201)

    def test_rechaza_entradas_invalidas(self):
        self.assertEqual(self.post({}).status_code, 400)
        self.assertEqual(self.post({"nombre": "X", "email": "no-es-email"}).status_code, 400)
        self.assertEqual(self.post({"nombre": "X", "activo": False}).status_code, 400)
        self.assertEqual(self.post({"nombre": 123}).status_code, 400)

    def test_editar_y_desactivar(self):
        respuesta = self.patch(self.ana.pk, {"telefono": "022345678", "activo": False})
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.ana.refresh_from_db()
        self.assertEqual((self.ana.telefono, self.ana.activo), ("022345678", False))
        self.assertEqual(self.patch(self.ana.pk, {}).status_code, 400)
        self.assertEqual(self.patch(self.ajeno.pk, {"nombre": "X"}).status_code, 404)
        self.assertEqual(self.client.delete(self.url(f"{self.ana.pk}/"), HTTP_X_CSRFTOKEN=self.csrf).status_code, 405)

    def test_permisos(self):
        self.login(self.miembro(["listar_clientes"]))
        self.assertEqual(self.client.get(self.url()).status_code, 200)
        self.assertEqual(self.post({"nombre": "X"}).status_code, 403)
        self.assertEqual(self.patch(self.ana.pk, {"nombre": "X"}).status_code, 403)
        self.assertEqual(self.client.get(self.url(negocio_id=self.ferreteria.negocio.pk)).status_code, 403)

    def test_requiere_csrf(self):
        respuesta = self.client.post(self.url(), {"nombre": "X"}, format="json")
        self.assertEqual(respuesta.status_code, 403)
