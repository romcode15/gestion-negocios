from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from accesos.models import Membresia
from api.common.access import resolver_contexto_negocio
from catalogo.configuracion import preparar_configuracion
from inventario.models import Existencia, SaldoLote
from inventario.tests.test_lotes import crear
from inventario.vencimientos import fecha_operacion
from tests.support.api import crear_rol
from tests.support.factories import crear_dos_negocios
from tests.support.fase2 import crear_movimiento_prueba, crear_producto_prueba

D = Decimal
# 05:00 UTC = 00:00 en Guayaquil: primer instante del 5 de diciembre de 2026.
RELOJ = datetime(2026, 12, 5, 5, 0, 0, tzinfo=timezone.utc)
HOY = fecha_operacion(RELOJ)


class BaseVencimientos(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.a, cls.b = crear_dos_negocios()
        for negocio in (cls.a.negocio, cls.b.negocio):
            configuracion = preparar_configuracion(negocio)
            configuracion.lotes = configuracion.vencimientos = True
            configuracion.dias_alerta_vencimiento = 30
            configuracion.save()
        cls.p = crear_producto_prueba(cls.a.negocio, control_lotes=True, nombre="Leche", sku="LECHE")
        cls.q = crear_producto_prueba(cls.a.negocio, control_lotes=True, nombre="Queso", sku="QUESO")
        cls.ajeno = crear_producto_prueba(cls.b.negocio, control_lotes=True)
        cls.lotes = {
            "vencido": crear(cls.p, "VENCIDO", HOY - timedelta(days=1)),
            "hoy": crear(cls.p, "HOY", HOY),
            "limite": crear(cls.p, "LIMITE", HOY + timedelta(days=30)),
            "vigente": crear(cls.p, "VIGENTE", HOY + timedelta(days=31)),
            "sin_fecha": crear(cls.p, "SINFECHA"),
            "otro": crear(cls.q, "OTRO", HOY + timedelta(days=5)),
            "vacio": crear(cls.q, "VACIO", HOY - timedelta(days=10)),
            "ajeno": crear(cls.ajeno, "AJENO", HOY - timedelta(days=1)),
        }
        # Preparación de lectura; la escritura conciliada se prueba en las primitivas.
        for nombre, lote in cls.lotes.items():
            if nombre != "vacio":
                SaldoLote.objects.filter(lote=lote).update(cantidad=D("4"))

    def cliente(self, *permisos):
        usuario = get_user_model().objects.create_user(username=f"op-{uuid4().hex[:10]}")
        Membresia.objects.create(negocio=self.a.negocio, usuario=usuario, rol=crear_rol(self.a.negocio, usuario.username, permisos))
        cliente = APIClient()
        cliente.force_authenticate(usuario)
        return cliente

    def url(self):
        return f"/api/v1/negocios/{self.a.negocio.pk}/vencimientos/"

    def codigos(self, cliente=None, reloj=RELOJ, **parametros):
        cliente = cliente or self.cliente("consultar_existencias")
        with patch("inventario.vencimientos.timezone.now", return_value=reloj):
            filas, pagina = [], 1
            while True:
                respuesta = cliente.get(self.url(), dict(parametros, page=pagina))
                self.assertEqual(respuesta.status_code, 200, respuesta.content)
                filas += [f["codigo"] for f in respuesta.data["results"]]
                if respuesta.data["next"] is None:
                    return filas
                pagina += 1


class VencimientosApiTests(BaseVencimientos):
    def test_alertas_por_defecto_son_proximos_y_vencidos_con_saldo_ordenados_por_urgencia(self):
        self.assertEqual(self.codigos(), ["VENCIDO", "HOY", "OTRO", "LIMITE"])

    def test_fronteras_con_reloj_controlado_y_corte_en_guayaquil(self):
        # Un segundo antes de medianoche local sigue siendo el día anterior: el lote "VENCIDO" aún vence hoy
        # (próximo, vendible) y "LIMITE" queda un día fuera del umbral.
        antes = RELOJ - timedelta(seconds=1)
        self.assertEqual(self.codigos(reloj=antes), ["VENCIDO", "HOY", "OTRO"])
        self.assertEqual(self.codigos(reloj=antes, estado="vencido"), [])
        # El día de vencimiento sigue siendo vendible hasta el final del día local.
        despues = RELOJ + timedelta(hours=23, minutes=59, seconds=59)
        self.assertEqual(self.codigos(reloj=despues, estado="vencido"), ["VENCIDO"])
        self.assertEqual(self.codigos(reloj=despues + timedelta(seconds=1), estado="vencido"), ["VENCIDO", "HOY"])
        self.assertEqual(self.codigos(estado="proximo"), ["HOY", "OTRO", "LIMITE"])
        self.assertEqual(self.codigos(estado="vigente"), ["VIGENTE"])
        self.assertEqual(self.codigos(estado="sin_fecha"), ["SINFECHA"])

    def test_umbral_configurable_por_negocio(self):
        configuracion = preparar_configuracion(self.a.negocio)
        configuracion.dias_alerta_vencimiento = 4
        configuracion.save()
        self.assertEqual(self.codigos(), ["VENCIDO", "HOY"])
        configuracion.dias_alerta_vencimiento = 0
        configuracion.save()
        self.assertEqual(self.codigos(estado="proximo"), ["HOY"])

    def test_filtros_producto_texto_y_stock(self):
        self.assertEqual(self.codigos(producto_id=self.q.pk), ["OTRO"])
        self.assertEqual(self.codigos(search="queso"), ["OTRO"])
        self.assertEqual(self.codigos(search="LECHE", estado="vigente"), ["VIGENTE"])
        self.assertEqual(self.codigos(con_stock="false", producto_id=self.q.pk), ["VACIO", "OTRO"])
        self.assertEqual(self.codigos(estado="vencido", con_stock="false"), ["VACIO", "VENCIDO"])

    def test_cantidad_fisica_y_vendible_se_diferencian(self):
        cliente = self.cliente("consultar_existencias")
        with patch("inventario.vencimientos.timezone.now", return_value=RELOJ):
            filas = {f["codigo"]: f for f in cliente.get(self.url()).data["results"]}
            filas.update({f["codigo"]: f for f in cliente.get(self.url(), {"page": 2}).data["results"]})
        self.assertEqual((filas["VENCIDO"]["cantidad"], filas["VENCIDO"]["vendible"], filas["VENCIDO"]["estado"]),
                         ("4.000", "0.000", "vencido"))
        self.assertEqual((filas["LIMITE"]["cantidad"], filas["LIMITE"]["vendible"], filas["LIMITE"]["estado"]),
                         ("4.000", "4.000", "proximo"))
        self.assertEqual(self.codigos(estado="sin_fecha"), ["SINFECHA"])

    def test_permisos_minimos_aislamiento_y_parametros(self):
        for permiso in ("registrar_entrada", "registrar_salida", "ajustar_inventario", "transicionar_lotes",
                        "listar_productos"):
            self.assertEqual(self.cliente(permiso).get(self.url()).status_code, 403, permiso)
        self.assertEqual(APIClient().get(self.url()).status_code, 403)
        cliente = self.cliente("consultar_existencias")
        self.assertNotIn("AJENO", self.codigos(cliente, con_stock="false", estado="vencido"))
        for parametros in ({"producto_id": self.ajeno.pk}, {"producto_id": "0"}, {"estado": "otro"}, {"con_stock": "1"},
                           {"page_size": 41}, {"x": 1}):
            self.assertEqual(cliente.get(self.url(), parametros).status_code, 400, parametros)
        self.assertEqual(cliente.get(self.url(), {"page": 99}).status_code, 404)
        self.assertEqual(cliente.post(self.url(), {}).status_code, 405)


class ExistenciasVendibleTests(BaseVencimientos):
    def test_existencias_distinguen_fisico_y_vendible(self):
        cliente = self.cliente("consultar_existencias")
        basico = crear_producto_prueba(self.a.negocio)
        crear_movimiento_prueba(basico, self.a.administrador, tipo="entrada", cantidad=D("7"))
        Existencia.objects.filter(producto=self.p).update(cantidad=D("20"))
        Existencia.objects.filter(producto=self.q).update(cantidad=D("4"))
        with patch("inventario.vencimientos.timezone.now", return_value=RELOJ):
            filas, pagina = {}, 1
            while True:
                respuesta = cliente.get(f"/api/v1/negocios/{self.a.negocio.pk}/existencias/", {"page": pagina})
                filas.update({f["producto"]["id"]: f for f in respuesta.data["results"]})
                if respuesta.data["next"] is None:
                    break
                pagina += 1
            detalle = cliente.get(f"/api/v1/negocios/{self.a.negocio.pk}/existencias/{self.p.pk}/").data
        self.assertEqual((filas[basico.pk]["control_lotes"], filas[basico.pk]["vendible"], filas[basico.pk]["no_vendible"]),
                         (False, "7.000", "0.000"))
        # Leche: 5 lotes de 4; vencido (4) y sin fecha permitido (no exige vencimiento) → vendible 16, no vendible 4.
        self.assertEqual((filas[self.p.pk]["control_lotes"], filas[self.p.pk]["cantidad"]), (True, "20.000"))
        self.assertEqual((detalle["vendible"], detalle["no_vendible"]), ("16.000", "4.000"))
        self.assertEqual((filas[self.q.pk]["vendible"], filas[self.q.pk]["no_vendible"]), ("4.000", "0.000"))
