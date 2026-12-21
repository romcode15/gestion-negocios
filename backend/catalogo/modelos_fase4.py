"""Esquema compartido F4; las API y reglas de autorización se desarrollan por módulo."""
import re
from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import RegexValidator
from django.db import models
from django.db.models import Q
from django.db.models.functions import Lower, Trim

from .almacenamiento import AlmacenamientoPrivado, ruta_archivo_producto
from .models import Categoria, ModeloDeNegocio, Producto
from .unidades import CODIGOS_UNIDAD, unidades_iniciales
from .validacion import (
    CODIGO_ATRIBUTO, HUELLA_VALIDA, MAX_ENTERO_SEGURO, conservar_identidad,
    relacion_del_negocio, texto_limpio,
)


TIPOS_ATRIBUTO = ("texto", "decimal", "booleano", "seleccion")
CAPACIDADES = ("marcas", "fabricantes", "atributos", "presentaciones", "codigos_barras", "imagenes", "documentos", "lotes", "vencimientos")


class ConfiguracionProductos(ModeloDeNegocio):
    negocio = models.OneToOneField("negocios.Negocio", on_delete=models.PROTECT, related_name="configuracion_productos")
    version = models.BigIntegerField(default=0)
    unidades_habilitadas = models.JSONField(default=unidades_iniciales)
    marcas = models.BooleanField(default=False)
    fabricantes = models.BooleanField(default=False)
    atributos = models.BooleanField(default=False)
    presentaciones = models.BooleanField(default=False)
    codigos_barras = models.BooleanField(default=False)
    imagenes = models.BooleanField(default=False)
    documentos = models.BooleanField(default=False)
    lotes = models.BooleanField(default=False)
    vencimientos = models.BooleanField(default=False)
    dias_alerta_vencimiento = models.PositiveSmallIntegerField(default=30)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(version__gte=0, version__lte=MAX_ENTERO_SEGURO), name="config_producto_version_valida"),
            models.CheckConstraint(condition=Q(dias_alerta_vencimiento__lte=365), name="config_producto_alerta_valida"),
            models.CheckConstraint(condition=Q(lotes=True) | Q(vencimientos=False), name="config_vencimientos_exigen_lotes"),
            models.CheckConstraint(condition=Q(unidades_habilitadas__contained_by=list(CODIGOS_UNIDAD)) & ~Q(unidades_habilitadas=[]), name="config_producto_unidades_validas"),
        ]

    def clean(self):
        super().clean()
        unidades = self.unidades_habilitadas
        if not isinstance(unidades, list) or not unidades or any(type(u) is not str or u not in CODIGOS_UNIDAD for u in unidades):
            raise ValidationError({"unidades_habilitadas": "Usa una lista no vacía de unidades disponibles."})
        if len(unidades) != len(set(unidades)):
            raise ValidationError({"unidades_habilitadas": "No repitas unidades."})
        usadas = set(Producto.objects.filter(negocio_id=self.negocio_id).values_list("unidad", flat=True))
        if usadas - set(unidades):
            raise ValidationError({"unidades_habilitadas": "Conserva las unidades de productos existentes, incluidos inactivos."})
        if not self.lotes and Producto.objects.filter(negocio_id=self.negocio_id, control_lotes=True).exists():
            raise ValidationError({"lotes": "Hay productos que conservan control de lotes."})
        if not self.vencimientos and Producto.objects.filter(negocio_id=self.negocio_id, control_vencimiento=True).exists():
            raise ValidationError({"vencimientos": "Hay productos que conservan control de vencimiento."})


class CatalogoNombrado(ModeloDeNegocio):
    nombre = models.CharField(max_length=150)
    activo = models.BooleanField(default=True)

    class Meta:
        abstract = True
        ordering = ["id"]

    def clean_fields(self, exclude=None):
        self.nombre = texto_limpio(self.nombre)
        super().clean_fields(exclude=exclude)


class Marca(CatalogoNombrado):
    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="marcas")

    class Meta(CatalogoNombrado.Meta):
        abstract = False
        constraints = [models.UniqueConstraint("negocio", Lower(Trim("nombre")), name="marca_nombre_unico_normalizado")]


class Fabricante(CatalogoNombrado):
    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="fabricantes")

    class Meta(CatalogoNombrado.Meta):
        abstract = False
        constraints = [models.UniqueConstraint("negocio", Lower(Trim("nombre")), name="fabricante_nombre_unico_normalizado")]


class AtributoCategoria(ModeloDeNegocio):
    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="atributos_categoria")
    categoria = models.ForeignKey(Categoria, on_delete=models.PROTECT, related_name="atributos")
    codigo = models.CharField(max_length=50, validators=[RegexValidator(CODIGO_ATRIBUTO)])
    etiqueta = models.CharField(max_length=100)
    tipo = models.CharField(max_length=10, choices=[(t, t) for t in TIPOS_ATRIBUTO])
    obligatorio = models.BooleanField(default=False)
    activo = models.BooleanField(default=True)
    opciones = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["categoria", "codigo"], name="atributo_codigo_unico_categoria"),
            models.CheckConstraint(condition=Q(codigo__regex=CODIGO_ATRIBUTO), name="atributo_codigo_valido"),
            models.CheckConstraint(condition=Q(tipo__in=TIPOS_ATRIBUTO), name="atributo_tipo_valido"),
            models.CheckConstraint(condition=Q(tipo="seleccion") | Q(opciones=[]), name="atributo_opciones_solo_seleccion"),
        ]

    def clean_fields(self, exclude=None):
        self.codigo, self.etiqueta = texto_limpio(self.codigo), texto_limpio(self.etiqueta)
        super().clean_fields(exclude=exclude)

    def clean(self):
        super().clean()
        relacion_del_negocio(self, Categoria, "categoria")
        conservar_identidad(self, "categoria_id")
        if not isinstance(self.opciones, list):
            raise ValidationError({"opciones": "Usa una lista de opciones."})
        if self.tipo == "seleccion":
            codigos = set()
            for opcion in self.opciones:
                if not isinstance(opcion, dict) or set(opcion) != {"codigo", "etiqueta", "activo"}:
                    raise ValidationError({"opciones": "Cada opción requiere codigo, etiqueta y activo."})
                codigo, etiqueta = opcion["codigo"], opcion["etiqueta"]
                if not isinstance(codigo, str) or not re.fullmatch(CODIGO_ATRIBUTO, codigo) or codigo in codigos:
                    raise ValidationError({"opciones": "Usa códigos válidos, únicos y estables."})
                if not isinstance(etiqueta, str) or not 1 <= len(texto_limpio(etiqueta)) <= 100 or type(opcion["activo"]) is not bool:
                    raise ValidationError({"opciones": "Etiqueta o estado de opción inválido."})
                codigos.add(codigo)
            if not 1 <= len(codigos) <= 50 or not any(o["activo"] for o in self.opciones):
                raise ValidationError({"opciones": "Incluye 1–50 opciones y al menos una activa."})
        if self.pk:
            anterior = type(self).objects.filter(pk=self.pk).values("codigo", "tipo", "opciones").first()
            if anterior and self.valores.exists():
                if any(getattr(self, c) != anterior[c] for c in ("codigo", "tipo")):
                    raise ValidationError({"tipo": "Código y tipo usados no se pueden cambiar."})
                usados = set(self.valores.exclude(valor_opcion=None).values_list("valor_opcion", flat=True))
                if usados - {o["codigo"] for o in self.opciones}:
                    raise ValidationError({"opciones": "Desactiva las opciones usadas en lugar de quitarlas."})
        if self.activo and type(self).objects.filter(categoria_id=self.categoria_id, activo=True).exclude(pk=self.pk).count() >= 50:
            raise ValidationError({"activo": "La categoría admite hasta 50 atributos activos."})


class ValorAtributo(ModeloDeNegocio):
    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="valores_atributo")
    producto = models.ForeignKey(Producto, on_delete=models.PROTECT, related_name="valores_atributo")
    atributo = models.ForeignKey(AtributoCategoria, on_delete=models.PROTECT, related_name="valores")
    tipo = models.CharField(max_length=10, choices=[(t, t) for t in TIPOS_ATRIBUTO])
    etiqueta = models.CharField(max_length=100)
    valor_texto = models.CharField(max_length=255, null=True, blank=True)
    valor_decimal = models.DecimalField(max_digits=18, decimal_places=6, null=True, blank=True)
    valor_booleano = models.BooleanField(null=True, blank=True)
    valor_opcion = models.CharField(max_length=50, null=True, blank=True)
    opcion_etiqueta = models.CharField(max_length=100, blank=True, default="")
    activo = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["producto", "atributo"], name="valor_unico_producto_atributo"),
            models.CheckConstraint(condition=(
                Q(tipo="texto", valor_texto__isnull=False, valor_decimal__isnull=True, valor_booleano__isnull=True, valor_opcion__isnull=True)
                | Q(tipo="decimal", valor_texto__isnull=True, valor_decimal__isnull=False, valor_booleano__isnull=True, valor_opcion__isnull=True)
                | Q(tipo="booleano", valor_texto__isnull=True, valor_decimal__isnull=True, valor_booleano__isnull=False, valor_opcion__isnull=True)
                | Q(tipo="seleccion", valor_texto__isnull=True, valor_decimal__isnull=True, valor_booleano__isnull=True, valor_opcion__isnull=False)
            ), name="valor_atributo_tipo_y_columna"),
        ]

    def clean(self):
        super().clean()
        producto = relacion_del_negocio(self, Producto, "producto")
        atributo = relacion_del_negocio(self, AtributoCategoria, "atributo")
        conservar_identidad(self, "producto_id", "atributo_id")
        if atributo and (self.tipo != atributo["tipo"] or (self.activo and producto and producto["categoria_id"] != atributo["categoria_id"])):
            raise ValidationError({"atributo": "Tipo o categoría no corresponde al atributo del producto."})
        if self.valor_texto is not None and not texto_limpio(self.valor_texto):
            raise ValidationError({"valor_texto": "No se permite un valor vacío."})
        if self.tipo == "seleccion" and atributo:
            opciones = {o["codigo"]: o for o in atributo["opciones"]}
            anterior = type(self).objects.filter(pk=self.pk).values_list("valor_opcion", flat=True).first() if self.pk else None
            if self.valor_opcion not in opciones or (not opciones[self.valor_opcion]["activo"] and self.valor_opcion != anterior):
                raise ValidationError({"valor_opcion": "Selecciona una opción activa válida."})


class Presentacion(ModeloDeNegocio):
    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="presentaciones")
    producto = models.ForeignKey(Producto, on_delete=models.PROTECT, related_name="presentaciones")
    nombre = models.CharField(max_length=100)
    factor = models.DecimalField(max_digits=18, decimal_places=6)
    precio_venta = models.DecimalField(max_digits=12, decimal_places=2)
    activo = models.BooleanField(default=True)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint("producto", Lower(Trim("nombre")), name="presentacion_nombre_unico_producto"),
            models.CheckConstraint(condition=Q(factor__gt=0), name="presentacion_factor_positivo"),
            models.CheckConstraint(condition=Q(precio_venta__gte=0), name="presentacion_precio_no_negativo"),
        ]

    def clean_fields(self, exclude=None):
        self.nombre = texto_limpio(self.nombre)
        super().clean_fields(exclude=exclude)

    def clean(self):
        super().clean()
        relacion_del_negocio(self, Producto, "producto")
        conservar_identidad(self, "producto_id")
        if self.pk and (self.movimientos.exists() or self.detalles_venta.exists()):
            anterior = type(self).objects.get(pk=self.pk)
            if self.factor != anterior.factor:
                raise ValidationError({"factor": "Una presentación utilizada conserva su factor."})
        if self.activo and type(self).objects.filter(producto_id=self.producto_id, activo=True).exclude(pk=self.pk).count() >= 20:
            raise ValidationError({"activo": "El producto admite hasta 20 presentaciones activas."})


class CodigoBarras(ModeloDeNegocio):
    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="codigos_barras")
    producto = models.ForeignKey(Producto, on_delete=models.PROTECT, related_name="codigos_barras")
    presentacion = models.ForeignKey(Presentacion, on_delete=models.PROTECT, null=True, blank=True, related_name="codigos_barras")
    codigo = models.CharField(max_length=100)
    activo = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["negocio", "codigo"], name="codigo_barras_reservado_negocio"),
            models.UniqueConstraint(fields=["producto"], condition=Q(activo=True, presentacion__isnull=True), name="codigo_base_activo_unico"),
            models.UniqueConstraint(fields=["presentacion"], condition=Q(activo=True, presentacion__isnull=False), name="codigo_presentacion_activo_unico"),
        ]

    def clean_fields(self, exclude=None):
        self.codigo = texto_limpio(self.codigo)
        super().clean_fields(exclude=exclude)

    def clean(self):
        super().clean()
        relacion_del_negocio(self, Producto, "producto")
        relacion_del_negocio(self, Presentacion, "presentacion", producto_id=self.producto_id)
        conservar_identidad(self, "producto_id", "presentacion_id", "codigo")


class ArchivoProducto(ModeloDeNegocio):
    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="archivos_producto")
    producto = models.ForeignKey(Producto, on_delete=models.PROTECT, related_name="archivos")
    archivo = models.FileField(storage=AlmacenamientoPrivado(), upload_to=ruta_archivo_producto, max_length=250)
    nombre_original = models.CharField(max_length=150)
    tipo = models.CharField(max_length=10, choices=[("imagen", "Imagen"), ("documento", "Documento")])
    mime = models.CharField(max_length=40)
    tamano = models.PositiveIntegerField()
    sha256 = models.CharField(max_length=64, validators=[RegexValidator(HUELLA_VALIDA)])
    activo = models.BooleanField(default=True)
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="archivos_producto")
    clave_operacion = models.UUIDField()
    huella_solicitud = models.CharField(max_length=64, validators=[RegexValidator(HUELLA_VALIDA)], editable=False)
    creado_en = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["negocio", "clave_operacion"], name="archivo_clave_unica_negocio"),
            models.CheckConstraint(condition=Q(sha256__regex=HUELLA_VALIDA, huella_solicitud__regex=HUELLA_VALIDA), name="archivo_hashes_validos"),
            models.CheckConstraint(condition=Q(tamano__gt=0) & (
                Q(tipo="imagen", tamano__lte=5 * 1024 * 1024, mime__in=["image/jpeg", "image/png", "image/webp"])
                | Q(tipo="documento", tamano__lte=10 * 1024 * 1024, mime="application/pdf")
            ), name="archivo_tipo_mime_tamano_validos"),
        ]

    def clean_fields(self, exclude=None):
        self.nombre_original = texto_limpio(self.nombre_original)
        if isinstance(self.nombre_original, str) and any(c in self.nombre_original for c in ("/", "\\")):
            raise ValidationError({"nombre_original": "No incluyas rutas en el nombre."})
        super().clean_fields(exclude=exclude)

    def clean(self):
        super().clean()
        relacion_del_negocio(self, Producto, "producto")
        conservar_identidad(self, "producto_id", "archivo", "nombre_original", "tipo", "mime", "tamano", "sha256", "usuario_id", "clave_operacion", "huella_solicitud")
        from accesos.relaciones import pertenece_al_local
        if self.usuario_id and not pertenece_al_local(self.usuario_id, self.negocio_id, historico=not self._state.adding):
            raise ValidationError({"usuario": "La cuenta debe pertenecer al negocio."})
        if self.activo and type(self).objects.filter(producto_id=self.producto_id, tipo=self.tipo, activo=True).exclude(pk=self.pk).count() >= 5:
            raise ValidationError({"activo": "El producto admite cinco archivos activos de cada tipo."})
