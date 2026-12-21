from collections.abc import Mapping
from rest_framework import serializers
from negocios.planes import PlanMembresia, SolicitudPlan


class PlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlanMembresia
        fields = ['id', 'codigo', 'nombre', 'precio_mensual', 'moneda', 'descripcion', 'beneficios']
        read_only_fields = fields


class SolicitudSerializer(serializers.ModelSerializer):
    negocio_id = serializers.IntegerField(read_only=True)
    plan = PlanSerializer(read_only=True)
    estado = serializers.CharField(read_only=True, help_text='pendiente o reemplazada')

    class Meta:
        model = SolicitudPlan
        fields = ['id', 'negocio_id', 'plan', 'estado', 'creada_en']
        read_only_fields = fields


class CatalogoSerializer(serializers.Serializer):
    planes = PlanSerializer(many=True)
    solicitud = SolicitudSerializer(allow_null=True)


class PedirPlanSerializer(serializers.Serializer):
    plan_id = serializers.IntegerField(min_value=1)

    def to_internal_value(self, data):
        if isinstance(data, Mapping) and set(data) - {'plan_id'}:
            raise serializers.ValidationError({field: ['Campo no permitido.'] for field in set(data) - {'plan_id'}})
        return super().to_internal_value(data)
