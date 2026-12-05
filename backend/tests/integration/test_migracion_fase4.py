from importlib import import_module
from io import StringIO

from django.apps import apps as aplicaciones
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.db import connection
from django.db.migrations.exceptions import IrreversibleError
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase, override_settings

from accesos.catalogo import PERMISOS_NEGOCIO
from accesos.models import RolPermiso
from catalogo.models import ConfiguracionProductos, Marca, Producto
from desarrollo.models import CargaDesarrollo
from desarrollo.services import CLAVE, cargar_desarrollo
from negocios.models import Negocio


F3 = [("catalogo", "0001_initial"), ("inventario", "0001_initial"),
      ("ventas", "0001_initial"), ("accesos", "0003_permisos_fase3")]
ENTIDADES = [("cuentas", "Usuario"), ("negocios", "Negocio"), ("catalogo", "Categoria"),
             ("catalogo", "Producto"), ("inventario", "Existencia"), ("inventario", "MovimientoInventario"),
             ("ventas", "Venta"), ("ventas", "DetalleVenta"), ("ventas", "AnulacionVenta"),
             ("ventas", "VinculoMovimientoVenta"), ("accesos", "Membresia")]


@override_settings(DEBUG=True, PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class ActualizacionFase4Tests(TransactionTestCase):
    def test_dataset_v1_en_schema_f3_actualiza_sin_perder_ediciones_o_historia(self):
        # El comando v1 usa el mismo dataset/servicios F3, pero los modelos de ejecución
        # necesitan sus columnas actuales. Cargar primero y retirar solo esquema F4
        # vacío deja los datos reales v1 en tablas F3 para probar el upgrade.
        datos, _ = cargar_desarrollo("Pruebas-Seed-121!")
        producto = Producto.objects.get(pk=datos["negocios"]["tienda"]["productos"]["DEMO-001"])
        producto.nombre = "Nombre editado antes del upgrade"
        producto.save()
        usuario = get_user_model().objects.get(username="seed_admin_tienda")
        usuario.set_password("Edicion-Local-121!")
        usuario.save()
        inactivo = Negocio.objects.create(nombre="Inactivo previo sin preparación", tipo="otro", activo=False)
        executor = MigrationExecutor(connection)
        ultimas = executor.loader.graph.leaf_nodes()
        try:
            executor.migrate(F3)
            historicas = MigrationExecutor(connection).loader.project_state(F3).apps
            nuevos = import_module("accesos.migrations.0004_permisos_fase4").PERMISOS_FASE4
            historicas.get_model("accesos", "RolPermiso").objects.filter(permiso__codigo__in=nuevos).delete()
            historicas.get_model("accesos", "Permiso").objects.filter(codigo__in=nuevos).delete()
            originales = {}
            for app, nombre in ENTIDADES:
                modelo = historicas.get_model(app, nombre)
                campos = [f.attname for f in modelo._meta.concrete_fields]
                originales[(app, nombre)] = (campos, list(modelo.objects.order_by("pk").values(*campos)))
            self.assertNotIn("cantidad_base", originales[("ventas", "DetalleVenta")][0])
            self.assertEqual(len(originales[("catalogo", "Producto")][1]), 200)
            self.assertEqual(len(originales[("ventas", "Venta")][1]), 40)
            MigrationExecutor(connection).migrate(ultimas)
            for (app, nombre), (campos, filas) in originales.items():
                self.assertEqual(list(aplicaciones.get_model(app, nombre).objects.order_by("pk").values(*campos)), filas, nombre)
            self.assertEqual(CargaDesarrollo.objects.get(clave=CLAVE).datos, datos)
            self.assertEqual(ConfiguracionProductos.objects.count(), 4)
            self.assertFalse(ConfiguracionProductos.objects.get(negocio=inactivo).lotes)
            for negocio in datos["negocios"].values():
                self.assertEqual(set(RolPermiso.objects.filter(rol_id=negocio["roles"]["admin"]).values_list("permiso__codigo", flat=True)), set(PERMISOS_NEGOCIO))
                for rol in ("vendedor", "consulta", "anulador"):
                    self.assertEqual(RolPermiso.objects.filter(rol_id=negocio["roles"][rol]).count(), 1)
            for nombre in ("DetalleVenta", "Venta", "AnulacionVenta"):
                modelo = aplicaciones.get_model("ventas", nombre)
                if nombre == "DetalleVenta":
                    self.assertFalse(modelo.objects.exclude(cantidad_base=None, factor_conversion=None, origen_stock=None, presentacion=None).exists())
                else:
                    self.assertFalse(modelo.objects.exclude(version_contrato=1).exists())
            # Replay del comando después del upgrade conserva nombre y contraseña.
            call_command("seed_desarrollo", confirmar_desarrollo=True, stdout=StringIO())
            self.assertTrue(get_user_model().objects.get(pk=usuario.pk).check_password("Edicion-Local-121!"))
            self.assertTrue(Producto.objects.filter(pk=producto.pk, nombre=producto.nombre).exists())
        finally:
            MigrationExecutor(connection).migrate(ultimas)

    def test_reversion_rechaza_eliminar_catalogo_f4_poblado(self):
        from types import SimpleNamespace
        negocio = Negocio.objects.create(nombre="No perder catálogo", tipo="otro")
        marca = Marca.objects.create(negocio=negocio, nombre="Preservar")
        migracion = import_module("catalogo.migrations.0002_base_fase4")
        with self.assertRaises(IrreversibleError):
            migracion.proteger_reversion(aplicaciones, SimpleNamespace(connection=connection))
        self.assertTrue(Marca.objects.filter(pk=marca.pk).exists())
