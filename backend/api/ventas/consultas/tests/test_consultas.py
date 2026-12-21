from datetime import datetime, timezone as dt_timezone
from decimal import Decimal
from unittest.mock import patch
from urllib.parse import quote

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accesos.models import Membresia
from api.common.access import resolver_contexto_negocio
from api.ventas.consultas.selectors import venta_con_detalle, ventas_del_negocio
from api.ventas.serializers import VentaDetalleSerializer, VentaResumenSerializer
from catalogo.models import Categoria
from tests.support.api import crear_rol
from tests.support.factories import crear_dos_negocios
from tests.support.fase3 import anular_venta_prueba, crear_producto_venta_prueba, crear_venta_confirmada_prueba
from ventas.models import AnulacionVenta, Venta

CAMPOS_RESUMEN = {"id", "negocio_id", "estado", "total", "vendedor", "creado_en"}
CAMPOS_DETALLE = CAMPOS_RESUMEN | {"clave_operacion", "observaciones", "detalles", "anulacion", "requiere_asignacion_historica"}
CAMPOS_LINEA = {"id", "producto_id", "sku", "nombre", "unidad", "cantidad", "precio_unitario", "subtotal",
                "cantidad_base", "factor_conversion", "presentacion_id", "presentacion_nombre", "origen_stock", "lotes"}


def utc(*partes):
    return datetime(*partes, tzinfo=dt_timezone.utc)


def lista_url(negocio_id, query=""):
    return f"/api/v1/negocios/{negocio_id}/ventas/{query}"


def detalle_url(negocio_id, venta_id):
    return f"/api/v1/negocios/{negocio_id}/ventas/{venta_id}/"


def vender_en(momento, *args, **kwargs):
    # Fija la fecha del servidor solo durante la creación (auto_now_add).
    with patch("django.utils.timezone.now", return_value=momento):
        return crear_venta_confirmada_prueba(*args, **kwargs)


class BaseConsultas(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.tienda, cls.ferreteria = crear_dos_negocios()
        cls.negocio = cls.tienda.negocio
        admin = cls.tienda.administrador
        cls.categoria = Categoria.objects.create(negocio=cls.negocio, nombre="Abarrotes")
        cls.leche = crear_producto_venta_prueba(cls.negocio, usuario=admin, saldo=Decimal("20.000"), categoria=cls.categoria,
                                                sku="LECHE-1", nombre="Leche entera", unidad="litro",
                                                precio_venta=Decimal("1.10"))
        cls.pan = crear_producto_venta_prueba(cls.negocio, usuario=admin, saldo=Decimal("20.000"), categoria=cls.categoria,
                                              sku="PAN-1", nombre="Pan integral", precio_venta=Decimal("0.25"))
        cls.v1 = vender_en(utc(2026, 1, 10, 10), cls.negocio, admin, observaciones="Cliente frecuente",
                           detalles=[(cls.leche, Decimal("1.500")), (cls.pan, Decimal("4.000"))])
        cls.v2 = vender_en(utc(2026, 1, 10, 15), cls.negocio, admin, detalles=[(cls.pan, Decimal("2.000"))])
        cls.v3 = vender_en(utc(2026, 1, 11, 9), cls.negocio, admin, detalles=[(cls.leche, Decimal("2.000"))])
        anular_venta_prueba(cls.v2, admin, motivo="Error de registro")
        cls.anulacion = AnulacionVenta.objects.get(venta=cls.v2)
        ajena = Categoria.objects.create(negocio=cls.ferreteria.negocio, nombre="Abarrotes")
        leche_ajena = crear_producto_venta_prueba(cls.ferreteria.negocio, usuario=cls.ferreteria.administrador,
                                                  saldo=Decimal("5.000"), categoria=ajena, sku="LECHE-1",
                                                  nombre="Leche entera", unidad="litro")
        cls.ajena = vender_en(utc(2026, 1, 10, 12), cls.ferreteria.negocio, cls.ferreteria.administrador,
                              detalles=[(leche_ajena, Decimal("1.000"))])

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.login(self.miembro("listador", ["listar_ventas"]))

    def login(self, usuario):
        self.client.force_login(usuario)
        self.client.get("/api/v1/auth/csrf/")
        self.csrf = self.client.cookies["csrftoken"].value

    def miembro(self, username, codigos, ctx=None):
        ctx = ctx or self.tienda
        usuario = get_user_model().objects.create_user(username=f"{username}_{ctx.negocio.pk}")
        rol = crear_rol(ctx.negocio, f"Rol {username}", codigos)
        Membresia.objects.create(usuario=usuario, negocio=ctx.negocio, rol=rol)
        return usuario

    def assert_error(self, response, status, code, campos=None):
        self.assertEqual(response.status_code, status, response.content)
        self.assertEqual(set(response.data), {"code", "detail", "errors"})
        self.assertEqual(response.data["code"], code)
        if campos is not None:
            self.assertEqual(set(response.data["errors"]), set(campos), response.data)

    def ids(self, query=""):
        respuesta = self.client.get(lista_url(self.negocio.pk, query))
        self.assertEqual(respuesta.status_code, 200, respuesta.content)
        resultados = list(respuesta.data["results"])
        while respuesta.data["next"]:
            respuesta = self.client.get(respuesta.data["next"])
            self.assertEqual(respuesta.status_code, 200)
            resultados += respuesta.data["results"]
        self.assertEqual(len(resultados), len({r["id"] for r in resultados}), "Ventas repetidas en el listado")
        return [r["id"] for r in resultados]


class ListadoTests(BaseConsultas):
    def test_listado_paginado_ordenado_con_ambos_estados(self):
        primera = self.client.get(lista_url(self.negocio.pk))
        self.assertEqual(primera.status_code, 200)
        self.assertEqual(set(primera.data), {"count", "next", "previous", "results"})
        self.assertEqual((primera.data["count"], len(primera.data["results"])), (3, 2))
        self.assertEqual(self.ids(), [self.v3.pk, self.v2.pk, self.v1.pk])
        venta = primera.data["results"][1]
        self.assertEqual(set(venta), CAMPOS_RESUMEN)
        self.assertEqual((venta["estado"], venta["total"], venta["negocio_id"]), ("anulada", "0.50", self.negocio.pk))
        self.assertEqual(set(venta["vendedor"]), {"id", "username", "is_active"})
        self.assertNotIn(self.ajena.pk, self.ids())

    def test_mismo_instante_desempata_por_id_descendente(self):
        empate = vender_en(utc(2026, 1, 11, 9), self.negocio, self.tienda.administrador,
                           detalles=[(self.pan, Decimal("1.000"))])
        self.assertEqual(self.ids()[:2], [empate.pk, self.v3.pk])

    def test_busqueda_en_observaciones_y_snapshots_sin_duplicados(self):
        casos = {
            "frecuente": [self.v1.pk], "  FRECUENTE ": [self.v1.pk], "leche-1": [self.v3.pk, self.v1.pk],
            "integral": [self.v2.pk, self.v1.pk],
            # "e" coincide con las dos líneas de v1 y con sus observaciones: aparece una sola vez.
            "e": [self.v3.pk, self.v2.pk, self.v1.pk], "zzz": [],
        }
        for search, esperados in casos.items():
            with self.subTest(search=search):
                self.assertEqual(self.ids(f"?search={quote(search)}"), esperados)
        self.assertEqual(self.client.get(lista_url(self.negocio.pk, "?search=e")).data["count"], 3)

    def test_filtro_estado(self):
        self.assertEqual(self.ids("?estado=anulada"), [self.v2.pk])
        self.assertEqual(self.ids("?estado=confirmada"), [self.v3.pk, self.v1.pk])
        self.assertEqual(self.ids("?estado=confirmada&search=integral"), [self.v1.pk])

    def test_rango_de_fechas_inclusivo_exclusivo_y_zona_horaria(self):
        casos = {
            "?desde=2026-01-10T15:00:00Z": [self.v3.pk, self.v2.pk],
            "?hasta=2026-01-10T15:00:00Z": [self.v1.pk],
            "?desde=2026-01-10T10:00:00Z&hasta=2026-01-10T15:00:00Z": [self.v1.pk],
            # 10:00 en Ecuador (UTC-5) es 15:00 UTC.
            f"?desde={quote('2026-01-10T10:00:00-05:00')}": [self.v3.pk, self.v2.pk],
            f"?hasta={quote('2026-01-11T04:00:00-05:00')}": [self.v2.pk, self.v1.pk],
            "?desde=2026-01-10T15:00:00.000001Z": [self.v3.pk],
            "?desde=2026-01-12T00:00:00Z": [],
            "?desde=2026-01-10T00:00:00Z&estado=anulada": [self.v2.pk],
        }
        for query, esperados in casos.items():
            with self.subTest(query=query):
                self.assertEqual(self.ids(query), esperados)

    def test_filtros_invalidos(self):
        casos = {
            "?desde=2026-01-10": "desde", "?desde=2026-01-10T10:00:00": "desde", "?hasta=ayer": "hasta",
            "?desde=2026-01-10T10:00:00Z&hasta=2026-01-10T10:00:00Z": "hasta",
            "?desde=2026-01-11T00:00:00Z&hasta=2026-01-10T00:00:00Z": "hasta",
            "?estado=pendiente": "estado", "?estado=": "estado", "?vendedor=1": "vendedor",
            "?orden=total": "orden", "?producto_id=1": "producto_id",
            "?estado=anulada&estado=confirmada": "estado", "?search=a&search=b": "search",
            f"?search={'x' * 151}": "search",
        }
        for query, campo in casos.items():
            with self.subTest(query=query):
                self.assert_error(self.client.get(lista_url(self.negocio.pk, query)), 400, "validation_error", [campo])

    def test_paginas_vacias_y_fuera_de_rango(self):
        self.assertEqual(self.client.get(lista_url(self.negocio.pk, "?search=zzz")).data,
                         {"count": 0, "next": None, "previous": None, "results": []})
        for page in ("999", "0", "-1", "abc"):
            with self.subTest(page=page):
                self.assert_error(self.client.get(lista_url(self.negocio.pk, f"?page={page}")), 404, "not_found")

    def test_listado_sin_n_mas_uno(self):
        for i in range(5):
            crear_venta_confirmada_prueba(self.negocio, self.tienda.administrador, detalles=[(self.pan, Decimal("1.000"))])
        contexto = resolver_contexto_negocio(self.tienda.administrador, self.negocio.pk)
        with self.assertNumQueries(1):
            datos = VentaResumenSerializer(ventas_del_negocio(contexto), many=True).data
        self.assertEqual(len(datos), 8)


class DetalleTests(BaseConsultas):
    def test_detalle_con_snapshots_vendedor_y_lineas_ordenadas(self):
        response = self.client.get(detalle_url(self.negocio.pk, self.v1.pk))
        self.assertEqual(response.status_code, 200, response.content)
        datos = response.data
        self.assertEqual(set(datos), CAMPOS_DETALLE)
        self.assertEqual((datos["estado"], datos["total"], datos["observaciones"], datos["anulacion"]),
                         ("confirmada", "2.65", "Cliente frecuente", None))
        self.assertEqual(str(datos["clave_operacion"]), str(self.v1.clave_operacion))
        self.assertEqual(datos["vendedor"]["id"], self.tienda.administrador.pk)
        lineas = datos["detalles"]
        self.assertEqual([l["id"] for l in lineas], sorted(l["id"] for l in lineas))
        self.assertTrue(all(set(l) == CAMPOS_LINEA for l in lineas))
        self.assertEqual(
            [(l["sku"], l["nombre"], l["unidad"], l["cantidad"], l["precio_unitario"], l["subtotal"]) for l in lineas],
            [("LECHE-1", "Leche entera", "litro", "1.500", "1.10", "1.65"),
             ("PAN-1", "Pan integral", "unidad", "4.000", "0.25", "1.00")],
        )

    def test_detalle_de_venta_anulada_con_auditoria(self):
        datos = self.client.get(detalle_url(self.negocio.pk, self.v2.pk)).data
        self.assertEqual(datos["estado"], "anulada")
        self.assertEqual(datos["total"], "0.50")
        anulacion = datos["anulacion"]
        self.assertEqual(set(anulacion), {"id", "usuario", "motivo", "clave_operacion", "creado_en"})
        self.assertEqual((anulacion["id"], anulacion["motivo"], anulacion["usuario"]["id"]),
                         (self.anulacion.pk, "Error de registro", self.tienda.administrador.pk))
        self.assertEqual(len(datos["detalles"]), 1)

    def test_cambios_de_catalogo_no_alteran_ventas_confirmadas(self):
        antes = self.client.get(detalle_url(self.negocio.pk, self.v1.pk)).data
        self.leche.nombre, self.leche.sku, self.leche.precio_venta = "Bebida láctea", "LACTEA-9", Decimal("9.99")
        self.leche.save()
        self.pan.activo = False
        self.pan.save()
        despues = self.client.get(detalle_url(self.negocio.pk, self.v1.pk)).data
        self.assertEqual(despues, antes)
        self.assertEqual(self.ids("?search=leche-1"), [self.v3.pk, self.v1.pk])
        self.assertEqual(self.ids("?search=lactea"), [])
        self.assertIn(self.v1.pk, self.ids())

    def test_venta_ajena_o_inexistente_404_y_parametros_400(self):
        for venta_id in (self.ajena.pk, 999999):
            with self.subTest(venta_id=venta_id):
                self.assert_error(self.client.get(detalle_url(self.negocio.pk, venta_id)), 404, "not_found")
        self.assert_error(self.client.get(detalle_url(self.negocio.pk, self.v1.pk) + "?page=1"),
                          400, "validation_error", ["page"])

    def test_detalle_sin_n_mas_uno(self):
        contexto = resolver_contexto_negocio(self.tienda.administrador, self.negocio.pk)
        for venta in (self.v1, self.v2):
            # Cabecera, detalles, vínculos, movimientos y asignaciones: coste fijo.
            with self.subTest(venta=venta.pk), self.assertNumQueries(5):
                VentaDetalleSerializer(venta_con_detalle(contexto).get(pk=venta.pk)).data

    def test_metodos_de_escritura_no_existen(self):
        h = {"HTTP_X_CSRFTOKEN": self.csrf}
        for metodo in ("post", "put", "patch", "delete"):
            with self.subTest(metodo=metodo):
                response = getattr(self.client, metodo)(detalle_url(self.negocio.pk, self.v1.pk), {}, format="json", **h)
                self.assert_error(response, 405, "method_not_allowed")
        self.assertEqual(Venta.objects.get(pk=self.v1.pk).estado, "confirmada")


class PermisosTests(BaseConsultas):
    def test_registrador_o_anulador_abren_detalle_pero_no_listan(self):
        for codigo in ("registrar_venta", "anular_venta"):
            with self.subTest(codigo=codigo):
                self.login(self.miembro(f"solo_{codigo}", [codigo]))
                self.assertEqual(self.client.get(detalle_url(self.negocio.pk, self.v1.pk)).status_code, 200)
                self.assert_error(self.client.get(lista_url(self.negocio.pk)), 403, "permission_denied")

    def test_listar_basta_para_listado_y_detalle(self):
        self.assertEqual(self.client.get(lista_url(self.negocio.pk)).status_code, 200)
        self.assertEqual(self.client.get(detalle_url(self.negocio.pk, self.v2.pk)).status_code, 200)

    def test_permisos_de_inventario_o_catalogo_no_bastan(self):
        self.login(self.miembro("inventario", ["listar_movimientos", "registrar_salida", "listar_productos",
                                               "consultar_existencias"]))
        for url in (lista_url(self.negocio.pk), detalle_url(self.negocio.pk, self.v1.pk)):
            with self.subTest(url=url):
                self.assert_error(self.client.get(url), 403, "permission_denied")

    def test_sin_sesion_inactivos_y_otro_negocio(self):
        rutas = (lista_url(self.negocio.pk), detalle_url(self.negocio.pk, self.v1.pk))
        anonimo = APIClient()
        for url in rutas:
            self.assert_error(anonimo.get(url), 403, "not_authenticated")
        usuario = self.miembro("temporal", ["listar_ventas"])
        self.login(usuario)
        membresia = Membresia.objects.get(usuario=usuario)
        for objeto in (self.tienda.negocio, membresia):
            objeto.activo = False
            objeto.save()
            for url in rutas:
                with self.subTest(objeto=type(objeto).__name__, url=url):
                    self.assert_error(self.client.get(url), 403, "permission_denied")
            objeto.activo = True
            objeto.save()
        for url in (lista_url(self.ferreteria.negocio.pk), detalle_url(self.ferreteria.negocio.pk, self.ajena.pk)):
            with self.subTest(otro_negocio=url):
                self.assert_error(self.client.get(url), 403, "permission_denied")

    def test_cuenta_compartida_ve_solo_lo_de_cada_negocio(self):
        usuario = self.miembro("compartida", ["listar_ventas"])
        rol = crear_rol(self.ferreteria.negocio, "Anulador", ["anular_venta"])
        Membresia.objects.create(usuario=usuario, negocio=self.ferreteria.negocio, rol=rol)
        self.login(usuario)
        self.assertEqual(self.ids(), [self.v3.pk, self.v2.pk, self.v1.pk])
        self.assert_error(self.client.get(lista_url(self.ferreteria.negocio.pk)), 403, "permission_denied")
        self.assertEqual(self.client.get(detalle_url(self.ferreteria.negocio.pk, self.ajena.pk)).status_code, 200)
        self.assert_error(self.client.get(detalle_url(self.ferreteria.negocio.pk, self.v1.pk)), 404, "not_found")


@override_settings(DEBUG=True)
class DocumentacionConsultasTests(TestCase):
    def test_esquema_de_listado_y_detalle(self):
        schema = APIClient().get("/api/schema/?format=json").data
        paths = schema["paths"]
        coleccion = paths["/api/v1/negocios/{negocio_id}/ventas/"]
        self.assertEqual(set(coleccion), {"get", "post"})
        self.assertEqual({p["name"] for p in coleccion["get"]["parameters"]},
                         {"negocio_id", "page", "page_size", "search", "estado", "desde", "hasta"})
        self.assertEqual(set(coleccion["get"]["responses"]), {"200", "400", "403", "404"})
        lista = coleccion["get"]["responses"]["200"]["content"]["application/json"]["schema"]["$ref"].split("/")[-1]
        pagina = schema["components"]["schemas"][lista]
        self.assertEqual(set(pagina["properties"]), {"count", "next", "previous", "results"})
        self.assertTrue(pagina["properties"]["results"]["items"]["$ref"].endswith("/VentaResumen"))
        detalle = paths["/api/v1/negocios/{negocio_id}/ventas/{venta_id}/"]
        self.assertEqual(set(detalle), {"get"})
        self.assertTrue(detalle["get"]["responses"]["200"]["content"]["application/json"]["schema"]["$ref"]
                        .endswith("/VentaDetalle"))
