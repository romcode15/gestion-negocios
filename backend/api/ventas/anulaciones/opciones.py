from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import generics, serializers
from rest_framework.exceptions import ValidationError
from django.shortcuts import get_object_or_404

from api.catalogo.categorias.serializers import FiltrosSerializer
from api.common.permissions import TienePermisoNegocio
from api.common.schema import ErrorSerializer
from inventario.models import Lote
from inventario.operaciones import MAX_ENTERO_API
from ventas.models import DetalleVenta, Venta
from ventas.services.devoluciones import asignaciones_salida


class FiltrosDevolucionSerializer(FiltrosSerializer):
    detalle_id = serializers.RegexField(r"^[1-9][0-9]{0,15}$")

    def validate_detalle_id(self, value):
        value = int(value)
        if value > MAX_ENTERO_API:
            raise serializers.ValidationError("Usa un ID positivo seguro.")
        return value


class LoteDevolucionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Lote
        fields = ["id", "producto_id", "codigo", "fecha_vencimiento"]
        read_only_fields = fields


class OpcionesLotesDevolucionView(generics.ListAPIView):
    permission_classes = [TienePermisoNegocio]
    permiso_requerido = "anular_venta"
    serializer_class = LoteDevolucionSerializer
    http_method_names = ["get", "head", "options"]

    @extend_schema(
        tags=["Ventas"], summary="Identificar lotes para una devolución histórica",
        description="Requiere solo anular_venta. Identificadores del producto de un detalle histórico requerido de esta venta; incluye lotes vencidos o vacíos, sin revelar saldos.",
        parameters=[OpenApiParameter("detalle_id", OpenApiTypes.INT, required=True),
                    OpenApiParameter("search", OpenApiTypes.STR)],
        responses={200: LoteDevolucionSerializer(many=True), 400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer},
    )
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Lote.objects.none()
        filtros = FiltrosDevolucionSerializer(data=self.request.query_params.dict(), query_params=self.request.query_params)
        filtros.is_valid(raise_exception=True)
        datos = filtros.validated_data
        venta = get_object_or_404(Venta, pk=self.kwargs["venta_id"], negocio_id=self.contexto_negocio.negocio.pk)
        detalle = get_object_or_404(DetalleVenta.objects.select_related("producto").prefetch_related(
            "vinculos_movimientos__movimiento__asignaciones_lote"), pk=datos["detalle_id"], venta=venta,
            negocio_id=self.contexto_negocio.negocio.pk)
        if venta.estado == Venta.Estado.ANULADA or not detalle.producto.control_lotes or asignaciones_salida(detalle):
            raise ValidationError({"detalle_id": "Este detalle no necesita una identificación histórica de lotes."})
        lotes = Lote.objects.filter(negocio_id=self.contexto_negocio.negocio.pk, producto_id=detalle.producto_id)
        if datos.get("search"):
            lotes = lotes.filter(codigo__icontains=datos["search"])
        return lotes.order_by("fecha_vencimiento", "id")
