from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from api.catalogo.categorias.serializers import BooleanoField, EntradaEstrictaSerializer
from catalogo.modelos_fase4 import CAPACIDADES
from catalogo.models import ConfiguracionProductos
from catalogo.unidades import CODIGOS_UNIDAD, UNIDADES
from catalogo.validacion import MAX_ENTERO_SEGURO

from .services import actualizar_configuracion


class EnteroJsonField(serializers.IntegerField):
    """Entero JSON en rango; rechaza cadenas, booleanos y decimales."""

    def to_internal_value(self, data):
        if type(data) is not int:
            raise serializers.ValidationError("Envía un entero JSON.")
        return super().to_internal_value(data)


class UnidadesHabilitadasField(serializers.ListField):
    """Lista no vacía de códigos del catálogo cerrado, sin repetir; error en el propio campo."""

    def __init__(self, **kwargs):
        super().__init__(child=serializers.ChoiceField(choices=CODIGOS_UNIDAD), allow_empty=False, **kwargs)

    def to_internal_value(self, data):
        if not isinstance(data, list) or any(not isinstance(codigo, str) for codigo in data):
            raise serializers.ValidationError("Envía una lista de códigos de unidad.")
        if not data:
            raise serializers.ValidationError("Habilita al menos una unidad.")
        desconocidas = [codigo for codigo in data if codigo not in CODIGOS_UNIDAD]
        if desconocidas:
            raise serializers.ValidationError(f"Unidades no disponibles: {', '.join(desconocidas)}.")
        if len(data) != len(set(data)):
            raise serializers.ValidationError("No repitas unidades.")
        return list(data)


class UnidadDisponibleSerializer(serializers.Serializer):
    codigo = serializers.CharField()
    nombre = serializers.CharField()
    dimension = serializers.CharField()
    factor_referencia = serializers.CharField()


UNIDADES_DISPONIBLES = [
    {"codigo": codigo, "nombre": nombre, "dimension": dimension, "factor_referencia": factor}
    for codigo, nombre, dimension, factor in UNIDADES
]


class ConfiguracionProductosSerializer(serializers.ModelSerializer):
    negocio_id = serializers.IntegerField(read_only=True)
    unidades_disponibles = serializers.SerializerMethodField()

    class Meta:
        model = ConfiguracionProductos
        fields = ["negocio_id", "version", "unidades_habilitadas", *CAPACIDADES, "dias_alerta_vencimiento",
                  "unidades_disponibles"]
        read_only_fields = fields

    @extend_schema_field(UnidadDisponibleSerializer(many=True))
    def get_unidades_disponibles(self, configuracion):
        return UNIDADES_DISPONIBLES


class ActualizarConfiguracionSerializer(EntradaEstrictaSerializer):
    version_esperada = EnteroJsonField(min_value=0, max_value=MAX_ENTERO_SEGURO)
    unidades_habilitadas = UnidadesHabilitadasField(required=False)
    dias_alerta_vencimiento = EnteroJsonField(min_value=0, max_value=365, required=False)

    def get_fields(self):
        campos = super().get_fields()
        for capacidad in CAPACIDADES:
            campos[capacidad] = BooleanoField(required=False)
        return campos

    def update(self, instance, validated_data):
        return actualizar_configuracion(self.context["contexto_negocio"], validated_data)

    def to_representation(self, instance):
        return ConfiguracionProductosSerializer(instance, context=self.context).data
