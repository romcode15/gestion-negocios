from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from django.core.management.base import CommandError
from django.db import connection, connections
from django.test import TestCase, TransactionTestCase, override_settings
from django.test.utils import CaptureQueriesContext

from catalogo.models import Marca
from desarrollo.ampliaciones import aplicar_paso
from desarrollo.models import CargaDesarrollo
from desarrollo.services import CLAVE, cargar_desarrollo


SETTINGS = {"DEBUG": True, "PASSWORD_HASHERS": ["django.contrib.auth.hashers.MD5PasswordHasher"]}
PASO = "gestion-negocios-demo-f4-catalogos-v1"


def guardar_marca(datos):
    marca = Marca.objects.create(negocio_id=datos["negocios"]["tienda"]["id"], nombre="Marca del paso")
    return {"fecha_base": "2026-12-04", "referencias": {"catalogo.Marca": [marca.pk]}}


@override_settings(**SETTINGS)
class PasosDesarrolloTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.base, _ = cargar_desarrollo("Pruebas-Seed-121!")

    def test_paso_y_repeticion_preservan_cambios_y_no_escriben(self):
        resultado, creado = aplicar_paso(PASO, dependencias=[CLAVE], ejecutar=lambda: guardar_marca(self.base))
        self.assertTrue(creado)
        marca = Marca.objects.get(pk=resultado["referencias"]["catalogo.Marca"][0])
        marca.nombre = "Edición local"
        marca.save()
        with CaptureQueriesContext(connection) as consultas:
            repetido, creado = aplicar_paso(PASO, dependencias=[CLAVE], ejecutar=lambda: self.fail("No ejecutar un paso aplicado"))
        self.assertFalse(creado)
        self.assertEqual(repetido, resultado)
        self.assertTrue(Marca.objects.filter(nombre="Edición local").exists())
        self.assertEqual(CargaDesarrollo.objects.get(clave=CLAVE).datos, self.base)
        self.assertFalse(any(q["sql"].lstrip().upper().startswith(("INSERT", "UPDATE", "DELETE")) for q in consultas))

    def test_fallo_intermedio_revierte_solo_el_paso(self):
        def fallar():
            guardar_marca(self.base)
            raise RuntimeError("Fallo del paso")
        with self.assertRaises(RuntimeError):
            aplicar_paso(PASO, dependencias=[CLAVE], ejecutar=fallar)
        self.assertFalse(Marca.objects.exists())
        self.assertEqual(CargaDesarrollo.objects.count(), 1)

    def test_dependencia_ausente_drift_y_metadatos_no_permitidos(self):
        with self.assertRaises(CommandError):
            aplicar_paso(PASO, dependencias=[CLAVE, "paso-ausente"], ejecutar=lambda: self.fail())
        with self.assertRaises(CommandError):
            aplicar_paso(PASO, dependencias=[CLAVE], ejecutar=lambda: {"fecha_base":"2026-12-04", "referencias":{}, "password":"no guardar"})
        resultado, _ = aplicar_paso(PASO, dependencias=[CLAVE], ejecutar=lambda: guardar_marca(self.base))
        Marca.objects.filter(pk=resultado["referencias"]["catalogo.Marca"][0]).delete()
        with self.assertRaises(CommandError):
            aplicar_paso(PASO, dependencias=[CLAVE], ejecutar=lambda: self.fail())


@override_settings(**SETTINGS)
class PasosConcurrentesTests(TransactionTestCase):
    def test_dos_cargas_del_mismo_paso_ejecutan_callback_una_vez(self):
        base, _ = cargar_desarrollo("Pruebas-Seed-121!")
        barrera = Barrier(2, timeout=10)

        def ejecutar():
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '30s'")
                    cursor.execute("SELECT pg_backend_pid()")
                    pid = cursor.fetchone()[0]
                barrera.wait()
                return pid, aplicar_paso(PASO, dependencias=[CLAVE], ejecutar=lambda: guardar_marca(base))
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            futuros = [pool.submit(ejecutar) for _ in range(2)]
            resultados = [f.result(timeout=40) for f in futuros]
        self.assertEqual(len({pid for pid, _ in resultados}), 2)
        self.assertEqual(sum(creado for _, (_, creado) in resultados), 1)
        self.assertEqual(resultados[0][1][0], resultados[1][1][0])
        self.assertEqual(Marca.objects.count(), 1)
        self.assertEqual(CargaDesarrollo.objects.count(), 2)
