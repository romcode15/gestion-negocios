from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from catalogo.models import Marca

from .base_nombrados import CAMPOS, CasosNombrados


class MarcasTests(CasosNombrados, TestCase):
    modelo, ruta, capacidad, singular, plural, campo_producto = Marca, "marcas", "marcas", "marca", "marcas", "marca"


@override_settings(DEBUG=True)
class DocumentacionMarcasTests(TestCase):
    def test_esquema(self):
        schema = APIClient().get("/api/schema/?format=json").data
        base = "/api/v1/negocios/{negocio_id}/marcas/"
        self.assertEqual(set(schema["paths"][base]), {"get", "post"})
        self.assertEqual(set(schema["paths"][base + "{id}/"]), {"get", "patch"})
        self.assertEqual(set(schema["paths"][base + "opciones/"]), {"get"})
        self.assertEqual(set(schema["components"]["schemas"]["Marca"]["properties"]), CAMPOS)
        self.assertEqual(set(schema["components"]["schemas"]["CrearMarcaRequest"]["properties"]), {"nombre"})
