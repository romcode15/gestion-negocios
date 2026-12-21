from importlib import import_module
from types import SimpleNamespace

from django.apps import apps
from django.db import connection
from django.db.migrations.exceptions import IrreversibleError
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase
from rest_framework.test import APIClient

from accesos.catalogo import PERMISOS_GESTION_SUCURSALES
from accesos.models import Permiso, RolPermiso
from negocios.models import Negocio
from tests.support.api import crear_rol
from tests.support.factories import crear_contexto_negocio


class MigracionSucursalesTests(TransactionTestCase):
    def test_upgrade_conserva_datos_y_solo_amplia_administrador_general(self):
        a = crear_contexto_negocio()
        limitado = crear_rol(a.negocio, "Supervisor", ["listar_productos"])
        cliente = APIClient()
        cliente.force_login(a.administrador)
        base = f"/api/v1/negocios/{a.negocio.pk}/"
        categoria = cliente.post(base + "categorias/", {"nombre": "Preexistente"}, format="json").data
        producto = cliente.post(base + "productos/", {"categoria_id": categoria["id"], "nombre": "Producto anterior",
            "sku": "ANTES-SUC", "unidad": "unidad", "precio_venta": "2.50"}, format="json").data
        respuesta = cliente.post(base + "movimientos/", {"producto_id": producto["id"], "tipo": "entrada",
            "cantidad": "7", "motivo": "Antes de sucursales", "clave_operacion": "175ac40a-87d4-4e59-8bc6-4aeb965bc82b"}, format="json")
        self.assertEqual(respuesta.status_code, 201, respuesta.content)
        entidades = [("cuentas", "Usuario"), ("accesos", "Membresia"), ("accesos", "Rol"),
                     ("catalogo", "Categoria"), ("catalogo", "Producto"), ("catalogo", "ConfiguracionProductos"),
                     ("inventario", "Existencia"), ("inventario", "MovimientoInventario")]
        originales = {(app, modelo): list(apps.get_model(app, modelo).objects.order_by("pk").values()) for app, modelo in entidades}
        datos_negocio = list(Negocio.objects.values("id", "nombre", "tipo", "activo"))
        executor = MigrationExecutor(connection)
        ultimas = executor.loader.graph.leaf_nodes()
        try:
            executor.migrate([("accesos", "0004_permisos_fase4"), ("negocios", "0001_initial")])
            RolPermiso.objects.filter(permiso__codigo__in=PERMISOS_GESTION_SUCURSALES).delete()
            Permiso.objects.filter(codigo__in=PERMISOS_GESTION_SUCURSALES).delete()
            MigrationExecutor(connection).migrate(ultimas)
            self.assertEqual(list(Negocio.objects.values("id", "nombre", "tipo", "activo")), datos_negocio)
            self.assertFalse(Negocio.objects.exclude(matriz_id=None).exists())
            for (app, modelo), filas in originales.items():
                self.assertEqual(list(apps.get_model(app, modelo).objects.order_by("pk").values()), filas, modelo)
            self.assertEqual(set(RolPermiso.objects.filter(rol=a.rol, permiso__codigo__in=PERMISOS_GESTION_SUCURSALES)
                                 .values_list("permiso__codigo", flat=True)), PERMISOS_GESTION_SUCURSALES)
            self.assertEqual(set(RolPermiso.objects.filter(rol=limitado).values_list("permiso__codigo", flat=True)), {"listar_productos"})
        finally:
            MigrationExecutor(connection).migrate(ultimas)

    def test_reversion_no_puede_borrar_relacion_con_sucursales_existentes(self):
        a = crear_contexto_negocio()
        sucursal = Negocio.objects.create(nombre="Local vinculado", tipo="tienda", matriz=a.negocio)
        modulo = import_module("negocios.migrations.0002_sucursales")
        with self.assertRaises(IrreversibleError):
            modulo.proteger_reversion(apps, SimpleNamespace(connection=connection))
        self.assertEqual(Negocio.objects.get(pk=sucursal.pk).matriz_id, a.negocio.pk)
