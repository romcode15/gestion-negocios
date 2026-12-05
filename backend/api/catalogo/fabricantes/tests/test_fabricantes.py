from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from api.catalogo.marcas.tests.base_nombrados import CAMPOS, CasosNombrados
from catalogo.models import Fabricante


class FabricantesTests(CasosNombrados, TestCase):
    modelo, ruta, capacidad = Fabricante, "fabricantes", "fabricantes"
    singular, plural, campo_producto = "fabricante", "fabricantes", "fabricante"


@override_settings(DEBUG=True)
class DocumentacionFabricantesTests(TestCase):
    def test_esquema(self):
        schema = APIClient().get("/api/schema/?format=json").data
        base = "/api/v1/negocios/{negocio_id}/fabricantes/"
        self.assertEqual(set(schema["paths"][base]), {"get", "post"})
        self.assertEqual(set(schema["paths"][base + "{id}/"]), {"get", "patch"})
        self.assertEqual(set(schema["paths"][base + "opciones/"]), {"get"})
        self.assertEqual(set(schema["components"]["schemas"]["Fabricante"]["properties"]), CAMPOS)
        self.assertEqual(set(schema["components"]["schemas"]["ActualizarFabricanteRequest"]["properties"]
                             if "ActualizarFabricanteRequest" in schema["components"]["schemas"]
                             else schema["components"]["schemas"]["PatchedActualizarFabricanteRequest"]["properties"]),
                         {"nombre", "activo"})
