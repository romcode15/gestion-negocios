from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema, extend_schema_view
from rest_framework import generics
from rest_framework.response import Response
from rest_framework.exceptions import NotFound, ValidationError

from api.common.permissions import TienePermisoNegocio
from api.common.schema import ErrorSerializer
from catalogo.models import Producto

from .selectors import con_lectura, opciones_de_producto, producto_para_operar, productos_del_negocio
from .serializers import (
    ActualizarProductoSerializer,
    CrearProductoSerializer,
    FiltrosProductosSerializer,
    ProductoOperacionSerializer,
    ProductoOpcionSerializer,
    ProductoSerializer,
)
from api.catalogo.categorias.serializers import FiltrosSerializer

TAG = "Productos"
SEARCH = OpenApiParameter(
    "search", OpenApiTypes.STR,
    description="Texto parcial de nombre o SKU, o código de barras exacto (propio o de una presentación activa); máximo 150.",
)
CATEGORIA = OpenApiParameter("categoria_id", OpenApiTypes.INT, description="Categoría del negocio activo.")
ACTIVO = OpenApiParameter(
    "activo", OpenApiTypes.STR, enum=["true", "false"], description="Omitido incluye ambos estados.",
)
FILTROS_F4 = [
    OpenApiParameter("marca_id", OpenApiTypes.INT, description="Marca del negocio activo."),
    OpenApiParameter("fabricante_id", OpenApiTypes.INT, description="Fabricante del negocio activo."),
    OpenApiParameter("control_lotes", OpenApiTypes.STR, enum=["true", "false"]),
    OpenApiParameter("control_vencimiento", OpenApiTypes.STR, enum=["true", "false"]),
    OpenApiParameter("codigo_barras", OpenApiTypes.STR,
                     description="Código exacto activo del producto o de una presentación; conserva ceros."),
]
ERRORES_LISTA = {400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer}


class ContextoProductosMixin:
    permission_classes = [TienePermisoNegocio]

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["contexto_negocio"] = getattr(self, "contexto_negocio", None)
        return context

    def filtros(self, serializer_class):
        serializer = serializer_class(
            data=self.request.query_params.dict(), query_params=self.request.query_params,
            context=self.get_serializer_context(),
        )
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data


@extend_schema_view(
    get=extend_schema(
        tags=[TAG], summary="Listar productos",
        description="Requiere listar_productos. Incluye categoria_nombre; orden por id ascendente.",
        parameters=[SEARCH, CATEGORIA, ACTIVO, *FILTROS_F4],
        responses={200: ProductoSerializer(many=True), **ERRORES_LISTA},
    ),
    post=extend_schema(
        tags=[TAG], summary="Crear producto",
        description=(
            "Requiere crear_producto y CSRF; no exige listar_productos. Crea el producto activo y su "
            "existencia en cero en una transacción. Precios y mínimos son cadenas decimales. Los campos de "
            "Fase 4 (marca, fabricante, controles, código, atributos) son opcionales y exigen su capacidad; "
            "el control de lotes/vencimiento queda fijo al crear. Cualquier error no deja escrituras parciales."
        ),
        request=CrearProductoSerializer,
        responses={201: ProductoSerializer, 400: ErrorSerializer, 403: ErrorSerializer},
    ),
)
class ProductosView(ContextoProductosMixin, generics.ListCreateAPIView):
    permisos_por_metodo = {"GET": "listar_productos", "POST": "crear_producto"}

    def get_serializer_class(self):
        return CrearProductoSerializer if self.request.method == "POST" else ProductoSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Producto.objects.none()
        return productos_del_negocio(self.contexto_negocio, **self.filtros(FiltrosProductosSerializer))


@extend_schema_view(
    get=extend_schema(
        tags=[TAG], summary="Opciones de producto para movimientos",
        description=(
            "Requiere registrar_entrada, registrar_salida o ajustar_inventario; no exige listar_productos. "
            "Devuelve solo productos activos del negocio."
        ),
        parameters=[SEARCH],
        responses={200: ProductoOpcionSerializer(many=True), **ERRORES_LISTA},
    ),
)
class ProductoOpcionesView(ContextoProductosMixin, generics.ListAPIView):
    permisos_por_metodo = {"GET": ("registrar_entrada", "registrar_salida", "ajustar_inventario")}
    serializer_class = ProductoOpcionSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Producto.objects.none()
        return opciones_de_producto(self.contexto_negocio, **self.filtros(FiltrosSerializer))


@extend_schema_view(
    get=extend_schema(
        tags=[TAG], summary="Detalle de producto",
        description=(
            "Requiere listar_productos o editar_producto. 404 si no pertenece al negocio. Incluye valores "
            "archivados y obligatorios pendientes; las presentaciones están en su ruta anidada."
        ),
        responses={200: ProductoSerializer, 400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer},
    ),
    patch=extend_schema(
        tags=[TAG], summary="Editar o desactivar producto",
        description=(
            "Requiere editar_producto y CSRF. Al menos un campo editable; nunca cambia el saldo. "
            "La unidad no cambia después del primer movimiento o venta; mover o reactivar exige categoría "
            "activa. Cambiar de categoría con valores activos exige archivar_atributos_anteriores=true. "
            "`atributos` actualiza solo los enviados (valor null archiva); `codigo_barras: null` archiva el código."
        ),
        request=ActualizarProductoSerializer,
        responses={200: ProductoSerializer, 400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer},
    ),
)
class ProductoDetalleView(ContextoProductosMixin, generics.RetrieveUpdateAPIView):
    # Sin PUT ni DELETE: responden 405 con el envoltorio común.
    http_method_names = ["get", "patch", "head", "options"]
    permisos_por_metodo = {"GET": ("listar_productos", "editar_producto"), "PATCH": "editar_producto"}
    lookup_url_kwarg = "producto_id"

    def get_serializer_class(self):
        return ActualizarProductoSerializer if self.request.method == "PATCH" else ProductoSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Producto.objects.none()
        return con_lectura(Producto.objects.filter(negocio_id=self.contexto_negocio.negocio.pk))

    def get_object(self):
        # El detalle no declara parámetros de consulta.
        if self.request.query_params:
            raise ValidationError({clave: ["Parámetro no permitido."] for clave in self.request.query_params})
        return super().get_object()


@extend_schema_view(get=extend_schema(
    tags=[TAG], summary="Producto para registrar un movimiento",
    description=(
        "Requiere registrar_entrada, registrar_salida o ajustar_inventario; no exige listar_productos, "
        "consultar_existencias ni permisos de configuración. Devuelve política de lotes/vencimiento, versión de "
        "configuración, unidades de operación compatibles, presentaciones activas y saldo físico/vendible con su "
        "versión, sin precios, atributos ni archivos. 404 si el producto o su categoría están inactivos o es de "
        "otro negocio. Es informativo: no reserva stock."
    ),
    responses={200: ProductoOperacionSerializer, **ERRORES_LISTA},
))
class ProductoOperacionView(ContextoProductosMixin, generics.GenericAPIView):
    http_method_names = ["get", "head", "options"]
    permisos_por_metodo = {"GET": ("registrar_entrada", "registrar_salida", "ajustar_inventario")}
    serializer_class = ProductoOperacionSerializer
    queryset = Producto.objects.none()

    def get(self, request, *args, **kwargs):
        if request.query_params:
            raise ValidationError({clave: ["Parámetro no permitido."] for clave in request.query_params})
        producto = producto_para_operar(self.contexto_negocio, self.kwargs["producto_id"])
        if producto is None:
            raise NotFound()
        return Response(ProductoOperacionSerializer(producto).data)
