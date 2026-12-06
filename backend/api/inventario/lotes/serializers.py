from decimal import Decimal

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from api.catalogo.categorias.serializers import FiltrosSerializer
from inventario.models import Lote
from inventario.vencimientos import clasificar_vencimiento

ESTADOS = ["vigente", "proximo", "vencido", "sin_fecha"]


class LoteSaldoSerializer(serializers.ModelSerializer):
    """Requiere en el contexto `hoy` y `dias_alerta`, fijados una vez por petición."""

    negocio_id = serializers.IntegerField(read_only=True)
    producto_id = serializers.IntegerField(read_only=True)
    cantidad = serializers.DecimalField(source="saldo.cantidad", max_digits=14, decimal_places=3, read_only=True)
    version = serializers.IntegerField(source="saldo.version", read_only=True)
    estado = serializers.SerializerMethodField()
    vendible = serializers.SerializerMethodField()

    class Meta:
        model = Lote
        fields = ["id", "negocio_id", "producto_id", "codigo", "fecha_vencimiento", "cantidad", "version",
                  "estado", "vendible"]
        read_only_fields = fields

    # Sin enum en el esquema: "estado" de ventas ya ocupa ese nombre y la configuración es compartida.
    @extend_schema_field({"type": "string", "description": " | ".join(ESTADOS)})
    def get_estado(self, lote):
        return clasificar_vencimiento(
            lote.fecha_vencimiento, hoy=self.context["hoy"], dias_alerta=self.context["dias_alerta"],
        )

    @extend_schema_field(serializers.DecimalField(max_digits=14, decimal_places=3))
    def get_vendible(self, lote):
        estado = self.get_estado(lote)
        no_vendible = estado == "vencido" or (estado == "sin_fecha" and lote.producto.control_vencimiento)
        return format(Decimal(0) if no_vendible else lote.saldo.cantidad, ".3f")


class FiltrosLotesSerializer(FiltrosSerializer):
    estado = serializers.ChoiceField(choices=ESTADOS, required=False)
    con_stock = serializers.ChoiceField(choices=["true", "false"], required=False)

    def validate_con_stock(self, valor):
        return valor == "true"
