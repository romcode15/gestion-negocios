from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema, extend_schema_view

from api.catalogo.nombrados_vistas import DetalleNombradoView, ListaNombradoView, OpcionesNombradoView
from api.common.schema import ErrorSerializer
from catalogo.models import Fabricante

from .serializers import ActualizarFabricanteSerializer, CrearFabricanteSerializer, FabricanteSerializer

TAG = "Fabricantes"
SEARCH = OpenApiParameter("search", OpenApiTypes.STR, description="Texto parcial del nombre; máximo 150.")
ACTIVO = OpenApiParameter("activo", OpenApiTypes.STR, enum=["true", "false"], description="Omitido incluye ambos estados.")
ACTIVO_OPCIONES = OpenApiParameter("activo", OpenApiTypes.STR, enum=["true"], description="Solo admite true.")
ERRORES = {400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer}


@extend_schema_view(
    get=extend_schema(
        tags=[TAG], summary="Listar fabricantes",
        description="Requiere listar_fabricantes. Incluye activos e inactivos; orden por id.",
        parameters=[SEARCH, ACTIVO], responses={200: FabricanteSerializer(many=True), **ERRORES},
    ),
    post=extend_schema(
        tags=[TAG], summary="Crear fabricante",
        description=(
            "Requiere crear_fabricante y CSRF, y la capacidad `fabricantes` habilitada. Nombre único en el negocio "
            "sin distinguir mayúsculas, incluidos los inactivos. Nace activo."
        ),
        request=CrearFabricanteSerializer, responses={201: FabricanteSerializer, 400: ErrorSerializer, 403: ErrorSerializer},
    ),
)
class FabricantesView(ListaNombradoView):
    modelo = Fabricante
    capacidad = "fabricantes"
    permisos_por_metodo = {"GET": "listar_fabricantes", "POST": "crear_fabricante"}
    serializer_lectura = FabricanteSerializer
    serializer_alta = CrearFabricanteSerializer


@extend_schema_view(get=extend_schema(
    tags=[TAG], summary="Opciones de fabricantes para productos",
    description=(
        "Requiere crear_producto, editar_producto, crear_fabricante o editar_fabricante; no concede el listado. "
        "Solo activos; página vacía si la capacidad `fabricantes` está deshabilitada."
    ),
    parameters=[SEARCH, ACTIVO_OPCIONES], responses={200: FabricanteSerializer(many=True), **ERRORES},
))
class FabricanteOpcionesView(OpcionesNombradoView):
    modelo = Fabricante
    capacidad = "fabricantes"
    permisos_por_metodo = {"GET": ("crear_producto", "editar_producto", "crear_fabricante", "editar_fabricante")}
    serializer_class = FabricanteSerializer


@extend_schema_view(
    get=extend_schema(
        tags=[TAG], summary="Detalle de fabricante",
        description="Requiere listar_fabricantes o editar_fabricante. 404 si no pertenece al negocio.",
        responses={200: FabricanteSerializer, **ERRORES},
    ),
    patch=extend_schema(
        tags=[TAG], summary="Editar o desactivar fabricante",
        description=(
            "Requiere editar_fabricante y CSRF. Admite nombre y/o activo. Desactivar conserva las relaciones "
            "existentes con productos; no hay borrado."
        ),
        request=ActualizarFabricanteSerializer, responses={200: FabricanteSerializer, **ERRORES},
    ),
)
class FabricanteDetalleView(DetalleNombradoView):
    modelo = Fabricante
    capacidad = "fabricantes"
    permisos_por_metodo = {"GET": ("listar_fabricantes", "editar_fabricante"), "PATCH": "editar_fabricante"}
    serializer_lectura = FabricanteSerializer
    serializer_edicion = ActualizarFabricanteSerializer
