import re
from decimal import Decimal

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers
from rest_framework.exceptions import ValidationError as ApiValidationError

from api.common.serializers import ProductoOpcionSerializer

from api.catalogo.categorias.serializers import (
    BooleanoField,
    EntradaEstrictaSerializer,
    FiltrosSerializer,
    TextoField,
)
from catalogo.codigos import normalizar_codigo
from catalogo.models import PATRON_SKU, Categoria, Fabricante, Marca, Producto
from catalogo.validacion import MAX_ENTERO_SEGURO

from .services import actualizar_producto, crear_producto

_PATRON_DECIMAL = re.compile(r"-?[0-9]+(?:\.[0-9]+)?")
_PATRON_SKU = re.compile(PATRON_SKU)


class IdField(serializers.IntegerField):
    """ID entero JSON positivo; no acepta cadenas, booleanos ni decimales."""

    def __init__(self, **kwargs):
        kwargs.setdefault("min_value", 1)
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        if type(data) is not int:
            raise serializers.ValidationError("Usa un ID entero positivo.")
        if data > MAX_ENTERO_SEGURO:
            raise serializers.ValidationError("El ID está fuera de rango.")
        return super().to_internal_value(data)


class DecimalTextoField(serializers.CharField):
    """Cadena decimal exacta: sin números JSON, coma, exponentes ni redondeo silencioso."""

    def __init__(self, *, escala, precision, **kwargs):
        self.escala, self.precision = escala, precision
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        if not isinstance(data, str) or not _PATRON_DECIMAL.fullmatch(data):
            raise serializers.ValidationError("Usa una cadena decimal sin coma ni exponentes.")
        valor = Decimal(data)
        if -valor.as_tuple().exponent > self.escala:
            raise serializers.ValidationError("Se excedió la precisión decimal permitida.")
        if valor < 0:
            raise serializers.ValidationError("El valor no puede ser negativo.")
        # Validar el rango antes de cuantizar: un entero enorme no debe lanzar InvalidOperation.
        if valor >= Decimal(10) ** (self.precision - self.escala):
            raise serializers.ValidationError("El valor está fuera de rango.")
        return valor.quantize(Decimal(1).scaleb(-self.escala))

    def to_representation(self, value):
        return f"{value:.{self.escala}f}"


class SkuField(TextoField):
    def __init__(self, **kwargs):
        super().__init__(max_length=50, **kwargs)

    def to_internal_value(self, data):
        sku = super().to_internal_value(data).upper()
        if not _PATRON_SKU.fullmatch(sku):
            raise serializers.ValidationError("Usa letras, números, punto, guion o guion bajo, iniciando con letra o número.")
        return sku


class UnidadField(serializers.ChoiceField):
    def __init__(self, **kwargs):
        super().__init__(choices=Producto.Unidad.choices, **kwargs)

    def to_internal_value(self, data):
        if not isinstance(data, str):
            raise serializers.ValidationError("Selecciona una unidad válida.")
        return super().to_internal_value(data)


def _precio(**kwargs):
    return DecimalTextoField(escala=2, precision=12, help_text="Cadena decimal con hasta 2 decimales.", **kwargs)


def _minimo(**kwargs):
    return DecimalTextoField(escala=3, precision=14, help_text="Cadena decimal con hasta 3 decimales.", **kwargs)


@extend_schema_field({"type": "string", "nullable": True, "maxLength": 100})
class CodigoBarrasField(serializers.Field):
    """Texto 1–100 o null; conserva ceros iniciales y mayúsculas/minúsculas. null archiva la reserva."""

    def __init__(self, **kwargs):
        kwargs.setdefault("allow_null", True)
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        try:
            return normalizar_codigo(data, campo="valor")
        except ApiValidationError as error:
            raise serializers.ValidationError(error.detail["valor"]) from error

    def to_representation(self, value):
        return value


class ReferenciaField(IdField):
    """ID de marca o fabricante, o null para quitarla."""

    def __init__(self, **kwargs):
        kwargs.setdefault("allow_null", True)
        super().__init__(**kwargs)


@extend_schema_field({
    "type": "array", "maxItems": 50,
    "items": {
        "type": "object", "required": ["atributo_id", "valor"], "additionalProperties": False,
        "properties": {
            "atributo_id": {"type": "integer", "minimum": 1},
            "valor": {"oneOf": [{"type": "string"}, {"type": "boolean"}], "nullable": True,
                      "description": "Texto, decimal como cadena, booleano o código de opción; null archiva."},
        },
    },
})
class AtributosEntradaField(serializers.Field):
    """Lista estricta `[{atributo_id, valor}]`; el tipo de `valor` se valida contra la definición en el servicio."""

    def to_internal_value(self, data):
        if not isinstance(data, list):
            raise serializers.ValidationError("Envía una lista de atributos.")
        if len(data) > 50:
            raise serializers.ValidationError("Incluye como máximo 50 atributos.")
        errores, entradas = {}, []
        for i, entrada in enumerate(data):
            if not isinstance(entrada, dict):
                errores[str(i)] = ["Envía un objeto con atributo_id y valor."]
                continue
            for extra in sorted(set(entrada) - {"atributo_id", "valor"}):
                errores[f"{i}.{extra}"] = ["Campo no permitido."]
            atributo_id = entrada.get("atributo_id")
            if type(atributo_id) is not int or not 0 < atributo_id <= MAX_ENTERO_SEGURO:
                errores[f"{i}.atributo_id"] = ["Usa un ID entero positivo."]
            if "valor" not in entrada:
                errores[f"{i}.valor"] = ["Este campo es requerido."]
            elif entrada["valor"] is not None and not isinstance(entrada["valor"], (str, bool)):
                errores[f"{i}.valor"] = ["Envía texto, booleano o null; los decimales van como cadena."]
            entradas.append({"atributo_id": atributo_id, "valor": entrada.get("valor")})
        if errores:
            raise serializers.ValidationError(errores)
        return entradas

    def to_representation(self, value):
        return value


class ValorAtributoSerializer(serializers.Serializer):
    atributo_id = serializers.IntegerField()
    codigo = serializers.CharField(source="atributo.codigo")
    etiqueta = serializers.CharField(source="atributo.etiqueta")
    tipo = serializers.CharField()
    valor = serializers.SerializerMethodField()
    opcion_etiqueta = serializers.CharField()

    @extend_schema_field({"oneOf": [{"type": "string"}, {"type": "boolean"}],
                          "description": "Decimal como cadena con 6 decimales."})
    def get_valor(self, valor):
        from .valores import representar
        return representar(valor)


def _valores(producto):
    valores = getattr(producto, "valores_prefetch", None)
    if valores is None:
        valores = list(producto.valores_atributo.select_related("atributo").order_by("atributo_id"))
    return valores


def _vigente(producto, valor):
    return valor.activo and valor.atributo.activo and valor.atributo.categoria_id == producto.categoria_id


class ProductoSerializer(serializers.ModelSerializer):
    negocio_id = serializers.IntegerField(read_only=True)
    categoria_id = serializers.IntegerField(read_only=True)
    categoria_nombre = serializers.CharField(source="categoria.nombre", read_only=True)
    precio_venta = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    stock_minimo = serializers.DecimalField(max_digits=14, decimal_places=3, read_only=True)
    marca_id = serializers.IntegerField(read_only=True, allow_null=True)
    marca_nombre = serializers.CharField(source="marca.nombre", read_only=True, allow_null=True, default=None)
    fabricante_id = serializers.IntegerField(read_only=True, allow_null=True)
    fabricante_nombre = serializers.CharField(source="fabricante.nombre", read_only=True, allow_null=True,
                                              default=None)
    codigo_barras = serializers.SerializerMethodField()
    atributos = serializers.SerializerMethodField()
    atributos_archivados = serializers.SerializerMethodField()
    atributos_faltantes = serializers.SerializerMethodField()

    class Meta:
        model = Producto
        fields = [
            "id", "negocio_id", "categoria_id", "categoria_nombre", "sku", "nombre", "descripcion",
            "unidad", "precio_venta", "stock_minimo", "activo", "marca_id", "marca_nombre", "fabricante_id",
            "fabricante_nombre", "control_lotes", "control_vencimiento", "codigo_barras", "atributos",
            "atributos_archivados", "atributos_faltantes",
        ]
        read_only_fields = fields

    @extend_schema_field({"type": "string", "nullable": True})
    def get_codigo_barras(self, producto):
        reservas = getattr(producto, "codigos_base", None)
        if reservas is None:
            reservas = list(producto.codigos_barras.filter(activo=True, presentacion=None))
        return reservas[0].codigo if reservas else None

    @extend_schema_field(ValorAtributoSerializer(many=True))
    def get_atributos(self, producto):
        return ValorAtributoSerializer([v for v in _valores(producto) if _vigente(producto, v)], many=True).data

    @extend_schema_field(ValorAtributoSerializer(many=True))
    def get_atributos_archivados(self, producto):
        """Valores archivados o de definiciones inactivas/otra categoría: se conservan, nunca se borran."""
        return ValorAtributoSerializer([v for v in _valores(producto) if not _vigente(producto, v)], many=True).data

    @extend_schema_field({"type": "array", "items": {"type": "string"},
                          "description": "Códigos obligatorios activos sin valor (definidos después del producto)."})
    def get_atributos_faltantes(self, producto):
        from .valores import faltantes
        definiciones = getattr(producto.categoria, "obligatorios", None)
        if definiciones is None:
            definiciones = list(producto.categoria.atributos.filter(activo=True, obligatorio=True))
        return faltantes(producto, definiciones, [v for v in _valores(producto) if _vigente(producto, v)])


class EntradaProductoSerializer(EntradaEstrictaSerializer):
    def validate(self, attrs):
        unidad = attrs.get("unidad", getattr(self.instance, "unidad", None))
        minimo = attrs.get("stock_minimo")
        if unidad == Producto.Unidad.UNIDAD and minimo is not None and minimo != minimo.to_integral_value():
            raise serializers.ValidationError({"stock_minimo": ["Esta unidad requiere cantidades enteras."]})
        return attrs

    def to_representation(self, instance):
        from .selectors import con_lectura
        instance = con_lectura(Producto.objects.filter(pk=instance.pk)).get()
        return ProductoSerializer(instance, context=self.context).data


class CrearProductoSerializer(EntradaProductoSerializer):
    categoria_id = IdField()
    sku = SkuField()
    nombre = TextoField(max_length=150)
    descripcion = TextoField(max_length=500, required=False, allow_blank=True, default="")
    unidad = UnidadField()
    precio_venta = _precio()
    stock_minimo = _minimo(required=False)
    marca_id = ReferenciaField(required=False)
    fabricante_id = ReferenciaField(required=False)
    control_lotes = BooleanoField(required=False, default=False)
    control_vencimiento = BooleanoField(required=False, default=False)
    codigo_barras = CodigoBarrasField(required=False)
    atributos = AtributosEntradaField(required=False)

    def create(self, validated_data):
        return crear_producto(self.context["contexto_negocio"], **validated_data)


class ActualizarProductoSerializer(EntradaProductoSerializer):
    categoria_id = IdField(required=False)
    sku = SkuField(required=False)
    nombre = TextoField(max_length=150, required=False)
    descripcion = TextoField(max_length=500, required=False, allow_blank=True)
    unidad = UnidadField(required=False)
    precio_venta = _precio(required=False)
    stock_minimo = _minimo(required=False)
    activo = BooleanoField(required=False)
    marca_id = ReferenciaField(required=False)
    fabricante_id = ReferenciaField(required=False)
    codigo_barras = CodigoBarrasField(required=False)
    atributos = AtributosEntradaField(required=False)
    archivar_atributos_anteriores = BooleanoField(
        required=False, help_text="Obligatorio en true al cambiar de categoría con valores activos: los archiva.")

    def update(self, instance, validated_data):
        return actualizar_producto(self.context["contexto_negocio"], instance.pk, validated_data)


class FiltrosProductosSerializer(FiltrosSerializer):
    categoria_id = serializers.RegexField(
        r"^[1-9][0-9]{0,15}$", required=False, error_messages={"invalid": "Usa un ID positivo."},
    )
    activo = serializers.ChoiceField(
        choices=["true", "false"], required=False, error_messages={"invalid_choice": "Usa true o false."},
    )

    marca_id = serializers.RegexField(
        r"^[1-9][0-9]{0,15}$", required=False, error_messages={"invalid": "Usa un ID positivo."},
    )
    fabricante_id = serializers.RegexField(
        r"^[1-9][0-9]{0,15}$", required=False, error_messages={"invalid": "Usa un ID positivo."},
    )
    control_lotes = serializers.ChoiceField(
        choices=["true", "false"], required=False, error_messages={"invalid_choice": "Usa true o false."},
    )
    control_vencimiento = serializers.ChoiceField(
        choices=["true", "false"], required=False, error_messages={"invalid_choice": "Usa true o false."},
    )
    codigo_barras = serializers.CharField(required=False, max_length=100, trim_whitespace=True)

    def validate_activo(self, valor):
        return valor == "true"

    def validate_control_lotes(self, valor):
        return valor == "true"

    def validate_control_vencimiento(self, valor):
        return valor == "true"

    def _referencia(self, modelo, valor):
        contexto = self.context["contexto_negocio"]
        if not modelo.objects.filter(negocio_id=contexto.negocio.pk, pk=int(valor)).exists():
            raise serializers.ValidationError("Referencia no disponible.")
        return int(valor)

    def validate_marca_id(self, valor):
        return self._referencia(Marca, valor)

    def validate_fabricante_id(self, valor):
        return self._referencia(Fabricante, valor)

    def validate_categoria_id(self, valor):
        contexto = self.context["contexto_negocio"]
        categoria_id = int(valor)
        # Una categoría ajena o inexistente se rechaza en el filtro sin revelar si existe.
        if not Categoria.objects.filter(negocio_id=contexto.negocio.pk, pk=categoria_id).exists():
            raise serializers.ValidationError("Categoría no disponible.")
        return categoria_id


class PresentacionOperacionSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    nombre = serializers.CharField(read_only=True)
    factor = serializers.DecimalField(max_digits=18, decimal_places=6, read_only=True)
    codigo_barras = serializers.CharField(source="codigo_operacion", read_only=True, allow_null=True)


class SaldoOperacionSerializer(serializers.Serializer):
    cantidad = serializers.DecimalField(max_digits=14, decimal_places=3, read_only=True,
                                        help_text="Stock físico en unidad base.")
    vendible = serializers.DecimalField(max_digits=14, decimal_places=3, read_only=True,
                                        help_text="Físico menos lotes vencidos o sin fecha cuando exige vencimiento.")
    no_vendible = serializers.DecimalField(max_digits=14, decimal_places=3, read_only=True)
    version = serializers.IntegerField(read_only=True, help_text="Versión de la existencia para ajustes.")


class ProductoOperacionSerializer(serializers.Serializer):
    """Lo necesario para registrar una entrada, salida o ajuste; sin precios, archivos ni atributos."""

    id = serializers.IntegerField(read_only=True)
    negocio_id = serializers.IntegerField(read_only=True)
    sku = serializers.CharField(read_only=True)
    nombre = serializers.CharField(read_only=True)
    unidad = serializers.CharField(read_only=True)
    control_lotes = serializers.BooleanField(read_only=True)
    control_vencimiento = serializers.BooleanField(read_only=True)
    codigo_barras = serializers.CharField(source="codigo_operacion", read_only=True, allow_null=True)
    configuracion_version = serializers.SerializerMethodField()
    unidades_operacion = serializers.ListField(child=serializers.CharField(), read_only=True)
    presentaciones = PresentacionOperacionSerializer(source="presentaciones_operacion", many=True, read_only=True)
    existencia = serializers.SerializerMethodField()

    def get_configuracion_version(self, producto) -> int:
        return producto.configuracion.version if producto.configuracion else 0

    @extend_schema_field(SaldoOperacionSerializer)
    def get_existencia(self, producto):
        # Físico: la existencia (igual que existencias/); vendible: lotes no vencidos o el físico sin lotes.
        disponibilidad, existencia = producto.disponibilidad, producto.existencia_operacion
        cantidad = existencia.cantidad if existencia else disponibilidad["fisica"]
        vendible = min(disponibilidad["vendible"], cantidad)
        return SaldoOperacionSerializer({
            "cantidad": cantidad, "vendible": vendible, "no_vendible": cantidad - vendible,
            "version": existencia.version if existencia else 0,
        }).data
