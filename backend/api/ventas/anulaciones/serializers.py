from api.catalogo.categorias.serializers import EntradaEstrictaSerializer, TextoField
from api.ventas.fields import ClaveOperacionField
from api.ventas.serializers import VentaDetalleSerializer
from ventas.services import anular_venta
from rest_framework import serializers
from drf_spectacular.utils import extend_schema_field
from api.catalogo.productos.serializers import IdField
from api.inventario.movimientos.serializers import CantidadSerializerField


class LoteDevolucionDocSerializer(serializers.Serializer):
    lote_id = IdField(required=False)
    codigo = serializers.CharField(max_length=100, required=False)
    fecha_vencimiento = serializers.DateField(required=False, allow_null=True)
    cantidad = CantidadSerializerField()


class AsignacionHistoricaDocSerializer(serializers.Serializer):
    detalle_id = IdField()
    lotes = LoteDevolucionDocSerializer(many=True)


@extend_schema_field(AsignacionHistoricaDocSerializer(many=True))
class AsignacionesHistoricasField(serializers.Field):
    def to_internal_value(self, data):
        if not isinstance(data, list):
            raise serializers.ValidationError("Envía una lista de detalles históricos.")
        return data

    def to_representation(self, value):
        return value


class AnularVentaSerializer(EntradaEstrictaSerializer):
    clave_operacion = ClaveOperacionField()
    motivo = TextoField(max_length=255)
    asignaciones_historicas = AsignacionesHistoricasField(required=False)

    def create(self, validated_data):
        return anular_venta(
            self.context["contexto_negocio"],
            self.context["venta_id"],
            **validated_data,
        )

    def to_representation(self, instance):
        return VentaDetalleSerializer(instance, context=self.context).data
