from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework.pagination import PageNumberPagination

from api.common.pagination import PaginacionPagina
from api.common.schema import ErrorSerializer
from api.ventas.serializers import VentaResumenSerializer

from .selectors import ventas_del_negocio
from .serializers import FiltrosVentasSerializer


class PaginacionVentas(PaginacionPagina):
    """Tamaño 2 y `page` comunes, conservando el orden -creado_en, -id del selector."""

    def paginate_queryset(self, queryset, request, view=None):
        return PageNumberPagination.paginate_queryset(self, queryset, request, view)


class ListadoVentasMixin:
    """GET de la colección `ventas/` (B6), compuesto por la vista de registro de B5.

    La vista de B5 asocia GET a `listar_ventas`; registrar o anular no habilitan el listado.
    """

    pagination_class = PaginacionVentas

    @extend_schema(
        tags=["Ventas"], summary="Listar ventas del negocio",
        description=(
            "Requiere listar_ventas. Incluye ventas confirmadas y anuladas, orden -creado_en, -id. "
            "`search` busca en observaciones y en el SKU/nombre guardados en las líneas, sin repetir ventas. "
            "`desde` es inclusivo y `hasta` exclusivo; ambas fechas ISO 8601 con zona horaria."
        ),
        parameters=[
            OpenApiParameter("search", OpenApiTypes.STR, description="Texto parcial; máximo 150."),
            OpenApiParameter("estado", OpenApiTypes.STR, enum=["confirmada", "anulada"]),
            OpenApiParameter("desde", OpenApiTypes.DATETIME, description="Inclusivo, con zona horaria."),
            OpenApiParameter("hasta", OpenApiTypes.DATETIME, description="Exclusivo, con zona horaria; posterior a desde."),
        ],
        request=None,
        responses={200: VentaResumenSerializer(many=True), 400: ErrorSerializer, 403: ErrorSerializer,
                   404: ErrorSerializer},
    )
    def get(self, request, *args, **kwargs):
        filtros = FiltrosVentasSerializer(data=request.query_params.dict(), query_params=request.query_params)
        filtros.is_valid(raise_exception=True)
        queryset = ventas_del_negocio(self.contexto_negocio, **filtros.validated_data)
        pagina = self.paginate_queryset(queryset)
        datos = VentaResumenSerializer(pagina, many=True, context=self.get_serializer_context()).data
        return self.get_paginated_response(datos)
