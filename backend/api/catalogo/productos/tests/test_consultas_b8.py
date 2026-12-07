"""Consultas y opciones completas de catálogo (#127): paginación, filtros compuestos, opciones mínimas y N+1."""
from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from accesos.models import Membresia
from api.catalogo.marcas.tests.base_nombrados import habilitar
from api.catalogo.presentaciones.serializers import PresentacionSerializer
from api.catalogo.presentaciones.views import con_codigos
from api.catalogo.productos.selectors import opciones_de_producto, producto_para_operar, productos_del_negocio
from api.catalogo.productos.serializers import ProductoOpcionSerializer, ProductoSerializer
from api.common.access import resolver_contexto_negocio
from api.inventario.services import registrar_movimiento
from api.ventas.opciones.selectors import opciones_para_vender
from api.ventas.serializers import VentaProductoOpcionSerializer
from catalogo.models import (
    AtributoCategoria, Categoria, CodigoBarras, ConfiguracionProductos, Marca, Presentacion, Producto, ValorAtributo,
)
from desarrollo.ampliaciones.catalogos import aplicar_catalogos
from desarrollo.ampliaciones.productos import aplicar_productos
from desarrollo.services import cargar_desarrollo
from inventario.models import Existencia, Lote
from inventario.vencimientos import fecha_operacion
from tests.support.api import crear_rol
from tests.support.factories import crear_dos_negocios
from tests.support.fase2 import crear_producto_prueba

PASSWORD = "Pruebas-Consultas-127!"
OPERACION = {"id", "negocio_id", "sku", "nombre", "unidad", "control_lotes", "control_vencimiento", "codigo_barras",
             "configuracion_version", "unidades_operacion", "presentaciones", "existencia"}


class RecorridoSeederTests(TestCase):
    """Recorre por API los 200 productos v1 (y los F4) de los tres negocios, página a página."""

    @classmethod
    def setUpTestData(cls):
        cls.base, _ = cargar_desarrollo(PASSWORD)
        aplicar_catalogos()
        aplicar_productos()

    def cliente(self, tipo):
        cliente = APIClient()
        cliente.force_login(get_user_model().objects.get(pk=self.base["usuarios"][f"seed_admin_{tipo}"]))
        return cliente

    def recorrer(self, cliente, url, parametros=None):
        ids, pagina = [], 1
        while True:
            respuesta = cliente.get(url, {**(parametros or {}), "page": pagina})
            self.assertEqual(respuesta.status_code, 200, respuesta.data)
            ids += [fila["id"] for fila in respuesta.data["results"]]
            if respuesta.data["next"] is None:
                return ids, respuesta.data["count"]
            pagina += 1

    def test_paginas_completas_sin_duplicados_ni_mezcla_de_negocios(self):
        total_v1 = 0
        for tipo, datos in self.base["negocios"].items():
            negocio_id = datos["id"]
            base_url = f"/api/v1/negocios/{negocio_id}/productos/"
            ids, count = self.recorrer(self.cliente(tipo), base_url)
            esperados = list(Producto.objects.filter(negocio_id=negocio_id).order_by("id").values_list("id", flat=True))
            with self.subTest(tipo=tipo):
                self.assertEqual(ids, esperados)  # orden estable por id, sin huecos ni repetidos
                self.assertEqual(count, len(esperados))
            total_v1 += Producto.objects.filter(negocio_id=negocio_id, sku__startswith="DEMO-").count()
        self.assertEqual(total_v1, 200)

    def test_filtros_compuestos_y_busqueda_por_codigo(self):
        tienda = self.base["negocios"]["tienda"]["id"]
        cliente = self.cliente("tienda")
        url = f"/api/v1/negocios/{tienda}/productos/"
        alimentos = Categoria.objects.get(negocio_id=tienda, nombre="Alimentos")
        marca = Marca.objects.get(negocio_id=tienda, nombre="Del Valle")
        ids, _ = self.recorrer(cliente, url, {"categoria_id": alimentos.pk, "activo": "true", "marca_id": marca.pk})
        self.assertEqual(ids, list(Producto.objects.filter(negocio_id=tienda, categoria=alimentos, activo=True,
                                                           marca=marca).order_by("id").values_list("id", flat=True)))
        # La búsqueda encuentra por código exacto del producto o de una presentación, sin duplicar.
        galletas = Producto.objects.get(negocio_id=tienda, sku="F4-002")
        for codigo in ("007750000001", "007750000002"):
            ids, _ = self.recorrer(cliente, url, {"search": codigo})
            self.assertEqual(ids, [galletas.pk])
        self.assertEqual(self.recorrer(cliente, url, {"search": "7750000001"})[0], [])
        self.assertEqual(self.recorrer(cliente, url, {"search": "f4-00", "categoria_id": alimentos.pk})[0],
                         list(Producto.objects.filter(negocio_id=tienda, sku__startswith="F4-", categoria=alimentos)
                              .order_by("id").values_list("id", flat=True)))
        respuesta = cliente.get(url, {"marca_id": "x", "control_lotes": "si"})
        self.assertEqual(set(respuesta.data["errors"]), {"marca_id", "control_lotes"})
        self.assertEqual(set(cliente.get(url, {"otro": "1"}).data["errors"]), {"otro"})

    def test_codigo_homonimo_entre_negocios_no_se_mezcla(self):
        tienda, ferreteria = (self.base["negocios"][t]["id"] for t in ("tienda", "ferreteria"))
        habilitar_codigos = ConfiguracionProductos.objects.filter(negocio_id=ferreteria)
        self.assertTrue(habilitar_codigos.get().codigos_barras)
        ajeno = Producto.objects.get(negocio_id=ferreteria, sku="F4-006")
        CodigoBarras.objects.create(negocio_id=ferreteria, producto=ajeno, codigo="0000000000017")
        propio = Producto.objects.get(negocio_id=tienda, sku="F4-001")
        for tipo, negocio_id, esperado in (("tienda", tienda, propio), ("ferreteria", ferreteria, ajeno)):
            for ruta in ("productos/", "productos/opciones/"):
                with self.subTest(tipo=tipo, ruta=ruta):
                    respuesta = self.cliente(tipo).get(f"/api/v1/negocios/{negocio_id}/{ruta}",
                                                      {"search": "0000000000017"})
                    self.assertEqual([f["id"] for f in respuesta.data["results"]], [esperado.pk])

    def test_consultas_acotadas_sobre_todo_el_catalogo(self):
        """El número de consultas no depende de la cantidad de productos (sin N+1)."""
        def medir(funcion):
            with CaptureQueriesContext(connection) as capturadas:
                funcion()
            return len(capturadas)

        for tipo, datos in self.base["negocios"].items():
            contexto = resolver_contexto_negocio(
                get_user_model().objects.get(pk=self.base["usuarios"][f"seed_admin_{tipo}"]), datos["id"])
            todos = Producto.objects.filter(negocio_id=datos["id"]).count()
            casos = {
                "productos": lambda q: ProductoSerializer(q(productos_del_negocio(contexto)), many=True).data,
                "opciones inventario": lambda q: ProductoOpcionSerializer(q(opciones_de_producto(contexto)), many=True).data,
                "opciones venta": lambda q: VentaProductoOpcionSerializer(q(opciones_para_vender(contexto)), many=True).data,
                "presentaciones": lambda q: PresentacionSerializer(
                    con_codigos(Presentacion.objects.filter(producto__in=q(Producto.objects.filter(
                        negocio_id=datos["id"])))), many=True).data,
            }
            for nombre, consulta in casos.items():
                with self.subTest(tipo=tipo, consulta=nombre):
                    # Todo el catálogo del negocio en una sola serialización: si hubiera N+1, el número de
                    # consultas crecería con los más de 50 productos; aquí queda fijo y pequeño.
                    self.assertGreater(todos, 50)
                    self.assertLessEqual(medir(lambda: consulta(lambda qs: list(qs))), 6)


class ProductoOperacionTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.ctx, cls.otro = crear_dos_negocios()
        cls.negocio = cls.ctx.negocio
        habilitar(cls.ctx, unidades_habilitadas=["unidad", "kg", "g", "litro", "ml"], presentaciones=True,
                  codigos_barras=True, lotes=True, vencimientos=True, atributos=True)
        cls.categoria = Categoria.objects.create(negocio=cls.negocio, nombre="Bodega")
        cls.arroz = crear_producto_prueba(cls.negocio, sku="ARROZ", unidad="kg", categoria=cls.categoria)
        cls.funda = Presentacion.objects.create(negocio=cls.negocio, producto=cls.arroz, nombre="Funda 500 g",
                                                factor=Decimal("0.5"), precio_venta=Decimal("0.65"))
        Presentacion.objects.create(negocio=cls.negocio, producto=cls.arroz, nombre="Saco viejo",
                                    factor=Decimal("50"), precio_venta=Decimal("40"), activo=False)
        CodigoBarras.objects.create(negocio=cls.negocio, producto=cls.arroz, codigo="000111")
        CodigoBarras.objects.create(negocio=cls.negocio, producto=cls.arroz, presentacion=cls.funda, codigo="000112")
        atributo = AtributoCategoria.objects.create(negocio=cls.negocio, categoria=cls.categoria, codigo="origen",
                                                    etiqueta="Origen", tipo="texto")
        ValorAtributo.objects.create(negocio=cls.negocio, producto=cls.arroz, atributo=atributo, tipo="texto",
                                     etiqueta="Origen", valor_texto="Dato administrativo")
        cls.jarabe = crear_producto_prueba(cls.negocio, sku="JARABE", unidad="litro", control_lotes=True,
                                           control_vencimiento=True)
        cls.inactivo = crear_producto_prueba(cls.negocio, sku="VIEJO", activo=False)
        cls.ajeno = crear_producto_prueba(cls.otro.negocio, sku="ARROZ")

    def setUp(self):
        self.client = APIClient()
        self.client.force_login(self.ctx.administrador)

    def url(self, producto_id):
        return f"/api/v1/negocios/{self.negocio.pk}/productos/opciones/{producto_id}/"

    def entrar_lote(self, codigo, fecha, cantidad):
        contexto = resolver_contexto_negocio(self.ctx.administrador, self.negocio.pk)
        registrar_movimiento(
            contexto, producto_id=self.jarabe.pk, tipo="entrada", motivo="Recepción", clave_operacion=uuid4(),
            cantidad=cantidad, lotes=[{"codigo": codigo, "fecha_vencimiento": fecha.isoformat(), "cantidad": cantidad}],
            version_esperada=Existencia.objects.get(producto=self.jarabe).version,
            configuracion_version_esperada=ConfiguracionProductos.objects.get(negocio=self.negocio).version,
            unidad_esperada="litro",
        )

    def miembro(self, username, codigos):
        usuario = get_user_model().objects.create_user(username=username)
        Membresia.objects.create(usuario=usuario, negocio=self.negocio, rol=crear_rol(self.negocio, username, codigos))
        return usuario

    def test_datos_para_operar_sin_datos_administrativos(self):
        datos = self.client.get(self.url(self.arroz.pk)).data
        self.assertEqual(set(datos), OPERACION)
        self.assertEqual((datos["unidad"], datos["codigo_barras"], datos["unidades_operacion"]),
                         ("kg", "000111", ["kg", "g"]))
        self.assertEqual(datos["presentaciones"], [{"id": self.funda.pk, "nombre": "Funda 500 g",
                                                    "factor": "0.500000", "codigo_barras": "000112"}])
        self.assertEqual(datos["existencia"], {"cantidad": "0.000", "vendible": "0.000", "no_vendible": "0.000",
                                               "version": 0})
        self.assertNotIn("precio_venta", str(datos))
        self.assertNotIn("Dato administrativo", str(datos))

    def test_saldo_fisico_y_vendible_con_lote_vencido(self):
        hoy = fecha_operacion()
        self.entrar_lote("L-VIGENTE", hoy + timedelta(days=90), "3.000")
        self.entrar_lote("L-VENCE", hoy + timedelta(days=10), "2.000")
        Lote.objects.filter(codigo="L-VENCE").update(fecha_vencimiento=hoy - timedelta(days=1))
        datos = self.client.get(self.url(self.jarabe.pk)).data
        self.assertEqual((datos["control_lotes"], datos["control_vencimiento"]), (True, True))
        self.assertEqual(datos["existencia"], {"cantidad": "5.000", "vendible": "3.000", "no_vendible": "2.000",
                                               "version": 2})
        # La opción de venta tampoco ofrece el vencido como vendible.
        self.client.force_login(self.miembro("cajero", ["registrar_venta"]))
        venta = self.client.get(f"/api/v1/negocios/{self.negocio.pk}/ventas/productos/{self.jarabe.pk}/").data
        self.assertEqual(venta["disponible"], "3.000")

    def test_capacidades_apagadas_ocultan_presentaciones_y_codigos(self):
        habilitar(self.ctx, presentaciones=False, codigos_barras=False)
        datos = self.client.get(self.url(self.arroz.pk)).data
        self.assertEqual((datos["presentaciones"], datos["codigo_barras"]), ([], None))

    def test_permiso_minimo_de_cada_accion(self):
        for codigos in (["registrar_entrada"], ["registrar_salida"], ["ajustar_inventario"]):
            with self.subTest(codigos=codigos):
                self.client.force_login(self.miembro("_".join(codigos), codigos))
                self.assertEqual(self.client.get(self.url(self.arroz.pk)).status_code, 200)
                self.assertEqual(self.client.get(f"/api/v1/negocios/{self.negocio.pk}/productos/").status_code, 403)
        for codigos in (["listar_productos"], ["registrar_venta"], ["consultar_existencias"], ["editar_producto"]):
            with self.subTest(codigos=codigos):
                self.client.force_login(self.miembro("sin_" + "_".join(codigos), codigos))
                self.assertEqual(self.client.get(self.url(self.arroz.pk)).status_code, 403)

    def test_inactivo_ajeno_e_inexistente_son_404(self):
        for producto_id in (self.inactivo.pk, self.ajeno.pk, 999999999):
            with self.subTest(producto_id=producto_id):
                respuesta = self.client.get(self.url(producto_id))
                self.assertEqual((respuesta.status_code, respuesta.data["code"]), (404, "not_found"))
        Categoria.objects.filter(pk=self.categoria.pk).update(activo=False)
        self.assertEqual(self.client.get(self.url(self.arroz.pk)).status_code, 404)
        self.assertEqual(self.client.get(self.url(self.jarabe.pk) + "?x=1").status_code, 400)
        self.assertEqual(self.client.post(self.url(self.jarabe.pk), {}, format="json").status_code, 405)

    def test_consultas_fijas(self):
        contexto = resolver_contexto_negocio(self.ctx.administrador, self.negocio.pk)
        with self.assertNumQueries(6):
            producto_para_operar(contexto, self.arroz.pk)


class ExistenciasConservanFiltrosF2Tests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.ctx, _ = crear_dos_negocios()

    def test_filtros_de_catalogo_f4_se_rechazan_sin_error_de_servidor(self):
        cliente = APIClient()
        cliente.force_login(self.ctx.administrador)
        respuesta = cliente.get(f"/api/v1/negocios/{self.ctx.negocio.pk}/existencias/",
                                {"marca_id": "1", "codigo_barras": "1"})
        self.assertEqual(respuesta.status_code, 400)
        self.assertEqual(set(respuesta.data["errors"]), {"marca_id", "codigo_barras"})


@override_settings(DEBUG=True)
class DocumentacionConsultasTests(TestCase):
    def test_ruta_de_operacion_documentada(self):
        schema = APIClient().get("/api/schema/?format=json").data
        ruta = schema["paths"]["/api/v1/negocios/{negocio_id}/productos/opciones/{producto_id}/"]
        self.assertEqual(set(ruta), {"get"})
        self.assertEqual(set(schema["components"]["schemas"]["ProductoOperacion"]["properties"]), OPERACION)
        self.assertIn("código de barras exacto",
                      next(p for p in schema["paths"]["/api/v1/negocios/{negocio_id}/productos/"]["get"]["parameters"]
                           if p["name"] == "search")["description"])
