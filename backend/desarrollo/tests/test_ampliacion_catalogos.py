from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch

from django.core.management.base import CommandError
from django.db import close_old_connections, connections
from django.test import TestCase, TransactionTestCase

from accesos.models import Membresia
from api.catalogo.configuracion.services import actualizar_configuracion
from api.common.access import resolver_contexto_negocio
from catalogo.models import ConfiguracionProductos, Fabricante, Marca
from desarrollo.ampliaciones import catalogos
from desarrollo.ampliaciones.catalogos import CLAVE_CATALOGOS, ESPECIFICACION, aplicar_catalogos
from desarrollo.models import CargaDesarrollo
from desarrollo.services import cargar_desarrollo

PASSWORD = "Pruebas-Seed-124!"


def _estado():
    return (
        list(ConfiguracionProductos.objects.order_by("id").values()),
        list(Marca.objects.order_by("id").values()),
        list(Fabricante.objects.order_by("id").values()),
        CargaDesarrollo.objects.count(),
    )


def _permisos_por_membresia():
    return {m.pk: set(m.rol.permisos_asignados.values_list("permiso__codigo", flat=True))
            for m in Membresia.objects.select_related("rol")}


class AmpliacionCatalogosTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.base, _ = cargar_desarrollo(PASSWORD)

    def negocio_id(self, tipo):
        return self.base["negocios"][tipo]["id"]

    def test_primera_carga_con_capacidades_y_catalogos_distintos_por_negocio(self):
        permisos = _permisos_por_membresia()
        datos, creado = aplicar_catalogos()
        self.assertTrue(creado)
        self.assertEqual(set(datos), {"fecha_base", "referencias"})
        for tipo, especificacion in ESPECIFICACION.items():
            with self.subTest(tipo=tipo):
                configuracion = ConfiguracionProductos.objects.get(negocio_id=self.negocio_id(tipo))
                self.assertEqual(configuracion.version, 1)
                for campo, valor in especificacion["configuracion"].items():
                    if campo == "unidades_habilitadas":
                        self.assertEqual(set(configuracion.unidades_habilitadas), set(valor))
                    else:
                        self.assertEqual(getattr(configuracion, campo), valor)
                marcas = Marca.objects.filter(negocio_id=self.negocio_id(tipo))
                fabricantes = Fabricante.objects.filter(negocio_id=self.negocio_id(tipo))
                self.assertEqual(set(marcas.values_list("nombre", "activo")),
                                 {(n, True) for n in especificacion["marcas"]}
                                 | {(n, False) for n in especificacion["marcas_inactivas"]})
                self.assertEqual(set(fabricantes.values_list("nombre", "activo")),
                                 {(n, True) for n in especificacion["fabricantes"]}
                                 | {(n, False) for n in especificacion["fabricantes_inactivos"]})
        # Capacidades realmente distintas y nombre homónimo entre tenants.
        capacidades = {tipo: ConfiguracionProductos.objects.filter(negocio_id=self.negocio_id(tipo))
                       .values("marcas", "fabricantes", "lotes").get() for tipo in ESPECIFICACION}
        self.assertEqual(len({tuple(c.values()) for c in capacidades.values()}), 3)
        self.assertEqual(Marca.objects.filter(nombre="Andina").count(), 2)
        referencias = datos["referencias"]
        self.assertEqual(sorted(referencias["catalogo.Marca"]), sorted(Marca.objects.values_list("id", flat=True)))
        self.assertEqual(len(referencias["catalogo.ConfiguracionProductos"]), 3)
        # Las cuentas mínimas v1 conservan exactamente sus permisos.
        self.assertEqual(_permisos_por_membresia(), permisos)
        carga = CargaDesarrollo.objects.get(clave=CLAVE_CATALOGOS)
        self.assertEqual((carga.version, carga.datos), (1, datos))

    def test_repetir_no_escribe_ni_restaura_ediciones(self):
        primera, _ = aplicar_catalogos()
        tienda = self.base["negocios"]["tienda"]["id"]
        admin = resolver_contexto_negocio(
            Membresia.objects.get(negocio_id=tienda, rol__predefinido=True).usuario, tienda)
        marca = Marca.objects.get(negocio_id=tienda, nombre="Andina")
        marca.nombre = "Andina Editada"
        marca.save()
        actualizar_configuracion(admin, {"version_esperada": 1, "marcas": False})
        antes = _estado()
        datos, creado = aplicar_catalogos()
        self.assertFalse(creado)
        self.assertEqual(datos, primera)
        self.assertEqual(_estado(), antes)
        self.assertEqual(Marca.objects.get(pk=marca.pk).nombre, "Andina Editada")
        self.assertFalse(ConfiguracionProductos.objects.get(negocio_id=tienda).marcas)

    def test_configuracion_modificada_localmente_detiene_sin_cambios(self):
        farmacia = self.base["negocios"]["farmacia"]["id"]
        admin = resolver_contexto_negocio(
            Membresia.objects.get(negocio_id=farmacia, rol__predefinido=True).usuario, farmacia)
        actualizar_configuracion(admin, {"version_esperada": 0, "documentos": True})
        antes = _estado()
        with self.assertRaisesMessage(CommandError, "farmacia"):
            aplicar_catalogos()
        self.assertEqual(_estado(), antes)
        self.assertFalse(CargaDesarrollo.objects.filter(clave=CLAVE_CATALOGOS).exists())

    def test_nombre_existente_y_fallo_intermedio_revierten_todo(self):
        Marca.objects.create(negocio_id=self.negocio_id("ferreteria"), nombre="FUERTE")
        antes = _estado()
        with self.assertRaisesMessage(CommandError, "ferreteria"):
            aplicar_catalogos()
        self.assertEqual(_estado(), antes)
        Marca.objects.filter(nombre="FUERTE").delete()
        antes = _estado()
        with patch.object(catalogos, "crear_fabricante", side_effect=RuntimeError("Fallo simulado")):
            with self.assertRaises(RuntimeError):
                aplicar_catalogos()
        self.assertEqual(_estado(), antes)

    def test_administrador_sin_acceso_detiene_con_explicacion(self):
        Membresia.objects.filter(negocio_id=self.negocio_id("tienda"), rol__predefinido=True).update(activo=False)
        with self.assertRaisesMessage(CommandError, "seed_admin_tienda"):
            aplicar_catalogos()
        self.assertFalse(CargaDesarrollo.objects.filter(clave=CLAVE_CATALOGOS).exists())


class SinBaseTests(TestCase):
    def test_requiere_la_carga_v1(self):
        with self.assertRaisesMessage(CommandError, "Falta la carga requerida"):
            aplicar_catalogos()
        self.assertFalse(Marca.objects.exists())


class AmpliacionConcurrenteTests(TransactionTestCase):
    def test_dos_ejecuciones_simultaneas_crean_un_solo_paso(self):
        cargar_desarrollo(PASSWORD)
        barrera = Barrier(2, timeout=15)

        def ejecutar():
            close_old_connections()
            try:
                barrera.wait()
                return aplicar_catalogos()[1]
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            resultados = sorted(f.result(timeout=60) for f in [pool.submit(ejecutar), pool.submit(ejecutar)])
        self.assertEqual(resultados, [False, True])
        self.assertEqual(CargaDesarrollo.objects.filter(clave=CLAVE_CATALOGOS).count(), 1)
        esperadas = sum(len(e["marcas"]) + len(e["marcas_inactivas"]) for e in ESPECIFICACION.values())
        self.assertEqual(Marca.objects.count(), esperadas)
