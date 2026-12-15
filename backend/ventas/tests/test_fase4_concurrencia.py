"""Carreras reales con conexiones PostgreSQL independientes, sin reemplazar escrituras."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

from django.db import connection, connections
from django.test import TransactionTestCase
from rest_framework.exceptions import APIException

from api.common.access import resolver_contexto_negocio
from api.inventario.services import registrar_movimiento
from api.inventario.transicion import transicionar_stock_a_lotes
from api.catalogo.configuracion.services import actualizar_configuracion
from inventario.models import AsignacionMovimientoLote, Existencia, SaldoLote
from ventas.models import AnulacionVenta, Venta
from ventas.services.anulacion import anular_venta
from ventas.services.confirmacion import confirmar_venta
from ventas.tests.test_fase4 import EscenarioVentasF4


class ConcurrenciaVentasF4Tests(EscenarioVentasF4, TransactionTestCase):
    def setUp(self):
        if connection.vendor != "postgresql":
            self.skipTest("Requiere PostgreSQL real.")
        self.preparar()

    def paralelo(self, operaciones):
        barrera = Barrier(len(operaciones))
        def ejecutar(operacion):
            connections.close_all()
            try:
                contexto = resolver_contexto_negocio(self.a.administrador, self.a.negocio.pk)
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '8s'")
                    cursor.execute("SET statement_timeout = '15s'")
                    cursor.execute("SELECT pg_backend_pid()")
                    pid = cursor.fetchone()[0]
                barrera.wait(timeout=10)
                try:
                    resultado = operacion(contexto)
                    return pid, 200, resultado.pk
                except APIException as error:
                    return pid, error.status_code, None
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=len(operaciones)) as pool:
            resultados = list(pool.map(ejecutar, operaciones))
        self.assertEqual(len({r[0] for r in resultados}), len(operaciones))
        return sorted(r[1] for r in resultados)

    def confirmar(self, productos, clave=None):
        datos = dict(detalles=[self.linea(p) for p in productos], clave_operacion=clave or uuid4(),
                     configuracion_version_esperada=self.version())
        return lambda contexto: confirmar_venta(contexto, **datos)

    def conciliar(self, producto, cantidad):
        self.assertEqual(Existencia.objects.get(producto=producto).cantidad, cantidad)
        self.assertEqual(sum(SaldoLote.objects.filter(producto=producto).values_list("cantidad", flat=True)), cantidad)
        self.assertFalse(SaldoLote.objects.filter(producto=producto, cantidad__lt=0).exists())

    def test_dos_ventas_del_ultimo_saldo_no_duplican_ni_dejan_negativos(self):
        producto = self.producto()
        self.entrada(producto, "1")
        self.assertEqual(self.paralelo([self.confirmar([producto]), self.confirmar([producto])]), [200, 400])
        self.conciliar(producto, 0)
        self.assertEqual(Venta.objects.count(), 1)

    def test_misma_clave_simultanea_es_una_sola_venta_con_sus_lotes(self):
        producto = self.producto()
        self.entrada(producto, "1")
        operacion = self.confirmar([producto], uuid4())
        self.assertEqual(self.paralelo([operacion, operacion]), [200, 200])
        self.conciliar(producto, 0)
        self.assertEqual((Venta.objects.count(), AsignacionMovimientoLote.objects.filter(cantidad__lt=0).count()), (1, 1))

    def test_productos_en_orden_inverso_se_bloquean_en_orden_estable(self):
        primero, segundo = self.producto(), self.producto()
        for producto in (primero, segundo):
            self.entrada(producto, "2")
        self.assertEqual(self.paralelo([self.confirmar([primero, segundo]), self.confirmar([segundo, primero])]), [200, 200])
        for producto in (primero, segundo):
            self.conciliar(producto, 0)

    def test_anulacion_simultanea_con_claves_distintas_devuelve_una_sola_vez(self):
        producto = self.producto()
        self.entrada(producto, "1")
        venta = self.vender(producto)
        def operacion(contexto):
            return anular_venta(contexto, venta.pk, clave_operacion=uuid4(), motivo="Carrera")
        self.assertEqual(self.paralelo([operacion, operacion]), [200, 409])
        self.conciliar(producto, 1)
        self.assertEqual(AnulacionVenta.objects.count(), 1)
        self.assertEqual(AsignacionMovimientoLote.objects.filter(origen_asignacion__isnull=False).count(), 1)

    def test_anulacion_misma_clave_es_replay_sin_segunda_devolucion(self):
        producto = self.producto()
        self.entrada(producto, "1")
        venta, clave = self.vender(producto), uuid4()
        def operacion(contexto):
            return anular_venta(contexto, venta.pk, clave_operacion=clave, motivo="Respuesta perdida")
        self.assertEqual(self.paralelo([operacion, operacion]), [200, 200])
        self.conciliar(producto, 1)
        self.assertEqual(AnulacionVenta.objects.count(), 1)

    def test_salida_manual_compite_con_venta_sin_gastar_dos_veces_el_lote(self):
        producto = self.producto()
        self.entrada(producto, "1")
        lote_id = SaldoLote.objects.get(producto=producto).lote_id
        version = self.version()
        def salir(contexto):
            return registrar_movimiento(contexto, producto_id=producto.pk, tipo="salida", cantidad="1",
                motivo="Salida manual", clave_operacion=uuid4(), configuracion_version_esperada=version,
                unidad_esperada="unidad", version_esperada=1, lotes=[{"lote_id": lote_id, "cantidad": "1"}])
        self.assertIn(self.paralelo([self.confirmar([producto]), salir]), ([200, 400], [200, 409]))
        self.conciliar(producto, 0)

    def test_transicion_y_venta_ven_stock_y_politica_confirmados(self):
        producto = self.producto(control_lotes=False)
        self.entrada(producto, "2")
        version = self.version()
        def transicionar(contexto):
            return transicionar_stock_a_lotes(contexto, producto_id=producto.pk, version_esperada=1,
                configuracion_version_esperada=version, unidad_esperada="unidad", clave_operacion=uuid4(),
                motivo="Identificación física", control_vencimiento=False,
                lotes=[{"codigo": "FISICO", "cantidad": "2"}])
        resultado = self.paralelo([self.confirmar([producto]), transicionar])
        self.assertIn(resultado, ([200, 200], [200, 409]))
        producto.refresh_from_db()
        self.assertEqual(Existencia.objects.get(producto=producto).cantidad, 1)
        if producto.control_lotes:
            self.conciliar(producto, 1)
            self.assertEqual(Venta.objects.get().detalles.get().origen_stock, "con_lotes")
        else:
            self.assertFalse(SaldoLote.objects.filter(producto=producto).exists())

    def test_edicion_de_configuracion_y_venta_no_aceptan_version_obsoleta(self):
        producto = self.producto()
        self.entrada(producto, "1")
        version = self.version()
        def editar(contexto):
            return actualizar_configuracion(contexto, {"version_esperada": version, "dias_alerta_vencimiento": 31})
        resultado = self.paralelo([self.confirmar([producto]), editar])
        self.assertIn(resultado, ([200, 200], [200, 409]))
        self.conciliar(producto, 0 if Venta.objects.exists() else 1)
