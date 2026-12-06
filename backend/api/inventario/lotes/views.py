from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema, extend_schema_view
from rest_framework import generics
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.pagination import PageNumberPagination

from api.common.pagination import PaginacionPagina
from api.common.permissions import TienePermisoNegocio
from api.common.schema import ErrorSerializer
from catalogo.models import ConfiguracionProductos, Producto
from inventario.models import Lote
from inventario.vencimientos import fecha_operacion

from .selectors import lotes_del_producto
from .serializers import ESTADOS, FiltrosLotesSerializer, LoteSaldoSerializer

TAG = "Lotes"
ERRORES = {400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer}
PERMISOS = ("consultar_existencias", "registrar_entrada", "registrar_salida", "ajustar_inventario",
            "transicionar_lotes")


class PaginacionLotes(PaginacionPagina):
    def paginate_queryset(self, queryset, request, view=None):
        # El contrato ordena por vencimiento; la base común forzaría el orden por id.
        return PageNumberPagination.paginate_queryset(self, queryset, request, view)


class LotesMixin:
    permission_classes = [TienePermisoNegocio]
    serializer_class = LoteSaldoSerializer
    http_method_names = ["get", "head", "options"]
    permisos_por_metodo = {"GET": PERMISOS}

    def corte(self):
        """Un único día de operación y umbral para todos los lotes de la respuesta."""
        if not hasattr(self, "_corte"):
            configuracion = ConfiguracionProductos.objects.filter(negocio_id=self.contexto_negocio.negocio.pk).first()
            if configuracion is None:
                raise ValidationError({"configuracion": "Falta preparar la configuración del negocio."})
            self._corte = {"hoy": fecha_operacion(), "dias_alerta": configuracion.dias_alerta_vencimiento}
        return self._corte

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if not getattr(self, "swagger_fake_view", False):
            context.update(self.corte())
        return context

    def lotes(self, **filtros):
        producto = Producto.objects.filter(
            pk=self.kwargs["producto_id"], negocio_id=self.contexto_negocio.negocio.pk,
        ).first()
        if producto is None:
            raise NotFound()
        return lotes_del_producto(producto, **self.corte(), **filtros)


@extend_schema_view(get=extend_schema(
    tags=[TAG], summary="Lotes y saldos de un producto",
    description=(
        "Requiere consultar_existencias, registrar_entrada, registrar_salida, ajustar_inventario o "
        "transicionar_lotes; no exige permisos de catálogo. Orden por vencimiento (sin fecha al final) e id. "
        "Para opciones operativas con saldo usar con_stock=true."
    ),
    parameters=[
        OpenApiParameter("search", OpenApiTypes.STR, description="Texto parcial del código; máximo 150."),
        OpenApiParameter("estado", OpenApiTypes.STR, enum=ESTADOS),
        OpenApiParameter("con_stock", OpenApiTypes.STR, enum=["true", "false"]),
    ],
    responses={200: LoteSaldoSerializer(many=True), **ERRORES},
))
class LotesView(LotesMixin, generics.ListAPIView):
    pagination_class = PaginacionLotes

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Lote.objects.none()
        filtros = FiltrosLotesSerializer(data=self.request.query_params.dict(), query_params=self.request.query_params)
        filtros.is_valid(raise_exception=True)
        return self.lotes(**filtros.validated_data)


@extend_schema_view(get=extend_schema(
    tags=[TAG], summary="Detalle de un lote del producto",
    description="Mismos permisos que el listado de lotes.",
    responses={200: LoteSaldoSerializer, **ERRORES},
))
class LoteDetalleView(LotesMixin, generics.RetrieveAPIView):
    lookup_url_kwarg = "lote_id"

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Lote.objects.none()
        return self.lotes()

    def get_object(self):
        if self.request.query_params:
            raise ValidationError({clave: ["Parámetro no permitido."] for clave in self.request.query_params})
        return super().get_object()
