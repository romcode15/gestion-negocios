
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from api.catalogo.categorias.serializers import BooleanoField, EntradaEstrictaSerializer, FiltrosSerializer, TextoField
from api.catalogo.productos.serializers import CodigoBarrasField, DecimalTextoField
from catalogo.models import Presentacion

from .services import actualizar_presentacion, crear_presentacion


class FactorField(DecimalTextoField):
    """Cadena decimal 18/6 estrictamente positiva."""

    def __init__(self, **kwargs):
        super().__init__(escala=6, precision=18, help_text="Cadena decimal > 0, hasta 6 decimales, respecto de la unidad base.",
                         **kwargs)

    def to_internal_value(self, data):
        valor = super().to_internal_value(data)
        if valor <= 0:
            raise serializers.ValidationError("El factor debe ser mayor que cero.")
        return valor


def _codigo_activo(presentacion):
    reservas = getattr(presentacion, "codigos_activos", None)
    if reservas is None:
        reservas = list(presentacion.codigos_barras.filter(activo=True))
    return reservas[0].codigo if reservas else None


class PresentacionSerializer(serializers.ModelSerializer):
    negocio_id = serializers.IntegerField(read_only=True)
    producto_id = serializers.IntegerField(read_only=True)
    factor = serializers.DecimalField(max_digits=18, decimal_places=6, read_only=True)
    precio_venta = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    codigo_barras = serializers.SerializerMethodField()

    class Meta:
        model = Presentacion
        fields = ["id", "negocio_id", "producto_id", "nombre", "factor", "precio_venta", "codigo_barras", "activo"]
        read_only_fields = fields

    @extend_schema_field({"type": "string", "nullable": True})
    def get_codigo_barras(self, presentacion):
        return _codigo_activo(presentacion)


class EntradaPresentacionSerializer(EntradaEstrictaSerializer):
    def to_representation(self, instance):
        return PresentacionSerializer(instance, context=self.context).data


class CrearPresentacionSerializer(EntradaPresentacionSerializer):
    nombre = TextoField(max_length=100)
    factor = FactorField()
    precio_venta = DecimalTextoField(escala=2, precision=12, help_text="Precio explícito de la presentación.")
    codigo_barras = CodigoBarrasField(required=False)

    def create(self, validated_data):
        return crear_presentacion(self.context["contexto_negocio"], self.context["producto_id"], validated_data)


class ActualizarPresentacionSerializer(EntradaPresentacionSerializer):
    nombre = TextoField(max_length=100, required=False)
    factor = FactorField(required=False)
    precio_venta = DecimalTextoField(escala=2, precision=12, required=False)
    codigo_barras = CodigoBarrasField(required=False)
    activo = BooleanoField(required=False)

    def update(self, instance, validated_data):
        return actualizar_presentacion(self.context["contexto_negocio"], instance.producto_id, instance.pk,
                                       validated_data)


class FiltrosPresentacionesSerializer(FiltrosSerializer):
    activo = serializers.ChoiceField(choices=["true", "false"], required=False,
                                     error_messages={"invalid_choice": "Usa true o false."})

    def validate_activo(self, valor):
        return valor == "true"


class FiltrosOpcionesPresentacionesSerializer(FiltrosSerializer):
    activo = serializers.ChoiceField(choices=["true"], required=False,
                                     error_messages={"invalid_choice": "Las opciones solo incluyen presentaciones activas."})


