from django.db.models import Prefetch
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema, extend_schema_view
from rest_framework import generics
from rest_framework.exceptions import NotFound, ValidationError

from api.common.permissions import TienePermisoNegocio
from api.common.schema import ErrorSerializer
from catalogo.models import CodigoBarras, ConfiguracionProductos, Presentacion, Producto

from .serializers import (
    ActualizarPresentacionSerializer,
    CrearPresentacionSerializer,
    FiltrosOpcionesPresentacionesSerializer,
    FiltrosPresentacionesSerializer,
    PresentacionSerializer,
)

TAG = "Presentaciones"
SEARCH = OpenApiParameter("search", OpenApiTypes.STR, description="Texto parcial del nombre; máximo 150.")
ERRORES = {400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer}


def con_codigos(queryset):
    return queryset.prefetch_related(Prefetch(
        "codigos_barras", queryset=CodigoBarras.objects.filter(activo=True), to_attr="codigos_activos",
    ))


class PresentacionesMixin:
    permission_classes = [TienePermisoNegocio]

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["contexto_negocio"] = getattr(self, "contexto_negocio", None)
        context["producto_id"] = self.kwargs.get("producto_id")
        return context

    def producto(self):
        producto = Producto.objects.filter(negocio_id=self.contexto_negocio.negocio.pk,
                                           pk=self.kwargs["producto_id"]).first()
        if producto is None:
            raise NotFound()
        return producto

    def filtros(self, serializer_class):
        serializer = serializer_class(data=self.request.query_params.dict(), query_params=self.request.query_params)
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data


@extend_schema_view(
    get=extend_schema(
        tags=[TAG], summary="Listar presentaciones del producto",
        description="Requiere listar_productos o editar_producto. Incluye inactivas; orden por id.",
        parameters=[SEARCH, OpenApiParameter("activo", OpenApiTypes.STR, enum=["true", "false"])],
        responses={200: PresentacionSerializer(many=True), **ERRORES},
    ),
    post=extend_schema(
        tags=[TAG], summary="Crear presentación",
        description=(
            "Requiere editar_producto, CSRF y la capacidad `presentaciones`. Factor > 0 respecto de la unidad "
            "base y precio explícito (no se calcula). Nombre único en el producto; máximo 20 activas. "
            "`codigo_barras` exige la capacidad `codigos_barras` y es único en el negocio."
        ),
        request=CrearPresentacionSerializer,
        responses={201: PresentacionSerializer, 400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer},
    ),
)
class PresentacionesView(PresentacionesMixin, generics.ListCreateAPIView):
    permisos_por_metodo = {"GET": ("listar_productos", "editar_producto"), "POST": "editar_producto"}

    def get_serializer_class(self):
        return CrearPresentacionSerializer if self.request.method == "POST" else PresentacionSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Presentacion.objects.none()
        filtros = self.filtros(FiltrosPresentacionesSerializer)
        queryset = self.producto().presentaciones.all()
        if filtros.get("search"):
            queryset = queryset.filter(nombre__icontains=filtros["search"])
        if "activo" in filtros:
            queryset = queryset.filter(activo=filtros["activo"])
        return con_codigos(queryset.order_by("id"))

    def create(self, request, *args, **kwargs):
        self.producto()
        return super().create(request, *args, **kwargs)


@extend_schema_view(get=extend_schema(
    tags=[TAG], summary="Opciones de presentaciones para operar",
    description=(
        "Requiere crear_producto, editar_producto, registrar_entrada, registrar_salida, ajustar_inventario o "
        "registrar_venta. Solo activas; página vacía si la capacidad está apagada."
    ),
    parameters=[SEARCH, OpenApiParameter("activo", OpenApiTypes.STR, enum=["true"])],
    responses={200: PresentacionSerializer(many=True), **ERRORES},
))
class PresentacionesOpcionesView(PresentacionesMixin, generics.ListAPIView):
    http_method_names = ["get", "head", "options"]
    permisos_por_metodo = {"GET": ("crear_producto", "editar_producto", "registrar_entrada", "registrar_salida",
                                   "ajustar_inventario", "registrar_venta")}
    serializer_class = PresentacionSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Presentacion.objects.none()
        filtros = self.filtros(FiltrosOpcionesPresentacionesSerializer)
        producto = self.producto()
        if not ConfiguracionProductos.objects.filter(negocio_id=producto.negocio_id, presentaciones=True).exists():
            return Presentacion.objects.none()
        queryset = producto.presentaciones.filter(activo=True)
        if filtros.get("search"):
            queryset = queryset.filter(nombre__icontains=filtros["search"])
        return con_codigos(queryset.order_by("id"))


@extend_schema_view(
    get=extend_schema(tags=[TAG], summary="Detalle de presentación",
                      description="Requiere listar_productos o editar_producto.",
                      responses={200: PresentacionSerializer, **ERRORES}),
    patch=extend_schema(
        tags=[TAG], summary="Editar o desactivar presentación",
        description=(
            "Requiere editar_producto y CSRF. Nombre y precio pueden cambiar; el factor no cambia después de "
            "usarse en movimientos o ventas (409). `codigo_barras: null` archiva la reserva actual."
        ),
        request=ActualizarPresentacionSerializer,
        responses={200: PresentacionSerializer, 400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer,
                   409: ErrorSerializer},
    ),
)
class PresentacionDetalleView(PresentacionesMixin, generics.RetrieveUpdateAPIView):
    http_method_names = ["get", "patch", "head", "options"]
    permisos_por_metodo = {"GET": ("listar_productos", "editar_producto"), "PATCH": "editar_producto"}
    lookup_url_kwarg = "presentacion_id"

    def get_serializer_class(self):
        return ActualizarPresentacionSerializer if self.request.method == "PATCH" else PresentacionSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Presentacion.objects.none()
        return self.producto().presentaciones.all()

    def get_object(self):
        if self.request.query_params:
            raise ValidationError({clave: ["Parámetro no permitido."] for clave in self.request.query_params})
        return super().get_object()
