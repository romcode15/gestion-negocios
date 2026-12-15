from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema, extend_schema_view

from api.catalogo.nombrados_vistas import DetalleNombradoView, ListaNombradoView, OpcionesNombradoView
from api.common.schema import ErrorSerializer
from catalogo.models import Marca

from .serializers import ActualizarMarcaSerializer, CrearMarcaSerializer, MarcaSerializer

TAG = "Marcas"
SEARCH = OpenApiParameter("search", OpenApiTypes.STR, description="Texto parcial del nombre; máximo 150.")
ACTIVO = OpenApiParameter("activo", OpenApiTypes.STR, enum=["true", "false"], description="Omitido incluye ambos estados.")
ACTIVO_OPCIONES = OpenApiParameter("activo", OpenApiTypes.STR, enum=["true"], description="Solo admite true.")
ERRORES = {400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer}


@extend_schema_view(
    get=extend_schema(
        tags=[TAG], summary="Listar marcas",
        description="Requiere listar_marcas. Incluye activos e inactivos; orden por id.",
        parameters=[SEARCH, ACTIVO], responses={200: MarcaSerializer(many=True), **ERRORES},
    ),
    post=extend_schema(
        tags=[TAG], summary="Crear marca",
        description=(
            "Requiere crear_marca y CSRF, y la capacidad `marcas` habilitada. Nombre único en el negocio "
            "sin distinguir mayúsculas, incluidos los inactivos. Nace activo."
        ),
        request=CrearMarcaSerializer, responses={201: MarcaSerializer, 400: ErrorSerializer, 403: ErrorSerializer},
    ),
)
class MarcasView(ListaNombradoView):
    modelo = Marca
    capacidad = "marcas"
    permisos_por_metodo = {"GET": "listar_marcas", "POST": "crear_marca"}
    serializer_lectura = MarcaSerializer
    serializer_alta = CrearMarcaSerializer


@extend_schema_view(get=extend_schema(
    tags=[TAG], summary="Opciones de marcas para productos",
    description=(
        "Requiere crear_producto, editar_producto, crear_marca o editar_marca; no concede el listado. "
        "Solo activos; página vacía si la capacidad `marcas` está deshabilitada."
    ),
    parameters=[SEARCH, ACTIVO_OPCIONES], responses={200: MarcaSerializer(many=True), **ERRORES},
))
class MarcaOpcionesView(OpcionesNombradoView):
    modelo = Marca
    capacidad = "marcas"
    permisos_por_metodo = {"GET": ("crear_producto", "editar_producto", "crear_marca", "editar_marca")}
    serializer_class = MarcaSerializer


@extend_schema_view(
    get=extend_schema(
        tags=[TAG], summary="Detalle de marca",
        description="Requiere listar_marcas o editar_marca. 404 si no pertenece al negocio.",
        responses={200: MarcaSerializer, **ERRORES},
    ),
    patch=extend_schema(
        tags=[TAG], summary="Editar o desactivar marca",
        description=(
            "Requiere editar_marca y CSRF. Admite nombre y/o activo. Desactivar conserva las relaciones "
            "existentes con productos; no hay borrado."
        ),
        request=ActualizarMarcaSerializer, responses={200: MarcaSerializer, **ERRORES},
    ),
)
class MarcaDetalleView(DetalleNombradoView):
    modelo = Marca
    capacidad = "marcas"
    permisos_por_metodo = {"GET": ("listar_marcas", "editar_marca"), "PATCH": "editar_marca"}
    serializer_lectura = MarcaSerializer
    serializer_edicion = ActualizarMarcaSerializer
