from django.core.management.base import CommandError
from django.test import TestCase

from catalogo.models import (
    AtributoCategoria, CodigoBarras, ConfiguracionProductos, Presentacion, Producto, ValorAtributo,
)
from catalogo.unidades import UNIDADES
from desarrollo.ampliaciones.catalogos import aplicar_catalogos
from desarrollo.ampliaciones.productos import CLAVE_PRODUCTOS, PRODUCTOS, aplicar_productos
from desarrollo.models import CargaDesarrollo
from desarrollo.services import cargar_desarrollo
from tests.support.fase2 import crear_producto_prueba

PASSWORD = "Pruebas-Seed-125!"
DIMENSION = {codigo: dimension for codigo, _, dimension, _ in UNIDADES}


def _estado():
    return tuple(list(m.objects.order_by("id").values()) for m in (
        Producto, AtributoCategoria, ValorAtributo, Presentacion, CodigoBarras, ConfiguracionProductos,
    )) + (CargaDesarrollo.objects.count(),)


class AmpliacionProductosTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.base, _ = cargar_desarrollo(PASSWORD)

    def test_requiere_el_paso_de_catalogos(self):
        antes = _estado()
        with self.assertRaisesMessage(CommandError, "gestion-negocios-demo-f4-catalogos-v1"):
            aplicar_productos()
        self.assertEqual(_estado(), antes)

    def test_primera_carga_conserva_los_200_y_cubre_las_cuatro_dimensiones(self):
        aplicar_catalogos()
        v1 = list(Producto.objects.order_by("id").values())
        self.assertEqual(len(v1), 200)
        datos, creado = aplicar_productos()
        self.assertTrue(creado)
        self.assertEqual(list(Producto.objects.filter(pk__in=[p["id"] for p in v1]).order_by("id").values()), v1)
        nuevos = Producto.objects.filter(sku__startswith="F4-")
        self.assertEqual(nuevos.count(), sum(len(p) for p in PRODUCTOS.values()))
        self.assertEqual(sorted(datos["referencias"]["catalogo.Producto"]), sorted(nuevos.values_list("id", flat=True)))
        dimensiones = {DIMENSION[p.producto.unidad] for p in Presentacion.objects.select_related("producto")}
        self.assertEqual(dimensiones, {"conteo", "masa", "volumen", "longitud"})
        # Básicos sin campos nuevos; avanzados con marca/fabricante, código, atributos y controles.
        basicos = nuevos.filter(nombre="Artículo básico F4")
        self.assertEqual(basicos.count(), 3)
        self.assertFalse(basicos.filter(marca__isnull=False).exists() or CodigoBarras.objects.filter(
            producto__in=basicos).exists())
        self.assertTrue(nuevos.filter(control_lotes=True, control_vencimiento=True).exists())
        self.assertEqual(set(ValorAtributo.objects.values_list("tipo", flat=True)),
                         {"texto", "decimal", "booleano", "seleccion"})
        self.assertTrue(CodigoBarras.objects.filter(codigo__startswith="00").exists())
        # Solo la ferretería habilitó atributos.
        self.assertEqual(set(AtributoCategoria.objects.values_list("negocio_id", flat=True)),
                         {self.base["negocios"]["ferreteria"]["id"]})

    def test_repetir_no_escribe_y_conserva_ediciones_locales(self):
        aplicar_catalogos()
        aplicar_productos()
        producto = Producto.objects.get(negocio_id=self.base["negocios"]["tienda"]["id"], sku="F4-001")
        producto.nombre = "Editado localmente"
        producto.save()
        Presentacion.objects.filter(producto=producto, nombre="Paquete 6 botellas").update(activo=False)
        antes = _estado()
        datos, creado = aplicar_productos()
        self.assertFalse(creado)
        self.assertEqual(_estado(), antes)
        self.assertEqual(CargaDesarrollo.objects.get(clave=CLAVE_PRODUCTOS).datos, datos)

    def test_sku_local_en_conflicto_detiene_sin_escrituras(self):
        aplicar_catalogos()
        crear_producto_prueba(Producto.objects.filter(
            negocio_id=self.base["negocios"]["farmacia"]["id"]).first().negocio, sku="F4-999")
        antes = _estado()
        with self.assertRaisesMessage(CommandError, "SKU F4-"):
            aplicar_productos()
        self.assertEqual(_estado(), antes)
        self.assertFalse(CargaDesarrollo.objects.filter(clave=CLAVE_PRODUCTOS).exists())

    def test_referencia_eliminada_impide_reaplicar(self):
        aplicar_catalogos()
        datos, _ = aplicar_productos()
        carga = CargaDesarrollo.objects.get(clave=CLAVE_PRODUCTOS)
        carga.datos["referencias"]["catalogo.Producto"].append(999999999)
        carga.save()
        with self.assertRaises(CommandError):
            aplicar_productos()
