from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal
from threading import Barrier
from uuid import uuid4

from django.db import connection, connections, transaction
from django.test import TestCase, TransactionTestCase
from rest_framework.exceptions import ValidationError

from api.common.access import resolver_contexto_negocio
from catalogo.configuracion import preparar_configuracion
from inventario.lotes import (
    aplicar_asignaciones_lote, bloquear_saldos_lote, disponibilidad_por_lotes, obtener_o_crear_lote,
    planificar_fefo,
)
from inventario.models import AsignacionMovimientoLote, Existencia, Lote, MovimientoInventario, SaldoLote
from inventario.operaciones import aplicar_delta_bloqueado, bloquear_existencias
from tests.support.factories import crear_dos_negocios
from tests.support.fase2 import crear_producto_prueba

HOY = date(2026, 12, 5)


def preparar_lotes(negocio, **datos):
    configuracion = preparar_configuracion(negocio)
    configuracion.lotes = configuracion.vencimientos = True
    configuracion.save()
    datos.setdefault("control_lotes", True)
    return crear_producto_prueba(negocio, **datos)


def operar(contexto, producto, repartos):
    """Flujo que usarán los servicios: movimiento total y su desglose en una transacción."""
    delta = sum(cantidad for _, cantidad in repartos)
    with transaction.atomic():
        existencia = bloquear_existencias(producto.negocio_id, [producto.pk])[producto.pk]
        movimiento = aplicar_delta_bloqueado(
            contexto, existencia, tipo="entrada" if delta > 0 else "salida", delta=delta,
            motivo="Prueba de lotes", clave_operacion=uuid4(), huella_solicitud="a" * 64,
        )
        return aplicar_asignaciones_lote(
            movimiento, [{"lote_id": lote.pk, "cantidad": cantidad} for lote, cantidad in repartos])


def crear(producto, codigo, fecha=None):
    with transaction.atomic():
        return obtener_o_crear_lote(producto.negocio_id, producto.pk, codigo=codigo, fecha_vencimiento=fecha)


class PrimitivasLotesTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.a, cls.b = crear_dos_negocios()
        cls.p = preparar_lotes(cls.a.negocio)
        cls.otro = preparar_lotes(cls.a.negocio)
        cls.ajeno = preparar_lotes(cls.b.negocio)
        cls.contexto = resolver_contexto_negocio(cls.a.administrador, cls.a.negocio.pk)

    def saldo(self, lote):
        return SaldoLote.objects.get(lote=lote)

    def test_identidad_estable_y_homonimos_independientes(self):
        lote = crear(self.p, " 000L-1 ", date(2027, 1, 1))
        self.assertEqual((lote.codigo, self.saldo(lote).cantidad, self.saldo(lote).version), ("000L-1", 0, 0))
        self.assertEqual(crear(self.p, "000L-1", date(2027, 1, 1)).pk, lote.pk)
        self.assertEqual(len({lote.pk, crear(self.otro, "000L-1").pk, crear(self.ajeno, "000L-1").pk}), 3)
        for fecha in (date(2027, 1, 2), None):
            with self.assertRaises(ValidationError) as error:
                crear(self.p, "000L-1", fecha)
            self.assertIn("fecha_vencimiento", error.exception.detail)
        lote.refresh_from_db()
        self.assertEqual(lote.fecha_vencimiento, date(2027, 1, 1))

    def test_rechaza_datos_invalidos_sin_dejar_registros(self):
        sin_control = crear_producto_prueba(self.a.negocio)
        con_fecha = preparar_lotes(self.a.negocio, control_vencimiento=True)
        casos = [
            (sin_control.pk, "L", None),
            (con_fecha.pk, "L", None),
            (self.ajeno.pk, "L", None),
            (self.p.pk, "   ", None),
            (self.p.pk, "x" * 101, None),
            (self.p.pk, "L", "2027-01-01"),
        ]
        for producto_id, codigo, fecha in casos:
            with self.subTest(producto=producto_id, codigo=codigo), self.assertRaises(ValidationError):
                with transaction.atomic():
                    obtener_o_crear_lote(self.a.negocio.pk, producto_id, codigo=codigo, fecha_vencimiento=fecha)
        self.assertFalse(Lote.objects.exists() or SaldoLote.objects.exists())

    def test_asignaciones_concilian_saldos_versiones_y_snapshots(self):
        uno, dos = crear(self.p, "UNO", date(2027, 1, 1)), crear(self.p, "DOS")
        operar(self.contexto, self.p, [(uno, Decimal("5")), (dos, Decimal("3"))])
        salida = operar(self.contexto, self.p, [(uno, Decimal("-2"))])[0]
        self.assertEqual((salida.saldo_anterior, salida.saldo_posterior, salida.codigo), (5, 3, "UNO"))
        self.assertEqual((self.saldo(uno).cantidad, self.saldo(uno).version), (3, 2))
        self.assertEqual((self.saldo(dos).cantidad, self.saldo(dos).version), (3, 1))
        self.assertEqual(Existencia.objects.get(producto=self.p).cantidad, 6)
        with transaction.atomic():
            self.assertEqual(list(bloquear_saldos_lote(self.a.negocio.pk, self.p.pk, [dos.pk, uno.pk])),
                             [uno.pk, dos.pk])

    def test_fallo_revierte_movimiento_total_y_lotes(self):
        propio, otro = crear(self.p, "L"), crear(self.otro, "L")
        ajeno = crear(self.ajeno, "L")
        operar(self.contexto, self.p, [(propio, Decimal("5"))])
        vacio = crear(self.p, "VACIO")
        casos = [
            [(otro, Decimal("1"))],
            [(ajeno, Decimal("1"))],
            [(propio, Decimal("0.500"))],
            [(propio, Decimal("1")), (propio, Decimal("1"))],
            [(vacio, Decimal("-1"))],
        ]
        for repartos in casos:
            with self.subTest(repartos=repartos), self.assertRaises(ValidationError):
                operar(self.contexto, self.p, repartos)
        self.assertEqual(self.saldo(propio).cantidad, 5)
        self.assertEqual(Existencia.objects.get(producto=self.p).cantidad, 5)
        self.assertEqual(MovimientoInventario.objects.count(), 1)
        self.assertEqual(AsignacionMovimientoLote.objects.count(), 1)

    def test_disponibilidad_y_fefo(self):
        p = preparar_lotes(self.a.negocio, control_vencimiento=True)
        vencido = crear(p, "VENCIDO", date(2026, 12, 4))
        tarde = crear(p, "TARDE", date(2027, 6, 1))
        hoy = crear(p, "HOY", HOY)
        empate = crear(p, "EMPATE", date(2027, 6, 1))
        operar(self.contexto, p, [(lote, Decimal("2")) for lote in (vencido, tarde, hoy, empate)])
        self.assertEqual(disponibilidad_por_lotes(p, hoy=HOY), {"fisica": 8, "vendible": 6, "no_vendible": 2})
        with transaction.atomic():
            self.assertEqual(planificar_fefo(p, Decimal("5"), hoy=HOY), [
                {"lote_id": hoy.pk, "cantidad": 2}, {"lote_id": tarde.pk, "cantidad": 2},
                {"lote_id": empate.pk, "cantidad": 1},
            ])
            with self.assertRaises(ValidationError) as error:
                planificar_fefo(p, Decimal("7"), hoy=HOY)
        self.assertIn("cantidad", error.exception.detail)

    def test_sin_fecha_al_final_y_producto_sin_lotes(self):
        sin_fecha = crear(self.p, "SIN")
        fechado = crear(self.p, "CON", date(2027, 1, 1))
        operar(self.contexto, self.p, [(sin_fecha, Decimal("2")), (fechado, Decimal("2"))])
        with transaction.atomic():
            self.assertEqual([a["lote_id"] for a in planificar_fefo(self.p, Decimal("3"), hoy=HOY)],
                             [fechado.pk, sin_fecha.pk])
        basico = crear_producto_prueba(self.a.negocio)
        self.assertEqual(disponibilidad_por_lotes(basico, hoy=HOY), {"fisica": 0, "vendible": 0, "no_vendible": 0})


class ConcurrenciaLotesTests(TransactionTestCase):

    def en_paralelo(self, operacion):
        barrera = Barrier(2, timeout=10)

        def ejecutar(_):
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '10s'")
                    cursor.execute("SELECT pg_backend_pid()")
                    pid = cursor.fetchone()[0]
                barrera.wait()
                try:
                    return pid, operacion()
                except ValidationError:
                    return pid, None
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            resultados = list(pool.map(ejecutar, range(2), timeout=30))
        self.assertEqual(len({pid for pid, _ in resultados}), 2)
        return [resultado for _, resultado in resultados]

    def test_altas_simultaneas_del_mismo_lote_y_salidas_sin_negativos(self):
        a, _ = crear_dos_negocios()
        producto = preparar_lotes(a.negocio)
        contexto = resolver_contexto_negocio(a.administrador, a.negocio.pk)

        ids = self.en_paralelo(lambda: crear(producto, "MISMO").pk)
        self.assertEqual(ids[0], ids[1])
        self.assertEqual((Lote.objects.count(), SaldoLote.objects.count()), (1, 1))

        lote = Lote.objects.get()
        operar(contexto, producto, [(lote, Decimal("5"))])
        resultados = self.en_paralelo(lambda: operar(contexto, producto, [(lote, Decimal("-4"))]))
        self.assertEqual(sum(r is not None for r in resultados), 1)
        self.assertEqual(SaldoLote.objects.get().cantidad, 1)
        self.assertEqual(Existencia.objects.get(producto=producto).cantidad, 1)
        self.assertEqual(AsignacionMovimientoLote.objects.count(), 2)
