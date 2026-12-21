import re
from collections.abc import Mapping
from decimal import Decimal

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers
from django.utils.dateparse import parse_datetime
from django.utils.timezone import is_aware
from catalogo.models import Producto
from catalogo.unidades import CODIGOS_UNIDAD

from api.common.serializers import ProductoOpcionSerializer, UsuarioSerializer
from api.catalogo.categorias.serializers import TextoField
from inventario.models import AsignacionMovimientoLote, MovimientoInventario

from api.inventario.services import registrar_movimiento


CAMPO_NO_PERMITIDO = "Campo no permitido."
_PATRON_DECIMAL = re.compile(r"-?[0-9]+(?:\.[0-9]+)?\Z")


class EntradaEstrictaSerializer(serializers.Serializer):
    def to_internal_value(self, data):
        if isinstance(data, Mapping):
            desconocidos = [campo for campo in data if campo not in self.fields]
            if desconocidos:
                raise serializers.ValidationError({campo: [CAMPO_NO_PERMITIDO] for campo in desconocidos})
        return super().to_internal_value(data)


@extend_schema_field(serializers.CharField)
class CantidadSerializerField(serializers.Field):
    default_error_messages = {
        "invalid": "Envía una cadena decimal sin coma ni exponentes.",
        "precision": "La cantidad admite como máximo tres decimales.",
        "positive": "La cantidad debe ser positiva.",
    }

    def to_internal_value(self, data):
        if not isinstance(data, str) or not _PATRON_DECIMAL.fullmatch(data):
            self.fail("invalid")
        try:
            valor = Decimal(data)
        except Exception:
            self.fail("invalid")
        if not valor.is_finite() or -valor.as_tuple().exponent > 3:
            self.fail("precision")
        if valor <= 0:
            self.fail("positive")
        return valor

    def to_representation(self, value):
        return format(value, ".3f")


@extend_schema_field(serializers.CharField)
class StockObjetivoSerializerField(serializers.Field):
    default_error_messages = {
        "invalid": "Envía una cadena decimal sin coma ni exponentes.",
        "precision": "El stock objetivo admite como máximo tres decimales.",
        "negative": "El stock objetivo debe ser mayor o igual a cero.",
    }

    def to_internal_value(self, data):
        if not isinstance(data, str) or not _PATRON_DECIMAL.fullmatch(data):
            self.fail("invalid")
        try:
            valor = Decimal(data)
        except Exception:
            self.fail("invalid")
        if not valor.is_finite() or -valor.as_tuple().exponent > 3:
            self.fail("precision")
        if valor < 0:
            self.fail("negative")
        return valor

    def to_representation(self, value):
        return format(value, ".3f")


class AsignacionLoteSerializer(serializers.ModelSerializer):
    origen_asignacion_id = serializers.IntegerField(read_only=True, allow_null=True)
    cantidad = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=True)
    saldo_anterior = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=True)
    saldo_posterior = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=True)

    class Meta:
        model = AsignacionMovimientoLote
        fields = ["id", "lote_id", "codigo", "fecha_vencimiento", "cantidad", "saldo_anterior", "saldo_posterior",
                  "origen_asignacion_id", "devolucion_historica"]
        read_only_fields = fields


class MovimientoSerializer(serializers.ModelSerializer):
    producto = ProductoOpcionSerializer(read_only=True)
    presentacion_id = serializers.IntegerField(read_only=True, allow_null=True)
    cantidad_operacion = serializers.DecimalField(
        max_digits=14, decimal_places=3, coerce_to_string=True, read_only=True, allow_null=True)
    factor_conversion = serializers.DecimalField(
        max_digits=18, decimal_places=6, coerce_to_string=True, read_only=True, allow_null=True)
    lotes = AsignacionLoteSerializer(source="asignaciones_lote", many=True, read_only=True)
    usuario = UsuarioSerializer(read_only=True)
    cantidad = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=True)
    saldo_anterior = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=True)
    saldo_posterior = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=True)

    class Meta:
        model = MovimientoInventario
        fields = [
            "id", "negocio_id", "producto", "usuario", "tipo", "cantidad",
            "saldo_anterior", "saldo_posterior", "motivo", "clave_operacion", "creado_en",
            "presentacion_id", "presentacion_nombre", "unidad_operacion", "cantidad_operacion",
            "factor_conversion", "lotes",
        ]
        read_only_fields = fields


class EnteroJsonField(serializers.IntegerField):
    def to_internal_value(self, data):
        if type(data) is not int:
            raise serializers.ValidationError("Envía un entero JSON.")
        return super().to_internal_value(data)


class LoteMovimientoDocSerializer(serializers.Serializer):
    """Solo documenta el esquema; la validación con rutas `lotes.N.campo` vive en el servicio."""

    lote_id = serializers.IntegerField(required=False)
    codigo = serializers.CharField(required=False, max_length=100)
    fecha_vencimiento = serializers.DateField(required=False, allow_null=True)
    cantidad = serializers.CharField(required=False)
    stock_objetivo = serializers.CharField(required=False)


@extend_schema_field(LoteMovimientoDocSerializer(many=True))
class LotesField(serializers.ListField):
    """Entrega la lista cruda: así los errores conservan el índice de cada lote."""

    child = serializers.DictField()

    def to_internal_value(self, data):
        if not isinstance(data, list):
            self.fail("not_a_list", input_type=type(data).__name__)
        return list(data)


@extend_schema_field({"type": "string", "description": "Código de unidad: " + " | ".join(CODIGOS_UNIDAD)})
class UnidadField(serializers.ChoiceField):
    """Sin enum propio: evita colisiones de nombres en el esquema compartido."""

    def __init__(self, **kwargs):
        super().__init__(choices=CODIGOS_UNIDAD, **kwargs)


class AmpliacionF4SerializerMixin(serializers.Serializer):
    configuracion_version_esperada = EnteroJsonField(min_value=0, required=False)
    unidad_esperada = UnidadField(required=False)
    lotes = LotesField(required=False, max_length=100)


class RegistrarMovimientoSerializer(AmpliacionF4SerializerMixin, EntradaEstrictaSerializer):
    producto_id = EnteroJsonField(min_value=1)
    tipo = serializers.ChoiceField(choices=["entrada", "salida"])
    cantidad = CantidadSerializerField()
    motivo = TextoField(max_length=255)
    clave_operacion = serializers.UUIDField()
    version_esperada = EnteroJsonField(min_value=0, required=False)
    presentacion_id = EnteroJsonField(min_value=1, required=False, allow_null=True)
    unidad_operacion = UnidadField(required=False, allow_null=True)
    factor_esperado = serializers.RegexField(r"^[0-9]+(?:\.[0-9]{1,6})?\Z", required=False)

    def create(self, validated_data):
        return registrar_movimiento(
            self.context["contexto_negocio"],
            **validated_data,
        )

    def to_representation(self, instance):
        return MovimientoSerializer(instance, context=self.context).data


class RegistrarAjusteSerializer(AmpliacionF4SerializerMixin, EntradaEstrictaSerializer):
    producto_id = EnteroJsonField(min_value=1)
    stock_objetivo = StockObjetivoSerializerField()
    version_esperada = EnteroJsonField(min_value=0)
    motivo = TextoField(max_length=255)
    clave_operacion = serializers.UUIDField()

    def create(self, validated_data):
        return registrar_movimiento(
            self.context["contexto_negocio"], tipo="ajuste", **validated_data,
        )

    def to_representation(self, instance):
        return MovimientoSerializer(instance, context=self.context).data


class FechaConZonaField(serializers.DateTimeField):
    def to_internal_value(self, data):
        try:
            fecha = parse_datetime(data) if isinstance(data, str) and "T" in data.upper() else None
        except ValueError:
            fecha = None
        if fecha is None or not is_aware(fecha):
            raise serializers.ValidationError("Envía una fecha ISO 8601 con hora y zona horaria.")
        return super().to_internal_value(data)


class FiltrosMovimientoSerializer(serializers.Serializer):
    producto_id = serializers.RegexField(r"^[1-9][0-9]{0,15}$", required=False)
    tipo = serializers.ChoiceField(choices=["entrada", "salida", "ajuste"], required=False)
    search = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    desde = FechaConZonaField(required=False)
    hasta = FechaConZonaField(required=False)

    def __init__(self, *args, query_params=None, **kwargs):
        self.query_params = query_params
        super().__init__(*args, **kwargs)

    def to_internal_value(self, data):
        permitidos = set(self.fields) | {"page", "page_size"}
        errores = {}
        for clave in self.query_params.keys():
            if clave not in permitidos:
                errores[clave] = ["Parámetro no permitido."]
            elif len(self.query_params.getlist(clave)) > 1:
                errores[clave] = ["Parámetro repetido."]
        if errores:
            raise serializers.ValidationError(errores)
        return super().to_internal_value(data)

    def validate(self, attrs):
        desde = attrs.get("desde")
        hasta = attrs.get("hasta")
        if desde is not None and hasta is not None and desde >= hasta:
            raise serializers.ValidationError({"hasta": ["Debe ser posterior a desde."]})
        if "search" in attrs:
            attrs["search"] = attrs["search"].strip()
        return attrs

    def validate_producto_id(self, value):
        negocio_id = self.context["contexto_negocio"].negocio.pk
        producto_id = int(value)
        if not Producto.objects.filter(pk=producto_id, negocio_id=negocio_id).exists():
            raise serializers.ValidationError("Producto no disponible en el negocio.")
        return producto_id
