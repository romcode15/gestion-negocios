from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event

from django.core.exceptions import ValidationError
from django.db import IntegrityError, connection, connections, transaction
from django.test import TransactionTestCase

from catalogo.configuracion import bloquear_configuracion, preparar_configuracion
from catalogo.models import ConfiguracionProductos, Marca
from negocios.models import Negocio


class ConcurrenciaBaseF4Tests(TransactionTestCase):
    def test_dos_preparadores_crean_la_misma_configuracion(self):
        negocio = Negocio.objects.create(nombre="Preparación concurrente", tipo="otro")
        barrera = Barrier(2, timeout=5)

        def preparar():
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '10s'")
                    cursor.execute("SELECT pg_backend_pid()")
                    pid = cursor.fetchone()[0]
                barrera.wait()
                return pid, preparar_configuracion(negocio).pk
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            futuros = [pool.submit(preparar) for _ in range(2)]
            resultados = [f.result(timeout=15) for f in futuros]
        self.assertNotEqual(resultados[0][0], resultados[1][0])
        self.assertEqual(resultados[0][1], resultados[1][1])
        self.assertEqual(ConfiguracionProductos.objects.count(), 1)

    def test_bloqueos_compartidos_exclusivos_y_separados_por_negocio(self):
        compartido, liberar_compartido = Event(), Event()
        intentando, exclusivo, liberar_exclusivo = Event(), Event(), Event()
        leyendo, lector = Event(), Event()

        def ejecutar(tipo):
            try:
                with transaction.atomic():
                    with connection.cursor() as cursor:
                        cursor.execute("SET LOCAL lock_timeout = '10s'")
                        cursor.execute("SELECT pg_backend_pid()")
                        pid = cursor.fetchone()[0]
                    if tipo == "compartido":
                        bloquear_configuracion(11)
                        compartido.set()
                        assert liberar_compartido.wait(10)
                    elif tipo == "exclusivo":
                        intentando.set()
                        bloquear_configuracion(11, exclusiva=True)
                        exclusivo.set()
                        assert liberar_exclusivo.wait(10)
                    else:
                        leyendo.set()
                        bloquear_configuracion(11)
                        lector.set()
                return pid
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=3) as pool:
            try:
                primero = pool.submit(ejecutar, "compartido")
                self.assertTrue(compartido.wait(5))
                with transaction.atomic():
                    bloquear_configuracion(11)  # Dos compartidos no se excluyen.
                    segundo = pool.submit(ejecutar, "exclusivo")
                    self.assertTrue(intentando.wait(5))
                    self.assertFalse(exclusivo.wait(0.2))
                    bloquear_configuracion(12, exclusiva=True)  # Otro tenant sigue operando.
                self.assertFalse(exclusivo.wait(0.2))  # Queda el primer compartido.
                liberar_compartido.set()
                self.assertTrue(exclusivo.wait(5))
                tercero = pool.submit(ejecutar, "lector")
                self.assertTrue(leyendo.wait(5))
                self.assertFalse(lector.wait(0.2))
                liberar_exclusivo.set()
                pids = [f.result(timeout=10) for f in (primero, segundo, tercero)]
                self.assertEqual(len(set(pids)), 3)
                self.assertTrue(lector.is_set())
            finally:
                liberar_compartido.set()
                liberar_exclusivo.set()

    def test_bloqueo_fuera_de_transaccion_no_se_libera_inadvertidamente(self):
        with self.assertRaises(RuntimeError):
            bloquear_configuracion(1)

    def test_indice_normalizado_resuelve_dos_altas_concurrentes(self):
        negocio = Negocio.objects.create(nombre="Concurrencia", tipo="otro")
        barrera = Barrier(2, timeout=5)

        def insertar(nombre):
            try:
                with transaction.atomic():
                    with connection.cursor() as cursor:
                        cursor.execute("SET LOCAL lock_timeout = '10s'")
                        cursor.execute("SELECT pg_backend_pid()")
                        pid = cursor.fetchone()[0]
                    barrera.wait()
                    # Saltar save solo para demostrar el índice físico ante la carrera.
                    Marca.objects.bulk_create([Marca(negocio_id=negocio.pk, nombre=nombre)])
                return pid, True
            except IntegrityError:
                return pid, False
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            futuros = [pool.submit(insertar, n) for n in ("ACERO", "acero")]
            resultados = [f.result(timeout=15) for f in futuros]
        self.assertEqual(len({pid for pid, _ in resultados}), 2)
        self.assertEqual(sum(exito for _, exito in resultados), 1)
        self.assertEqual(Marca.objects.count(), 1)
