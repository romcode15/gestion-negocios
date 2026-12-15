"""Productos de Fase 4 (#125): referencias, controles, código, atributos y consultas de operación."""
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from threading import Barrier

from django.db import close_old_connections, connections
from django.test import TestCase, TransactionTestCase
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from api.catalogo.marcas.tests.base_nombrados import habilitar
from api.catalogo.productos import services
from api.common.access import resolver_contexto_negocio
from catalogo.consultas import buscar_por_codigo, resolver_operacion
from catalogo.models import (
    AtributoCategoria, Categoria, CodigoBarras, ConfiguracionProductos, Fabricante, Marca, Presentacion, Producto,
    ValorAtributo,
)
from inventario.models import Existencia
from tests.support.factories import crear_contexto_negocio, crear_dos_negocios
from tests.support.fase2 import crear_producto_prueba

BASICO = {"categoria_id": None, "sku": "TAL-1", "nombre": "Taladro", "unidad": "unidad", "precio_venta": "45.00"}


class BaseF4(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.ctx, cls.otro = crear_dos_negocios()
        cls.negocio = cls.ctx.negocio
        habilitar(cls.ctx, unidades_habilitadas=["unidad", "kg", "g", "litro", "ml", "m", "cm"], marcas=True,
                  fabricantes=True, atributos=True, presentaciones=True, codigos_barras=True, lotes=True,
                  vencimientos=True)
        cls.herramientas = Categoria.objects.create(negocio=cls.negocio, nombre="Herramientas")
        cls.pinturas = Categoria.objects.create(negocio=cls.negocio, nombre="Pinturas")
        cls.marca = Marca.objects.create(negocio=cls.negocio, nombre="Fuerte")
        cls.fabricante = Fabricante.objects.create(negocio=cls.negocio, nombre="Metalúrgica")
        cls.marca_ajena = Marca.objects.create(negocio=cls.otro.negocio, nombre="Fuerte")
        cls.material = AtributoCategoria.objects.create(
            negocio=cls.negocio, categoria=cls.herramientas, codigo="material", etiqueta="Material", tipo="texto",
            obligatorio=True)
        cls.potencia = AtributoCategoria.objects.create(
            negocio=cls.negocio, categoria=cls.herramientas, codigo="potencia", etiqueta="Potencia", tipo="decimal")
        cls.inalambrico = AtributoCategoria.objects.create(
            negocio=cls.negocio, categoria=cls.herramientas, codigo="inalambrico", etiqueta="Inalámbrico",
            tipo="booleano")
        cls.acabado = AtributoCategoria.objects.create(
            negocio=cls.negocio, categoria=cls.pinturas, codigo="acabado", etiqueta="Acabado", tipo="seleccion",
            opciones=[{"codigo": "mate", "etiqueta": "Mate", "activo": True},
                      {"codigo": "brillante", "etiqueta": "Brillante", "activo": True}])

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.client.force_login(self.ctx.administrador)
        self.client.get("/api/v1/auth/csrf/")
        self.csrf = self.client.cookies["csrftoken"].value
        self.base = f"/api/v1/negocios/{self.negocio.pk}/productos/"

    def post(self, datos):
        return self.client.post(self.base, datos, format="json", HTTP_X_CSRFTOKEN=self.csrf)

    def patch(self, producto_id, datos):
        return self.client.patch(f"{self.base}{producto_id}/", datos, format="json", HTTP_X_CSRFTOKEN=self.csrf)

    def completo(self, **extra):
        return {**BASICO, "categoria_id": self.herramientas.pk, "marca_id": self.marca.pk,
                "fabricante_id": self.fabricante.pk, "codigo_barras": "0007501", "atributos": [
                    {"atributo_id": self.material.pk, "valor": "Acero"},
                    {"atributo_id": self.potencia.pk, "valor": "-1.500"},
                    {"atributo_id": self.inalambrico.pk, "valor": True}], **extra}

    def assert_error(self, response, status, code, campo=None):
        self.assertEqual(response.status_code, status, response.data)
        self.assertEqual(response.data["code"], code)
        if campo:
            self.assertIn(campo, response.data["errors"])

    def assert_sin_escrituras(self):
        self.assertEqual((Producto.objects.filter(negocio=self.negocio).count(), Existencia.objects.filter(
            negocio=self.negocio).count(), ValorAtributo.objects.count(), CodigoBarras.objects.count()), (0, 0, 0, 0))


class AltaF4Tests(BaseF4):
    def test_producto_basico_sin_campos_nuevos(self):
        sin_obligatorios = Categoria.objects.create(negocio=self.negocio, nombre="General")
        response = self.post({**BASICO, "categoria_id": sin_obligatorios.pk})
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual((response.data["marca_id"], response.data["codigo_barras"], response.data["atributos"],
                          response.data["control_lotes"]), (None, None, [], False))

    def test_producto_completo(self):
        response = self.post(self.completo(control_lotes=True, control_vencimiento=True))
        self.assertEqual(response.status_code, 201, response.data)
        datos = response.data
        self.assertEqual((datos["marca_nombre"], datos["fabricante_nombre"], datos["codigo_barras"]),
                         ("Fuerte", "Metalúrgica", "0007501"))
        self.assertEqual({a["codigo"]: a["valor"] for a in datos["atributos"]},
                         {"material": "Acero", "potencia": "-1.500000", "inalambrico": True})
        self.assertEqual((datos["control_lotes"], datos["control_vencimiento"]), (True, True))
        self.assertEqual(datos["atributos_faltantes"], [])

    def test_errores_sin_escrituras_parciales(self):
        casos = [
            (self.completo(marca_id=self.marca_ajena.pk), "marca_id"),
            (self.completo(marca_id=True), "marca_id"),
            (self.completo(atributos=[{"atributo_id": self.potencia.pk, "valor": "1"}]), "atributos"),
            (self.completo(atributos=[{"atributo_id": self.material.pk, "valor": "Acero"},
                                      {"atributo_id": self.potencia.pk, "valor": "1.0000001"}]),
             "atributos.1.valor"),
            (self.completo(atributos=[{"atributo_id": self.material.pk, "valor": "Acero"},
                                      {"atributo_id": self.potencia.pk, "valor": 1.5}]), "atributos.1.valor"),
            (self.completo(atributos=[{"atributo_id": self.material.pk, "valor": 1}]), "atributos.0.valor"),
            (self.completo(atributos=[{"atributo_id": self.acabado.pk, "valor": "mate"}]), "atributos.0.atributo_id"),
            (self.completo(atributos=[{"atributo_id": self.material.pk, "valor": "A", "x": 1}]), "atributos.0.x"),
            (self.completo(control_vencimiento=True), "control_vencimiento"),
            (self.completo(unidad="m2"), "unidad"),
            (self.completo(codigo_barras=7501), "codigo_barras"),
        ]
        for datos, campo in casos:
            with self.subTest(campo=campo):
                self.assert_error(self.post(datos), 400, "validation_error", campo)
                self.assert_sin_escrituras()

    def test_codigo_duplicado_entre_producto_y_presentacion_no_deja_producto(self):
        otro = crear_producto_prueba(self.negocio, sku="OTRO")
        presentacion = Presentacion.objects.create(negocio=self.negocio, producto=otro, nombre="Caja",
                                                   factor=Decimal("10"), precio_venta=Decimal("1"))
        CodigoBarras.objects.create(negocio=self.negocio, producto=otro, presentacion=presentacion, codigo="0007501")
        self.assert_error(self.post(self.completo()), 400, "validation_error", "codigo_barras")
        self.assertFalse(Producto.objects.filter(sku="TAL-1").exists())
        # Otro negocio puede usar el mismo código.
        self.assertEqual(Producto.objects.filter(negocio=self.otro.negocio).count(), 0)

    def test_capacidades_apagadas(self):
        habilitar(self.ctx, atributos=False, codigos_barras=False, marcas=False)
        self.assert_error(self.post(self.completo()), 400, "validation_error", "codigo_barras")
        self.assert_error(self.post(self.completo(codigo_barras=None, marca_id=None)), 400, "validation_error",
                          "atributos")
        self.assert_error(self.post(self.completo(codigo_barras=None, atributos=[])), 400, "validation_error",
                          "marca_id")
        # Sin capacidad de atributos no se exigen obligatorios.
        response = self.post({**BASICO, "categoria_id": self.herramientas.pk})
        self.assertEqual(response.status_code, 201, response.data)


class EdicionF4Tests(BaseF4):
    def setUp(self):
        super().setUp()
        self.producto_id = self.post(self.completo()).data["id"]

    def test_patch_actualiza_solo_atributos_enviados_y_null_archiva(self):
        response = self.patch(self.producto_id, {"atributos": [{"atributo_id": self.potencia.pk, "valor": None}]})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual({a["codigo"] for a in response.data["atributos"]}, {"material", "inalambrico"})
        self.assertEqual([a["codigo"] for a in response.data["atributos_archivados"]], ["potencia"])
        self.assert_error(self.patch(self.producto_id, {"atributos": [
            {"atributo_id": self.material.pk, "valor": None}]}), 400, "validation_error", "atributos.0.valor")

    def test_cambio_de_categoria_exige_confirmar_y_conserva_valores(self):
        self.assert_error(self.patch(self.producto_id, {"categoria_id": self.pinturas.pk}), 400, "validation_error",
                          "archivar_atributos_anteriores")
        self.assertEqual(Producto.objects.get(pk=self.producto_id).categoria_id, self.herramientas.pk)
        response = self.patch(self.producto_id, {
            "categoria_id": self.pinturas.pk, "archivar_atributos_anteriores": True,
            "atributos": [{"atributo_id": self.acabado.pk, "valor": "mate"}]})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual([(a["codigo"], a["opcion_etiqueta"]) for a in response.data["atributos"]], [("acabado", "Mate")])
        self.assertEqual(len(response.data["atributos_archivados"]), 3)
        self.assertEqual(ValorAtributo.objects.count(), 4)

    def test_obligatorio_nuevo_no_invalida_y_se_informa(self):
        AtributoCategoria.objects.create(negocio=self.negocio, categoria=self.herramientas, codigo="garantia",
                                         etiqueta="Garantía", tipo="texto", obligatorio=True)
        response = self.patch(self.producto_id, {"nombre": "Taladro percutor"})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["atributos_faltantes"], ["garantia"])
        self.assert_error(self.patch(self.producto_id, {"atributos": [
            {"atributo_id": self.potencia.pk, "valor": "2"}]}), 400, "validation_error", "atributos")

    def test_definicion_desactivada_conserva_valor(self):
        self.inalambrico.activo = False
        self.inalambrico.save()
        datos = self.client.get(f"{self.base}{self.producto_id}/").data
        self.assertNotIn("inalambrico", {a["codigo"] for a in datos["atributos"]})
        self.assertIn("inalambrico", {a["codigo"] for a in datos["atributos_archivados"]})
        self.assert_error(self.patch(self.producto_id, {"atributos": [
            {"atributo_id": self.inalambrico.pk, "valor": False}]}), 400, "validation_error", "atributos.0.atributo_id")

    def test_codigo_cambia_archiva_y_quitar_marca(self):
        response = self.patch(self.producto_id, {"codigo_barras": "0007502", "marca_id": None})
        self.assertEqual((response.data["codigo_barras"], response.data["marca_id"]), ("0007502", None))
        self.assertEqual(sorted(CodigoBarras.objects.values_list("codigo", "activo")),
                         [("0007501", False), ("0007502", True)])
        self.assert_error(self.patch(self.producto_id, {"control_lotes": True}), 400, "validation_error",
                          "control_lotes")

    def test_unidad_congelada_con_ventas_o_movimientos(self):
        producto = Producto.objects.get(pk=self.producto_id)
        from tests.support.fase2 import crear_movimiento_prueba
        crear_movimiento_prueba(producto, self.ctx.administrador, tipo="entrada", cantidad=Decimal("1"))
        self.assert_error(self.patch(self.producto_id, {"unidad": "kg"}), 400, "validation_error", "unidad")

    def test_filtros(self):
        crear_producto_prueba(self.negocio, sku="SIN-MARCA")
        for parametros, esperado in (({"marca_id": self.marca.pk}, 1), ({"codigo_barras": "0007501"}, 1),
                                     ({"codigo_barras": "7501"}, 0), ({"control_lotes": "false"}, 2),
                                     ({"fabricante_id": self.fabricante.pk}, 1)):
            with self.subTest(parametros=parametros):
                self.assertEqual(self.client.get(self.base, parametros).data["count"], esperado)
        self.assert_error(self.client.get(self.base, {"marca_id": self.marca_ajena.pk}), 400, "validation_error",
                          "marca_id")


class ConsultasOperacionTests(BaseF4):
    def test_conversion_por_presentacion_unidad_y_codigo(self):
        agua = crear_producto_prueba(self.negocio, sku="AGUA", unidad="litro")
        caja = Presentacion.objects.create(negocio=self.negocio, producto=agua, nombre="Pack",
                                           factor=Decimal("0.5"), precio_venta=Decimal("1"))
        CodigoBarras.objects.create(negocio=self.negocio, producto=agua, presentacion=caja, codigo="00042")
        config = ConfiguracionProductos.objects.get(negocio=self.negocio)
        self.assertEqual(resolver_operacion(agua, Decimal("3"), configuracion=config, presentacion_id=caja.pk)
                         .cantidad_base, Decimal("1.5"))
        self.assertEqual(resolver_operacion(agua, Decimal("250"), configuracion=config, unidad_operacion="ml")
                         .cantidad_base, Decimal("0.25"))
        encontrado = buscar_por_codigo(self.negocio.pk, "00042")
        self.assertEqual((encontrado.producto_id, encontrado.presentacion_id), (agua.pk, caja.pk))
        self.assertIsNone(buscar_por_codigo(self.negocio.pk, "42"))
        self.assertIsNone(buscar_por_codigo(self.otro.negocio.pk, "00042"))
        for kwargs in ({"unidad_operacion": "kg"}, {"unidad_operacion": "m2"}, {"presentacion_id": 999999},
                       {"unidad_operacion": "ml", "presentacion_id": caja.pk}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValidationError):
                resolver_operacion(agua, Decimal("1"), configuracion=config, **kwargs)
        tornillo = crear_producto_prueba(self.negocio, sku="TOR")
        with self.assertRaises(ValidationError):
            resolver_operacion(tornillo, Decimal("1.5"), configuracion=config)
        with self.assertRaises(ValidationError):
            resolver_operacion(agua, Decimal("1.0001"), configuracion=config)


class DuplicadosConcurrentesTests(TransactionTestCase):
    def test_sku_y_codigo_simultaneos_dejan_un_solo_producto(self):
        ctx = crear_contexto_negocio()
        habilitar(ctx, codigos_barras=True)
        categoria = Categoria.objects.create(negocio=ctx.negocio, nombre="General")
        barrera = Barrier(2)

        def crear(sku, codigo):
            close_old_connections()
            try:
                contexto = resolver_contexto_negocio(ctx.administrador, ctx.negocio.pk, "crear_producto")
                barrera.wait(5)
                services.crear_producto(contexto, categoria_id=categoria.pk, sku=sku, nombre="X", unidad="unidad",
                                        precio_venta=Decimal("1"), codigo_barras=codigo)
                return "ok"
            except ValidationError as error:
                return sorted(error.detail)
            finally:
                connections.close_all()

        for argumentos in ((("DUP", "1"), ("DUP", "2")), (("A", "0001"), ("B", "0001"))):
            with ThreadPoolExecutor(max_workers=2) as pool:
                resultados = sorted(map(str, pool.map(lambda a: crear(*a), argumentos)))
            self.assertEqual(resultados.count("ok"), 1, resultados)
        self.assertEqual(Producto.objects.filter(negocio=ctx.negocio).count(), 2)
        self.assertEqual(Existencia.objects.filter(negocio=ctx.negocio).count(), 2)
        self.assertEqual(CodigoBarras.objects.filter(negocio=ctx.negocio, activo=True).count(), 2)
