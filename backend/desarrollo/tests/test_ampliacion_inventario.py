"""Paso B12 (#131): 80 lotes reales, ventas con presentaciones y conciliación independiente."""
import json
import os
import tempfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from io import StringIO
from threading import Barrier
from unittest import mock
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection, connections, reset_queries
from django.db.models import Count, F, Sum
from django.test import TestCase, TransactionTestCase, override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework.exceptions import APIException

from accesos.models import Membresia, RolPermiso
from api.common.access import resolver_contexto_negocio
from catalogo.models import ConfiguracionProductos, Presentacion, Producto
from desarrollo.ampliaciones.catalogos import CLAVE_CATALOGOS, aplicar_catalogos
from desarrollo.ampliaciones.inventario import CLAVE_INVENTARIO, LOTES, VENTAS, aplicar_inventario
from desarrollo.ampliaciones.productos import aplicar_productos
from desarrollo.models import CargaDesarrollo
from desarrollo.services import CLAVE, cargar_desarrollo
from inventario.models import (
    AsignacionMovimientoLote, AsignacionTransicionLote, Existencia, Lote, MovimientoInventario, SaldoLote,
    TransicionLotes,
)
from inventario.vencimientos import clasificar_vencimiento, fecha_operacion
from ventas.models import AnulacionVenta, DetalleVenta, Venta
from ventas.services.anulacion import anular_venta
from ventas.services.confirmacion import confirmar_venta

PASSWORD = "Pruebas-Seed-131!"
SETTINGS = {"DEBUG": True, "PASSWORD_HASHERS": ["django.contrib.auth.hashers.MD5PasswordHasher"]}


def _estado():
    return tuple(list(m.objects.order_by("id").values()) for m in (
        Lote, SaldoLote, Existencia, MovimientoInventario, TransicionLotes, Venta, AnulacionVenta,
        ConfiguracionProductos, Producto,
    )) + (CargaDesarrollo.objects.count(),)


def _preparar():
    base, _ = cargar_desarrollo(PASSWORD)
    aplicar_catalogos()
    aplicar_productos()
    return base


@override_settings(**SETTINGS)
class AmpliacionInventarioTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.base, _ = cargar_desarrollo(PASSWORD)

    def test_requiere_los_pasos_de_catalogos_y_productos(self):
        antes = _estado()
        with self.assertRaisesMessage(CommandError, CLAVE_CATALOGOS):
            aplicar_inventario()
        aplicar_catalogos()
        with self.assertRaisesMessage(CommandError, "gestion-negocios-demo-f4-productos-v1"):
            aplicar_inventario()
        self.assertEqual(Lote.objects.count(), 0)
        self.assertEqual(Venta.objects.count(), 40)
        self.assertTrue(antes)

    def test_primera_carga_crea_80_lotes_reales_y_conserva_v1(self):
        aplicar_catalogos()
        aplicar_productos()
        v1 = list(Producto.objects.filter(sku__startswith="DEMO-").order_by("id").values("id", "sku", "nombre", "precio_venta"))
        ventas_v1 = list(Venta.objects.order_by("id").values())
        movimientos_v1 = list(MovimientoInventario.objects.order_by("id").values())
        self.assertEqual((len(v1), len(ventas_v1)), (200, 40))

        datos, creado = aplicar_inventario()
        self.assertTrue(creado)
        self.assertEqual(Lote.objects.count(), 80)
        self.assertEqual(sorted(datos["referencias"]["inventario.Lote"]), sorted(Lote.objects.values_list("id", flat=True)))
        por_negocio = {tipo: Lote.objects.filter(negocio_id=self.base["negocios"][tipo]["id"]).count() for tipo in LOTES}
        self.assertEqual(por_negocio, LOTES)
        # Los 200 productos, las 40 ventas y los movimientos previos conservan sus IDs y valores.
        self.assertEqual(list(Producto.objects.filter(sku__startswith="DEMO-").order_by("id").values("id", "sku", "nombre", "precio_venta")), v1)
        self.assertEqual(list(Venta.objects.filter(pk__in=[v["id"] for v in ventas_v1]).order_by("id").values()), ventas_v1)
        self.assertEqual(list(MovimientoInventario.objects.filter(pk__in=[m["id"] for m in movimientos_v1]).order_by("id").values()), movimientos_v1)
        self.assertEqual(Venta.objects.count(), 40 + sum(len(v) for v in VENTAS.values()))
        self.assertEqual(AnulacionVenta.objects.count(), 10 + 3)
        # Cada lote nació de una asignación real positiva: no hay lotes vacíos creados a mano.
        con_origen = set(AsignacionTransicionLote.objects.filter(cantidad__gt=0).values_list("lote_id", flat=True)) | set(
            AsignacionMovimientoLote.objects.filter(cantidad__gt=0).values_list("lote_id", flat=True))
        self.assertEqual(con_origen, set(Lote.objects.values_list("id", flat=True)))
        # Fecha base del primer paso, sin renovarla en este.
        self.assertEqual(datos["fecha_base"], CargaDesarrollo.objects.get(clave=CLAVE_CATALOGOS).datos["fecha_base"])

    def test_fechas_variadas_y_stock_fisico_distinto_del_vendible(self):
        aplicar_catalogos()
        aplicar_productos()
        aplicar_inventario()
        hoy = fecha_operacion()
        estados = Counter()
        for lote in Lote.objects.select_related("producto__negocio"):
            configuracion = ConfiguracionProductos.objects.get(negocio=lote.negocio)
            estados[clasificar_vencimiento(
                lote.fecha_vencimiento, hoy=hoy, dias_alerta=configuracion.dias_alerta_vencimiento)] += 1
        self.assertEqual({"sin_fecha", "vencido", "proximo", "vigente"}, set(estados))
        self.assertTrue(all(cuenta > 3 for cuenta in estados.values()), estados)
        cantidades = {s.cantidad for s in SaldoLote.objects.all()}
        self.assertGreater(len(cantidades), 20)
        # Al menos un producto tiene stock físico no vendible (lote vencido con saldo).
        vencidos = SaldoLote.objects.filter(lote__fecha_vencimiento__lt=hoy, cantidad__gt=0)
        self.assertTrue(vencidos.exists())

    def test_conciliacion_independiente_de_cantidades_versiones_dinero_y_vinculos(self):
        aplicar_catalogos()
        aplicar_productos()
        aplicar_inventario()
        # Cantidades: la suma de saldos por lote iguala la existencia y no hay saldos negativos.
        for producto in Producto.objects.filter(control_lotes=True):
            suma = SaldoLote.objects.filter(producto=producto).aggregate(s=Sum("cantidad"))["s"] or Decimal("0")
            self.assertEqual(suma, Existencia.objects.get(producto=producto).cantidad, producto.sku)
        self.assertFalse(SaldoLote.objects.filter(cantidad__lt=0).exists())
        # Versiones: movimientos + transiciones por producto.
        movimientos = dict(MovimientoInventario.objects.values_list("producto_id").annotate(n=Count("id")))
        transiciones = dict(TransicionLotes.objects.values_list("producto_id").annotate(n=Count("id")))
        for existencia in Existencia.objects.all():
            esperado = movimientos.get(existencia.producto_id, 0) + transiciones.get(existencia.producto_id, 0)
            self.assertEqual(existencia.version, esperado, existencia.producto_id)
        # Saldo de cada lote = asignaciones de transición + de movimientos.
        for saldo in SaldoLote.objects.all():
            total = (AsignacionTransicionLote.objects.filter(lote_id=saldo.lote_id).aggregate(s=Sum("cantidad"))["s"] or 0) + (
                AsignacionMovimientoLote.objects.filter(lote_id=saldo.lote_id).aggregate(s=Sum("cantidad"))["s"] or 0)
            self.assertEqual(saldo.cantidad, total, saldo.lote_id)
        # Dinero: total = suma de subtotales; el subtotal = cantidad × precio redondeado a centavos.
        for venta in Venta.objects.all():
            self.assertEqual(venta.total, DetalleVenta.objects.filter(venta=venta).aggregate(s=Sum("subtotal"))["s"])
        # Vínculos: cada venta nueva con lotes tiene un movimiento de salida por detalle y su anulación una entrada.
        nuevas = Venta.objects.exclude(detalles__origen_stock__isnull=True).distinct()
        self.assertTrue(nuevas.exists())
        for venta in nuevas:
            detalles = venta.detalles.count()
            salidas = MovimientoInventario.objects.filter(vinculo_venta__detalle__venta=venta, tipo="salida").count()
            self.assertEqual(salidas, detalles)
            if hasattr(venta, "anulacion"):
                entradas = MovimientoInventario.objects.filter(vinculo_venta__detalle__venta=venta, tipo="entrada").count()
                self.assertEqual(entradas, detalles)
                neto = AsignacionMovimientoLote.objects.filter(
                    movimiento__vinculo_venta__detalle__venta=venta).aggregate(s=Sum("cantidad"))["s"]
                self.assertEqual(neto, 0)
        # Las ventas con presentación y varios lotes están realmente presentes.
        multilote = Venta.objects.annotate(lotes=Count("detalles__vinculos_movimientos__movimiento__asignaciones_lote", distinct=True))
        self.assertTrue(multilote.filter(lotes__gte=2).exists())
        self.assertTrue(DetalleVenta.objects.filter(presentacion__isnull=False).exists())

    def test_repetir_no_escribe_y_conserva_ediciones_locales(self):
        aplicar_catalogos()
        aplicar_productos()
        datos, _ = aplicar_inventario()
        producto = Producto.objects.get(negocio_id=self.base["negocios"]["tienda"]["id"], sku="F4-001")
        producto.nombre = "Editado localmente"
        producto.save()
        antes = _estado()
        # La preparación supera 9000 consultas; sin limpiar el registro, el
        # contexto puede observar una lista vacía al rotar el buffer de Django.
        reset_queries()
        with CaptureQueriesContext(connection) as consultas:
            repetido, creado = aplicar_inventario()
        self.assertGreater(len(consultas), 0, "El replay debe observarse, no pasar con una captura vacía.")
        self.assertFalse(creado)
        self.assertEqual(repetido, datos)
        self.assertEqual(_estado(), antes)
        self.assertFalse(any(q["sql"].lstrip().upper().startswith(("INSERT", "UPDATE", "DELETE")) for q in consultas))

    def test_conserva_cuentas_roles_permisos_y_claves(self):
        aplicar_catalogos()
        aplicar_productos()
        usuarios = list(get_user_model().objects.order_by("id").values("id", "username", "password", "is_active"))
        roles = (list(Membresia.objects.order_by("id").values()), list(RolPermiso.objects.order_by("id").values()))
        aplicar_inventario()
        self.assertEqual(list(get_user_model().objects.order_by("id").values("id", "username", "password", "is_active")), usuarios)
        self.assertEqual((list(Membresia.objects.order_by("id").values()), list(RolPermiso.objects.order_by("id").values())), roles)

    def test_fallo_intermedio_revierte_todo_el_paso(self):
        aplicar_catalogos()
        aplicar_productos()
        antes = _estado()
        original = confirmar_venta
        llamadas = []

        def fallar_en_la_segunda(*args, **kwargs):
            llamadas.append(1)
            if len(llamadas) == 5:
                raise RuntimeError("Fallo intermedio")
            return original(*args, **kwargs)
        with mock.patch("desarrollo.ampliaciones.inventario.confirmar_venta", fallar_en_la_segunda):
            with self.assertRaises(RuntimeError):
                aplicar_inventario()
        self.assertEqual(_estado(), antes)
        self.assertEqual(Lote.objects.count(), 0)
        aplicar_inventario()  # Sin el fallo, el paso se completa desde el estado limpio.
        self.assertEqual(Lote.objects.count(), 80)

    def test_configuracion_editada_localmente_detiene_sin_escrituras(self):
        aplicar_catalogos()
        aplicar_productos()
        ConfiguracionProductos.objects.filter(negocio_id=self.base["negocios"]["tienda"]["id"]).update(version=7)
        antes = _estado()
        with self.assertRaisesMessage(CommandError, "modificada localmente"):
            aplicar_inventario()
        self.assertEqual(_estado(), antes)
        self.assertFalse(CargaDesarrollo.objects.filter(clave=CLAVE_INVENTARIO).exists())

    def test_saldo_local_insuficiente_rechaza_sin_reponer_stock(self):
        aplicar_catalogos()
        aplicar_productos()
        negocio_id = self.base["negocios"]["ferreteria"]["id"]
        Existencia.objects.filter(negocio_id=negocio_id, producto__sku__startswith="DEMO-").update(cantidad=Decimal("0.000"))
        antes = _estado()
        with self.assertRaisesMessage(CommandError, "no se repone stock"):
            aplicar_inventario()
        self.assertEqual(_estado(), antes)


@override_settings(**SETTINGS)
class ConcurrenciaInventarioTests(TransactionTestCase):
    def setUp(self):
        if connection.vendor != "postgresql":
            self.skipTest("Requiere PostgreSQL real.")
        self.base = _preparar()

    def paralelo(self, operaciones):
        barrera = Barrier(len(operaciones))

        def ejecutar(operacion):
            connections.close_all()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '20s'")
                    cursor.execute("SET statement_timeout = '40s'")
                barrera.wait(timeout=20)
                try:
                    return 200, operacion()
                except APIException as error:
                    return error.status_code, error.detail
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=len(operaciones)) as pool:
            return list(pool.map(ejecutar, operaciones))

    def conciliar(self):
        for producto in Producto.objects.filter(control_lotes=True):
            suma = SaldoLote.objects.filter(producto=producto).aggregate(s=Sum("cantidad"))["s"] or Decimal("0")
            self.assertEqual(suma, Existencia.objects.get(producto=producto).cantidad, producto.sku)
        self.assertFalse(SaldoLote.objects.filter(cantidad__lt=0).exists())
        self.assertFalse(Existencia.objects.filter(cantidad__lt=0).exists())

    def test_primera_carga_simultanea_no_duplica(self):
        resultados = self.paralelo([aplicar_inventario, aplicar_inventario])
        self.assertEqual(sorted(r[0] for r in resultados), [200, 200])
        self.assertEqual(sorted(r[1][1] for r in resultados), [False, True])
        self.assertEqual(Lote.objects.count(), 80)
        self.assertEqual(CargaDesarrollo.objects.filter(clave=CLAVE_INVENTARIO).count(), 1)
        self.assertEqual(Venta.objects.count(), 40 + 9)
        self.conciliar()

    def _venta_no_anulada(self, tipo):
        aplicar_inventario()
        return Venta.objects.filter(
            negocio_id=self.base["negocios"][tipo]["id"], observaciones__startswith="Venta DEMO F4", anulacion__isnull=True,
        ).order_by("id").first()

    def test_doble_anulacion_simultanea_devuelve_una_sola_vez(self):
        venta = self._venta_no_anulada("farmacia")
        contexto = lambda: resolver_contexto_negocio(
            get_user_model().objects.get(pk=self.base["usuarios"]["seed_compartido"]), self.base["negocios"]["farmacia"]["id"])
        antes = Existencia.objects.filter(negocio_id=venta.negocio_id).aggregate(s=Sum("cantidad"))["s"]
        total_venta = DetalleVenta.objects.filter(venta=venta).count()
        resultados = self.paralelo([
            lambda: anular_venta(contexto(), venta.pk, clave_operacion=uuid4(), motivo="Doble anulación A").pk,
            lambda: anular_venta(contexto(), venta.pk, clave_operacion=uuid4(), motivo="Doble anulación B").pk,
        ])
        self.assertEqual(sorted(r[0] for r in resultados), [200, 409])
        self.assertEqual(AnulacionVenta.objects.filter(venta=venta).count(), 1)
        self.assertEqual(MovimientoInventario.objects.filter(
            vinculo_venta__detalle__venta=venta, tipo="entrada").count(), total_venta)
        despues = Existencia.objects.filter(negocio_id=venta.negocio_id).aggregate(s=Sum("cantidad"))["s"]
        self.assertGreater(despues, antes)
        self.conciliar()

    def test_respuesta_perdida_reintenta_con_la_misma_clave_sin_duplicar(self):
        venta = self._venta_no_anulada("ferreteria")
        contexto = lambda: resolver_contexto_negocio(
            get_user_model().objects.get(pk=self.base["usuarios"]["seed_admin_ferreteria"]), venta.negocio_id)
        clave = uuid4()
        resultados = self.paralelo([
            lambda: anular_venta(contexto(), venta.pk, clave_operacion=clave, motivo="Reintento tras respuesta perdida").pk,
            lambda: anular_venta(contexto(), venta.pk, clave_operacion=clave, motivo="Reintento tras respuesta perdida").pk,
        ])
        self.assertEqual([r[0] for r in resultados], [200, 200])
        self.assertEqual(len({r[1] for r in resultados}), 1)
        self.assertEqual(AnulacionVenta.objects.filter(venta=venta).count(), 1)
        self.conciliar()

    def test_ventas_simultaneas_del_mismo_producto_no_dejan_negativos(self):
        aplicar_inventario()
        negocio_id = self.base["negocios"]["tienda"]["id"]
        producto = Producto.objects.get(negocio_id=negocio_id, sku="F4-001")
        presentacion = Presentacion.objects.get(producto=producto, nombre="Botella 500 ml")
        vendible = Existencia.objects.get(producto=producto).cantidad
        version = ConfiguracionProductos.objects.get(negocio_id=negocio_id).version
        unidades = int(vendible / presentacion.factor * Decimal("0.6"))  # Dos ventas no caben juntas.
        self.assertGreater(unidades, 0)

        def vender():
            contexto = resolver_contexto_negocio(
                get_user_model().objects.get(pk=self.base["usuarios"]["seed_vendedor_tienda"]), negocio_id)
            return confirmar_venta(contexto, clave_operacion=uuid4(), configuracion_version_esperada=version, detalles=[{
                "producto_id": producto.pk, "cantidad": f"{unidades}.000",
                "precio_unitario_esperado": format(presentacion.precio_venta, ".2f"),
                "presentacion_id": presentacion.pk, "unidad_esperada": producto.unidad,
                "factor_esperado": format(presentacion.factor, "f"),
            }]).pk
        resultados = self.paralelo([vender, vender])
        self.assertEqual(sorted(r[0] for r in resultados)[0], 200, resultados)
        self.assertEqual(sorted(r[0] for r in resultados)[1], 400)
        self.assertEqual(Existencia.objects.get(producto=producto).cantidad, vendible - Decimal(unidades) * presentacion.factor)
        self.conciliar()


@override_settings(**SETTINGS)
class ComandoAmpliarFase4Tests(TestCase):
    def setUp(self):
        # También al ejecutar manage.py test directamente: los archivos nunca
        # comparten el storage de la base personal.
        carpeta = tempfile.TemporaryDirectory(prefix="gestion-seed-comando-f4-")
        self.addCleanup(carpeta.cleanup)
        self.enterContext(override_settings(DJANGO_PRIVATE_MEDIA_ROOT=carpeta.name))

    def ejecutar(self, *opciones):
        salida = StringIO()
        with mock.patch.dict(os.environ, {"SEED_DESARROLLO_PASSWORD": PASSWORD}):
            call_command("seed_desarrollo", "--confirmar-desarrollo", "--json", *opciones, stdout=salida)
        return json.loads(salida.getvalue())

    def test_sin_la_opcion_el_comando_v1_no_cambia(self):
        manifiesto = self.ejecutar()
        self.assertNotIn("ampliaciones", manifiesto)
        self.assertEqual(Lote.objects.count(), 0)
        self.assertFalse(CargaDesarrollo.objects.filter(clave=CLAVE_INVENTARIO).exists())

    def test_ampliar_fase4_aplica_los_cuatro_pasos_y_repetir_no_escribe(self):
        v1 = self.ejecutar()
        primera = self.ejecutar("--ampliar-fase4")
        self.assertEqual(sorted(primera["ampliaciones"]), ["archivos", "catalogos", "inventario", "productos"])
        self.assertTrue(all(p["aplicado_ahora"] for p in primera["ampliaciones"].values()))
        self.assertEqual({k: v for k, v in primera.items() if k != "ampliaciones"}, v1)
        self.assertEqual(Lote.objects.count(), 80)
        antes = _estado()
        segunda = self.ejecutar("--ampliar-fase4")
        self.assertFalse(any(p["aplicado_ahora"] for p in segunda["ampliaciones"].values()))
        self.assertEqual(_estado(), antes)
