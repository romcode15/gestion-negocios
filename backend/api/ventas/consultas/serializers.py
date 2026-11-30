from rest_framework import serializers

from api.catalogo.categorias.serializers import FiltrosSerializer
from api.inventario.movimientos.serializers import FechaConZonaField
from ventas.models import Venta


class FiltrosVentasSerializer(FiltrosSerializer):
    """`search`, `estado`, `desde`, `hasta` y `page`; desconocidos o repetidos dan 400."""

    estado = serializers.ChoiceField(
        choices=Venta.Estado.values, required=False,
        error_messages={"invalid_choice": "Usa confirmada o anulada."},
    )
    desde = FechaConZonaField(required=False)
    hasta = FechaConZonaField(required=False)

    def validate(self, attrs):
        desde, hasta = attrs.get("desde"), attrs.get("hasta")
        if desde is not None and hasta is not None and desde >= hasta:
            raise serializers.ValidationError({"hasta": ["Debe ser posterior a desde."]})
        return attrs
