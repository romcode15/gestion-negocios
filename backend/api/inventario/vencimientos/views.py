from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema, extend_schema_view
from rest_framework import generics, serializers

from api.catalogo.categorias.serializers import FiltrosSerializer
from api.inventario.lotes.serializers import ESTADOS, LoteSaldoSerializer
from api.inventario.lotes.views import ERRORES, LotesMixin, PaginacionLotes
from catalogo.models import Producto
from inventario.models import Lote

from .selectors import vencimientos_del_negocio


class FiltrosVencimientosSerializer(FiltrosSerializer):
    estado = serializers.ChoiceField(choices=ESTADOS, required=False)
    producto_id = serializers.RegexField(r"^[1-9][0-9]{0,15}$", required=False)
    con_stock = serializers.ChoiceField(choices=["true", "false"], required=False)

    def validate_con_stock(self, valor):
        return valor == "true"

    def validate_producto_id(self, valor):
        producto_id = int(valor)
        negocio_id = self.context["contexto_negocio"].negocio.pk
        if not Producto.objects.filter(pk=producto_id, negocio_id=negocio_id).exists():
            raise serializers.ValidationError("Producto no disponible en el negocio.")
        return producto_id


@extend_schema_view(get=extend_schema(
    tags=["Lotes"], summary="Alertas de vencimiento del negocio",
    description=(
        "Requiere consultar_existencias. Sin `estado` devuelve los lotes próximos y vencidos con saldo, los más "
        "urgentes primero; con `estado` devuelve ese estado. `con_stock=false` incluye lotes en cero. La cantidad "
        "es física y `vendible` descuenta lo vencido (o sin fecha si el producto exige vencimiento). El día de "
        "corte y el umbral se fijan una vez por petición con America/Guayaquil y la configuración del negocio."
    ),
    parameters=[
        OpenApiParameter("search", OpenApiTypes.STR, description="Código del lote, nombre o SKU; máximo 150."),
        OpenApiParameter("estado", OpenApiTypes.STR, description=" | ".join(ESTADOS)),
        OpenApiParameter("producto_id", OpenApiTypes.INT),
        OpenApiParameter("con_stock", OpenApiTypes.STR, enum=["true", "false"]),
    ],
    responses={200: LoteSaldoSerializer(many=True), **ERRORES},
))
class VencimientosView(LotesMixin, generics.ListAPIView):
    permisos_por_metodo = {"GET": "consultar_existencias"}
    pagination_class = PaginacionLotes

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["contexto_negocio"] = getattr(self, "contexto_negocio", None)
        return context

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Lote.objects.none()
        filtros = FiltrosVencimientosSerializer(
            data=self.request.query_params.dict(), query_params=self.request.query_params,
            context=self.get_serializer_context(),
        )
        filtros.is_valid(raise_exception=True)
        return vencimientos_del_negocio(self.contexto_negocio, **self.corte(), **filtros.validated_data)
