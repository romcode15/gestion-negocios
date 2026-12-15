from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from api.common.serializers import UsuarioSerializer
from api.catalogo.categorias.serializers import TextoField
from api.inventario.movimientos.serializers import EntradaEstrictaSerializer, EnteroJsonField, UnidadField
from api.inventario.transicion import transicionar_stock_a_lotes
from inventario.models import AsignacionTransicionLote, TransicionLotes


class LoteTransicionDocSerializer(serializers.Serializer):
    """Solo documenta el esquema; la validación con rutas `lotes.N.campo` vive en el servicio."""

    codigo = serializers.CharField(max_length=100)
    fecha_vencimiento = serializers.DateField(required=False, allow_null=True)
    cantidad = serializers.CharField(help_text="Cadena decimal positiva en unidad base.")


@extend_schema_field(LoteTransicionDocSerializer(many=True))
class LotesTransicionField(serializers.ListField):
    """Entrega la lista cruda: así los errores conservan el índice de cada lote."""

    child = serializers.DictField()

    def to_internal_value(self, data):
        if not isinstance(data, list):
            self.fail("not_a_list", input_type=type(data).__name__)
        return list(data)


class BooleanoJsonField(serializers.BooleanField):
    def to_internal_value(self, data):
        if type(data) is not bool:
            raise serializers.ValidationError("Envía verdadero o falso JSON.")
        return data


class TransicionLotesEntradaSerializer(EntradaEstrictaSerializer):
    version_esperada = EnteroJsonField(min_value=0)
    configuracion_version_esperada = EnteroJsonField(min_value=0)
    unidad_esperada = UnidadField()
    clave_operacion = serializers.UUIDField()
    motivo = TextoField(max_length=255)
    control_vencimiento = BooleanoJsonField()
    lotes = LotesTransicionField(max_length=100)

    def create(self, validated_data):
        return transicionar_stock_a_lotes(
            self.context["contexto_negocio"], producto_id=self.context["producto_id"], **validated_data,
        )


class AsignacionTransicionSerializer(serializers.ModelSerializer):
    asignacion_id = serializers.IntegerField(source="id", read_only=True)
    cantidad = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=True, read_only=True)

    class Meta:
        model = AsignacionTransicionLote
        fields = ["asignacion_id", "lote_id", "codigo", "fecha_vencimiento", "cantidad"]
        read_only_fields = fields


class TransicionLotesSerializer(serializers.ModelSerializer):
    usuario = UsuarioSerializer(read_only=True)
    cantidad = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=True, read_only=True)
    lotes = AsignacionTransicionSerializer(source="asignaciones", many=True, read_only=True)

    class Meta:
        model = TransicionLotes
        fields = ["id", "negocio_id", "producto_id", "usuario", "motivo", "clave_operacion", "cantidad",
                  "version_anterior", "version_posterior", "control_vencimiento", "lotes", "creado_en"]
        read_only_fields = fields
