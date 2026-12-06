import shutil
import tempfile
from pathlib import Path

from django.core.management.base import CommandError
from django.test import TestCase, override_settings

from catalogo import archivos as almacen
from catalogo.models import ArchivoProducto, ConfiguracionProductos, Producto
from desarrollo.ampliaciones.archivos import CLAVE_ARCHIVOS, ESPECIFICACION, aplicar_archivos
from desarrollo.ampliaciones.catalogos import aplicar_catalogos
from desarrollo.ampliaciones.productos import aplicar_productos
from desarrollo.models import CargaDesarrollo
from desarrollo.services import cargar_desarrollo

PASSWORD = "Pruebas-Seed-126!"


def _estado():
    return (list(ArchivoProducto.objects.order_by("id").values()), list(Producto.objects.order_by("id").values()),
            CargaDesarrollo.objects.count())


class AmpliacionArchivosTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.base, _ = cargar_desarrollo(PASSWORD)

    def setUp(self):
        self.raiz = Path(tempfile.mkdtemp(prefix="seed-archivos-"))
        ajuste = override_settings(DJANGO_PRIVATE_MEDIA_ROOT=self.raiz)
        ajuste.enable()
        self.addCleanup(ajuste.disable)
        self.addCleanup(shutil.rmtree, self.raiz, ignore_errors=True)

    def guardados(self):
        return sorted(p for p in self.raiz.rglob("*") if p.is_file())

    def test_requiere_el_paso_de_productos(self):
        aplicar_catalogos()
        antes = _estado()
        with self.assertRaisesMessage(CommandError, "gestion-negocios-demo-f4-productos-v1"):
            aplicar_archivos()
        self.assertEqual((_estado(), self.guardados()), (antes, []))

    def test_primera_carga_y_repeticion_sin_duplicar(self):
        aplicar_catalogos()
        aplicar_productos()
        productos_v1 = list(Producto.objects.order_by("id").values())
        datos, creado = aplicar_archivos()
        self.assertTrue(creado)
        total = sum(len(e) for e in ESPECIFICACION.values())
        self.assertEqual(ArchivoProducto.objects.count(), total)
        self.assertEqual(sorted(datos["referencias"]["catalogo.ArchivoProducto"]),
                         sorted(ArchivoProducto.objects.values_list("id", flat=True)))
        self.assertEqual(len(self.guardados()), total)
        self.assertEqual(set(ArchivoProducto.objects.values_list("mime", flat=True)),
                         {"image/png", "image/jpeg", "image/webp", "application/pdf"})
        self.assertEqual(ArchivoProducto.objects.filter(activo=False).count(), 2)
        self.assertFalse(ArchivoProducto.objects.filter(negocio_id=self.base["negocios"]["tienda"]["id"]).exists())
        for registro in ArchivoProducto.objects.all():
            self.assertTrue(almacen.ruta_absoluta(registro.archivo.name).is_file())
        self.assertEqual(list(Producto.objects.order_by("id").values()), productos_v1)
        # Repetir: no escribe archivos ni registros, aunque el desarrollador haya dado de baja uno.
        ArchivoProducto.objects.filter(pk=datos["referencias"]["catalogo.ArchivoProducto"][0]).update(activo=False)
        antes, archivos = _estado(), self.guardados()
        datos2, creado2 = aplicar_archivos()
        self.assertFalse(creado2)
        self.assertEqual((_estado(), self.guardados(), datos2), (antes, archivos, datos))

    def test_capacidad_apagada_detiene_sin_escribir(self):
        aplicar_catalogos()
        aplicar_productos()
        ConfiguracionProductos.objects.filter(negocio_id=self.base["negocios"]["farmacia"]["id"]).update(documentos=False)
        antes = _estado()
        with self.assertRaisesMessage(CommandError, "documentos"):
            aplicar_archivos()
        self.assertEqual((_estado(), self.guardados()), (antes, []))
        self.assertFalse(CargaDesarrollo.objects.filter(clave=CLAVE_ARCHIVOS).exists())

    def test_sku_editado_detiene_sin_escribir(self):
        aplicar_catalogos()
        aplicar_productos()
        Producto.objects.filter(negocio_id=self.base["negocios"]["ferreteria"]["id"], sku="F4-004").update(sku="LOCAL-1")
        antes = _estado()
        with self.assertRaisesMessage(CommandError, "F4-004"):
            aplicar_archivos()
        self.assertEqual((_estado(), self.guardados()), (antes, []))
