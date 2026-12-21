from django.test import TestCase

from clientes.models import Cliente
from desarrollo.ampliaciones.clientes import CLAVE_CLIENTES, ESPECIFICACION, aplicar_clientes
from desarrollo.models import CargaDesarrollo
from desarrollo.services import cargar_desarrollo

PASSWORD = "Pruebas-Seed-Clientes!"


class AmpliacionClientesTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.base, _ = cargar_desarrollo(PASSWORD)

    def test_crea_clientes_por_negocio_y_repetir_no_escribe(self):
        datos, creado = aplicar_clientes()
        self.assertTrue(creado)
        for tipo, especificacion in ESPECIFICACION.items():
            negocio_id = self.base["negocios"][tipo]["id"]
            clientes = Cliente.objects.filter(negocio_id=negocio_id)
            self.assertEqual(clientes.count(), len(especificacion["clientes"]) + len(especificacion["inactivos"]))
            self.assertEqual(
                set(clientes.filter(activo=False).values_list("nombre", flat=True)),
                {fila[0] for fila in especificacion["inactivos"]},
            )
        self.assertEqual(sorted(datos["referencias"]["clientes.Cliente"]), list(Cliente.objects.order_by("id").values_list("id", flat=True)))
        self.assertTrue(CargaDesarrollo.objects.filter(clave=CLAVE_CLIENTES).exists())

        antes = list(Cliente.objects.order_by("id").values())
        repetido, creado = aplicar_clientes()
        self.assertFalse(creado)
        self.assertEqual(repetido, datos)
        self.assertEqual(list(Cliente.objects.order_by("id").values()), antes)

    def test_conserva_ediciones_locales(self):
        aplicar_clientes()
        cliente = Cliente.objects.order_by("id").first()
        cliente.telefono = "0000000000"
        cliente.save()
        aplicar_clientes()
        cliente.refresh_from_db()
        self.assertEqual(cliente.telefono, "0000000000")
