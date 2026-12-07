"""Entrada estricta de POST ventas/.

El serializer valida la forma del objeto raíz y conserva los tipos JSON originales de
cada línea. La validación por línea (tipos, decimales exactos, repetidos, límites) y
toda la persistencia pertenecen al servicio de confirmación, que devuelve errores planos con el
índice original (`detalles.0.cantidad`). Así no se duplica la lógica ni se pierde el
tipo JSON por una coerción previa a Decimal.
"""
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from api.catalogo.categorias.serializers import EntradaEstrictaSerializer, TextoField
from api.catalogo.productos.serializers import IdField, UnidadField
from api.ventas.fields import ClaveOperacionField
from api.ventas.serializers import VentaDetalleSerializer
from ventas.services.confirmacion import confirmar_venta


class LineaVentaDocSerializer(serializers.Serializer):
    """Solo documentación OpenAPI de cada línea; la validación real está en B2."""

    producto_id = serializers.IntegerField(min_value=1, help_text="ID entero JSON del producto del negocio.")
    cantidad = serializers.CharField(help_text="Cantidad operativa positiva como texto, hasta 3 decimales. Con presentación se convierte a base; si la base es unidad, el resultado debe ser entero.")
    precio_unitario_esperado = serializers.CharField(
        help_text="Cadena decimal leída de las opciones de venta, hasta 2 decimales. Solo detecta cambios de precio.",
    )
    presentacion_id = IdField(required=False, allow_null=True)
    unidad_esperada = UnidadField(required=False)
    factor_esperado = serializers.CharField(required=False, help_text="Factor positivo esperado, hasta 18 dígitos/6 decimales.")


@extend_schema_field(LineaVentaDocSerializer(many=True))
class DetallesField(serializers.Field):
    """Exige una lista y entrega las líneas sin convertir para que B2 valide su tipo JSON."""

    def to_internal_value(self, data):
        if not isinstance(data, list):
            raise serializers.ValidationError("Envía una lista de 1 a 100 productos.")
        return data

    def to_representation(self, value):
        return value


class RegistrarVentaSerializer(EntradaEstrictaSerializer):
    clave_operacion = ClaveOperacionField(help_text="UUID de la operación; reutilízalo solo para reintentar el mismo envío.")
    observaciones = TextoField(max_length=500, required=False, allow_blank=True, default="")
    detalles = DetallesField()
    configuracion_version_esperada = IdField(min_value=0, required=False)

    def create(self, validated_data):
        return confirmar_venta(self.context["contexto_negocio"], **validated_data)

    def to_representation(self, instance):
        return VentaDetalleSerializer(instance, context=self.context).data
