from datetime import date, datetime, timezone
from decimal import Decimal, localcontext
from tempfile import TemporaryDirectory
from uuid import uuid4

from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.db import IntegrityError, connection, transaction
from django.test import SimpleTestCase, TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework.exceptions import PermissionDenied

from accesos.models import Rol
from api.common.access import resolver_contexto_negocio
from catalogo.almacenamiento import AlmacenamientoPrivado, ruta_archivo_producto
from catalogo.configuracion import obtener_configuracion, preparar_configuracion
from catalogo.models import (
    ArchivoProducto, AtributoCategoria, Categoria, CodigoBarras, ConfiguracionProductos,
    Fabricante, Marca, Presentacion, ValorAtributo,
)
from catalogo.unidades import convertir_a_base
from inventario.models import (
    AsignacionMovimientoLote, AsignacionTransicionLote, Lote, MovimientoInventario,
    SaldoLote, TransicionLotes,
)
from inventario.vencimientos import clasificar_vencimiento, fecha_operacion
from tests.support.api import crear_rol
from tests.support.factories import crear_dos_negocios
from tests.support.fase2 import crear_producto_prueba
from ventas.models import DetalleVenta, Venta, VinculoMovimientoVenta


class ConversionFechaTests(SimpleTestCase):
    def test_conversion_exacta_y_presentacion_fraccionaria_con_base_entera(self):
        for cantidad, base, origen, factor, esperado in [
            ("500.000", "kg", "g", None, "0.500"),
            ("1.250", "litro", "m3", None, "1250.000"),
            ("12.000", "m", "cm", None, "0.120"),
            ("1.000", "m", "mm", None, "0.001"),
            ("0.500", "unidad", None, Decimal("12.000000"), "6.000"),
            ("99999999999.999", "kg", None, None, "99999999999.999"),
        ]:
            with self.subTest(base=base, origen=origen), localcontext() as ctx:
                ctx.prec = 6
                resultado = convertir_a_base(Decimal(cantidad), unidad_base=base, unidad_operacion=origen, factor_presentacion=factor)
                self.assertEqual(resultado.cantidad_base, Decimal(esperado))

    def test_rechaza_dimensiones_precision_rango_y_float_sin_redondear(self):
        for cantidad, kwargs in [
            (1.0, {"unidad_base": "kg"}),
            (Decimal("NaN"), {"unidad_base": "kg"}),
            (Decimal("1"), {"unidad_base": "kg", "unidad_operacion": "litro"}),
            (Decimal("0.500"), {"unidad_base": "kg", "unidad_operacion": "g"}),
            (Decimal("0.500"), {"unidad_base": "unidad"}),
            (Decimal("99999999999.999"), {"unidad_base": "g", "unidad_operacion": "kg"}),
            (Decimal("1"), {"unidad_base": "kg", "factor_presentacion": Decimal("0")}),
            (Decimal("1"), {"unidad_base": "kg", "unidad_operacion": "g", "factor_presentacion": Decimal("1")}),
        ]:
            with self.subTest(cantidad=cantidad, kwargs=kwargs), self.assertRaises(ValidationError):
                convertir_a_base(cantidad, **kwargs)

    def test_corte_guayaquil_vencimiento_valido_hasta_fin_del_dia(self):
        self.assertEqual(fecha_operacion(datetime(2026, 12, 4, 4, 59, tzinfo=timezone.utc)), date(2026, 12, 3))
        self.assertEqual(fecha_operacion(datetime(2026, 12, 4, 5, tzinfo=timezone.utc)), date(2026, 12, 4))
        for fecha, estado in [(None, "sin_fecha"), (date(2026, 12, 3), "vencido"),
                               (date(2026, 12, 4), "proximo"), (date(2027, 1, 3), "proximo"),
                               (date(2027, 1, 4), "vigente")]:
            self.assertEqual(clasificar_vencimiento(fecha, hoy=date(2026, 12, 4), dias_alerta=30), estado)
        with self.assertRaises(ValidationError):
            fecha_operacion(datetime(2026, 12, 4))
        with self.assertRaises(ValidationError):
            clasificar_vencimiento(None, hoy=date.today(), dias_alerta=True)


class ModelosBaseF4Tests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.a, cls.b = crear_dos_negocios()
        cls.p = crear_producto_prueba(cls.a.negocio, precio_venta=Decimal("3.00"))
        cls.q = crear_producto_prueba(cls.b.negocio)

    def movimiento(self, *, cantidad=Decimal("-6.000"), **datos):
        valores = dict(negocio=self.a.negocio, producto=self.p, usuario=self.a.administrador,
            tipo="salida" if cantidad < 0 else "entrada", cantidad=cantidad,
            saldo_anterior=max(-cantidad, Decimal("0.000")), saldo_posterior=max(cantidad, Decimal("0.000")),
            motivo="Prueba de integridad", clave_operacion=uuid4(), huella_solicitud="a" * 64)
        valores.update(datos)
        return MovimientoInventario.objects.create(**valores)

    def lote(self, **datos):
        cfg = preparar_configuracion(self.a.negocio)
        cfg.lotes = True
        cfg.save()
        self.p.control_lotes = True
        self.p.save()
        return Lote.objects.create(negocio=self.a.negocio, producto=self.p, codigo="000L-1", **datos)

    def test_configuracion_basica_idempotente_y_lectura_no_escribe(self):
        cfg = preparar_configuracion(self.a.negocio)
        self.assertEqual(cfg.unidades_habilitadas, ["unidad", "kg", "litro"])
        self.assertFalse(cfg.lotes)
        cfg.marcas = True
        cfg.save()
        self.assertTrue(preparar_configuracion(self.a.negocio).marcas)
        contexto = resolver_contexto_negocio(self.a.administrador, self.a.negocio.pk)
        with CaptureQueriesContext(connection) as consultas:
            self.assertEqual(obtener_configuracion(contexto).pk, cfg.pk)
        self.assertFalse(any(q["sql"].lstrip().upper().startswith(("INSERT", "UPDATE", "DELETE")) for q in consultas))
        cfg.unidades_habilitadas = ["kg"]
        with self.assertRaises(ValidationError):
            cfg.save()

    def test_configuracion_revalida_rol_y_no_concede_acceso_operativo_a_rol_vacio(self):
        contexto = resolver_contexto_negocio(self.a.administrador, self.a.negocio.pk)
        minimo = crear_rol(self.a.negocio, "Solo marca", ["crear_marca"])
        self.a.membresia.rol = minimo
        self.a.membresia.save()
        self.assertEqual(obtener_configuracion(contexto).negocio_id, self.a.negocio.pk)
        self.a.membresia.rol = crear_rol(self.a.negocio, "Vacío", [])
        self.a.membresia.save()
        with self.assertRaises(PermissionDenied):
            obtener_configuracion(contexto)

    def test_nombre_normalizado_reservado_y_relaciones_aisladas(self):
        marca = Marca.objects.create(negocio=self.a.negocio, nombre=" Marca ")
        with self.assertRaises(ValidationError):
            Marca.objects.create(negocio=self.a.negocio, nombre="MARCA")
        otra = Marca.objects.create(negocio=self.b.negocio, nombre="MARCA")
        self.p.marca = otra
        with self.assertRaises(ValidationError):
            self.p.save()
        self.p.marca = marca
        cfg = preparar_configuracion(self.a.negocio)
        cfg.marcas = True
        cfg.save()
        self.p.save()
        marca.activo = False
        marca.save()
        self.p.save()  # Se puede conservar una relación archivada, no asignarla de nuevo.
        with self.assertRaises(IntegrityError), transaction.atomic():
            Marca.objects.bulk_create([Marca(negocio=self.a.negocio, nombre="marca")])

    def test_fk_malformada_y_snapshot_invalido_son_errores_de_validacion(self):
        self.p.marca_id = "no-es-id"
        with self.assertRaises(ValidationError):
            self.p.save()
        with self.assertRaises(ValidationError):
            self.movimiento(cantidad_operacion="no-es-decimal", factor_conversion=Decimal("1"), unidad_operacion="unidad")

    def test_valor_tipado_false_no_es_null_y_categoria_ajena_rechazada(self):
        atributo = AtributoCategoria.objects.create(negocio=self.a.negocio, categoria=self.p.categoria,
            codigo="lavable", etiqueta="Lavable", tipo="booleano")
        valor = ValorAtributo.objects.create(negocio=self.a.negocio, producto=self.p, atributo=atributo,
            tipo="booleano", etiqueta="Lavable", valor_booleano=False)
        self.assertIs(valor.valor_booleano, False)
        valor.valor_texto = "extra"
        with self.assertRaises(ValidationError):
            valor.save()
        atributo.tipo = "texto"
        with self.assertRaises(ValidationError):
            atributo.save()
        with self.assertRaises(ValidationError):
            AtributoCategoria.objects.create(negocio=self.a.negocio, categoria=self.q.categoria, codigo="otro", etiqueta="Otro", tipo="texto")
        with self.assertRaises(IntegrityError), transaction.atomic():
            ValorAtributo.objects.filter(pk=valor.pk).update(valor_booleano=None)
        destino = Categoria.objects.create(negocio=self.a.negocio, nombre="Destino")
        self.p.categoria = destino
        with self.assertRaises(ValidationError):
            self.p.save()
        valor.valor_texto, valor.activo = None, False
        valor.save()
        self.p.save()
        self.assertTrue(ValorAtributo.objects.filter(pk=valor.pk, activo=False, valor_booleano=False).exists())

    def test_opciones_usadas_se_desactivan_no_se_eliminan(self):
        atributo = AtributoCategoria.objects.create(negocio=self.a.negocio, categoria=self.p.categoria,
            codigo="material", etiqueta="Material", tipo="seleccion", opciones=[
                {"codigo":"acero", "etiqueta":"Acero", "activo":True},
                {"codigo":"bronce", "etiqueta":"Bronce", "activo":True}])
        ValorAtributo.objects.create(negocio=self.a.negocio, producto=self.p, atributo=atributo,
            tipo="seleccion", etiqueta="Material", valor_opcion="acero")
        atributo.opciones = atributo.opciones[1:]
        with self.assertRaises(ValidationError):
            atributo.save()

    def test_codigo_con_ceros_reserva_base_y_presentacion_en_un_solo_espacio(self):
        codigo = CodigoBarras.objects.create(negocio=self.a.negocio, producto=self.p, codigo="0000123", activo=False)
        self.assertEqual(codigo.codigo, "0000123")
        presentacion = Presentacion.objects.create(negocio=self.a.negocio, producto=self.p, nombre="Caja", factor=Decimal("12"), precio_venta=Decimal("30"))
        with self.assertRaises(ValidationError):
            CodigoBarras.objects.create(negocio=self.a.negocio, producto=self.p, presentacion=presentacion, codigo="0000123")
        codigo.producto = self.q
        with self.assertRaises(ValidationError):
            codigo.save()
        with self.assertRaises(IntegrityError), transaction.atomic():
            Presentacion.objects.bulk_create([Presentacion(negocio=self.a.negocio, producto=self.p, nombre="Otra", factor=0, precio_venta=0)])

    def test_media_caja_concilia_importe_y_vinculo_en_cantidad_base(self):
        presentacion = Presentacion.objects.create(negocio=self.a.negocio, producto=self.p, nombre="Caja de 12", factor=Decimal("12.000000"), precio_venta=Decimal("30.00"))
        venta = Venta.objects.create(negocio=self.a.negocio, vendedor=self.a.administrador, total=Decimal("15.00"),
            clave_operacion=uuid4(), huella_solicitud="b" * 64, version_contrato=2)
        detalle = DetalleVenta.objects.create(negocio=self.a.negocio, venta=venta, producto=self.p,
            sku=self.p.sku, nombre=self.p.nombre, unidad="unidad", cantidad=Decimal("0.500"), precio_unitario=Decimal("30.00"),
            subtotal=Decimal("15.00"), presentacion=presentacion, presentacion_nombre=presentacion.nombre,
            cantidad_base=Decimal("6.000"), factor_conversion=Decimal("12.000000"), origen_stock="sin_lotes")
        self.p.unidad = "kg"
        with self.assertRaisesMessage(ValidationError, "primer movimiento o venta"):
            self.p.save()
        self.p.unidad = "unidad"
        movimiento = self.movimiento(presentacion=presentacion, presentacion_nombre=presentacion.nombre,
            cantidad_operacion=Decimal("-0.500"), factor_conversion=Decimal("12.000000"), unidad_operacion="unidad")
        VinculoMovimientoVenta.objects.create(negocio=self.a.negocio, detalle=detalle, movimiento=movimiento, operacion="venta")
        self.assertEqual(detalle.cantidad_base_efectiva, Decimal("6.000"))
        presentacion.factor = Decimal("6.000000")
        with self.assertRaises(ValidationError):
            presentacion.save()
        with self.assertRaises(IntegrityError), transaction.atomic():
            DetalleVenta.objects.filter(pk=detalle.pk).update(cantidad_base=Decimal("5.000"))
        with self.assertRaises(IntegrityError), transaction.atomic():
            DetalleVenta.objects.filter(pk=detalle.pk).update(origen_stock=None)

    def test_lote_fecha_saldo_e_identidad_del_tenant(self):
        lote = self.lote(fecha_vencimiento=date(2027, 1, 1))
        saldo = SaldoLote.objects.create(negocio=self.a.negocio, producto=self.p, lote=lote, cantidad=Decimal("5.000"))
        lote.fecha_vencimiento = date(2028, 1, 1)
        with self.assertRaises(ValidationError):
            lote.save()
        with self.assertRaises(ValidationError):
            SaldoLote.objects.create(negocio=self.b.negocio, producto=self.q, lote=lote)
        with self.assertRaises(IntegrityError), transaction.atomic():
            SaldoLote.objects.filter(pk=saldo.pk).update(cantidad=-1)
        self.p.control_lotes = False
        with self.assertRaises(ValidationError):
            self.p.save()

    def test_asignacion_salida_es_inmutable_y_concilia_su_saldo(self):
        lote = self.lote()
        movimiento = self.movimiento()
        asignacion = AsignacionMovimientoLote.objects.create(negocio=self.a.negocio, producto=self.p,
            movimiento=movimiento, lote=lote, codigo=lote.codigo, cantidad=Decimal("-6.000"),
            saldo_anterior=Decimal("10.000"), saldo_posterior=Decimal("4.000"))
        with self.assertRaises(ValidationError):
            asignacion.save()
        with self.assertRaises(ValidationError):
            asignacion.delete()
        with self.assertRaises(IntegrityError), transaction.atomic():
            AsignacionMovimientoLote.objects.filter(pk=asignacion.pk).update(saldo_posterior=Decimal("5.000"))

    def test_transicion_conserva_cantidad_fisica_y_tiene_auditoria_propia(self):
        existencia = self.p.existencias.get()
        lote = self.lote()
        registro = TransicionLotes.objects.create(negocio=self.a.negocio, producto=self.p, usuario=self.a.administrador,
            motivo="Transición de prueba", cantidad=0, version_anterior=0, version_posterior=1,
            control_vencimiento=False, clave_operacion=uuid4(), huella_solicitud="c" * 64)
        self.assertEqual(self.p.existencias.get().cantidad, existencia.cantidad)
        self.assertFalse(MovimientoInventario.objects.exists())
        self.assertEqual(registro.version_posterior, registro.version_anterior + 1)
        with self.assertRaises(ValidationError):
            registro.save()
        with self.assertRaises(ValidationError):
            AsignacionTransicionLote.objects.create(negocio=self.b.negocio, producto=self.q,
                transicion=registro, lote=lote, codigo=lote.codigo, cantidad=1)

    def test_storage_no_expone_url_y_nombre_original_no_controla_ruta(self):
        with TemporaryDirectory(prefix="gestion-f4-storage-") as temp, override_settings(DJANGO_PRIVATE_MEDIA_ROOT=temp):
            storage = AlmacenamientoPrivado()
            archivo = ArchivoProducto(negocio=self.a.negocio, producto=self.p)
            ruta = ruta_archivo_producto(archivo, "../../privado.exe")
            self.assertTrue(ruta.replace("\\", "/").startswith(f"objetos/{self.a.negocio.pk}/"))
            guardado = storage.save(ruta, ContentFile(b"archivo de prueba"))
            with storage.open(guardado) as contenido:
                self.assertEqual(contenido.read(), b"archivo de prueba")
            with self.assertRaises(NotImplementedError):
                storage.url(guardado)
            self.assertEqual(ArchivoProducto._meta.get_field("archivo").storage.location, temp)
