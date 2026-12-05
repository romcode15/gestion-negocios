from django.db.models import Q
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema, extend_schema_view
from rest_framework import generics
from rest_framework.exceptions import NotFound, ValidationError

from api.common.permissions import TienePermisoNegocio
from api.common.schema import ErrorSerializer
from catalogo.models import AtributoCategoria, Categoria, ConfiguracionProductos

from .serializers import (
    ActualizarAtributoSerializer,
    AtributoCategoriaSerializer,
    AtributoOpcionSerializer,
    CrearAtributoSerializer,
    FiltrosAtributosSerializer,
    FiltrosOpcionesAtributosSerializer,
)

TAG = "Atributos de categoría"
SEARCH = OpenApiParameter("search", OpenApiTypes.STR, description="Texto parcial de código o etiqueta; máximo 150.")
ERRORES = {400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer}


class AtributosMixin:
    permission_classes = [TienePermisoNegocio]

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["contexto_negocio"] = getattr(self, "contexto_negocio", None)
        context["categoria_id"] = self.kwargs.get("categoria_id")
        return context

    def categoria(self):
        # La categoría de la ruta debe ser del negocio autorizado: ajena o inexistente → 404.
        categoria = Categoria.objects.filter(negocio_id=self.contexto_negocio.negocio.pk,
                                             pk=self.kwargs["categoria_id"]).first()
        if categoria is None:
            raise NotFound()
        return categoria

    def filtros(self, serializer_class):
        serializer = serializer_class(data=self.request.query_params.dict(), query_params=self.request.query_params)
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data

    def buscar(self, queryset, search):
        return queryset.filter(Q(codigo__icontains=search) | Q(etiqueta__icontains=search)) if search else queryset


@extend_schema_view(
    get=extend_schema(
        tags=[TAG], summary="Listar atributos de la categoría",
        description="Requiere listar_categorias o editar_categoria. Incluye archivados; orden por id.",
        parameters=[SEARCH, OpenApiParameter("activo", OpenApiTypes.STR, enum=["true", "false"]),
                    OpenApiParameter("tipo", OpenApiTypes.STR, description="texto, decimal, booleano o seleccion."),
                    OpenApiParameter("obligatorio", OpenApiTypes.STR, enum=["true", "false"])],
        responses={200: AtributoCategoriaSerializer(many=True), **ERRORES},
    ),
    post=extend_schema(
        tags=[TAG], summary="Crear atributo de categoría",
        description=(
            "Requiere editar_categoria, CSRF y la capacidad `atributos`. Código único por categoría, incluso "
            "archivado; máximo 50 definiciones activas. Selección exige 1–50 opciones con al menos una activa."
        ),
        request=CrearAtributoSerializer,
        responses={201: AtributoCategoriaSerializer, 400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer},
    ),
)
class AtributosView(AtributosMixin, generics.ListCreateAPIView):
    permisos_por_metodo = {"GET": ("listar_categorias", "editar_categoria"), "POST": "editar_categoria"}

    def get_serializer_class(self):
        return CrearAtributoSerializer if self.request.method == "POST" else AtributoCategoriaSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return AtributoCategoria.objects.none()
        filtros = self.filtros(FiltrosAtributosSerializer)
        queryset = self.buscar(self.categoria().atributos.all(), filtros.get("search"))
        for campo in ("activo", "obligatorio", "tipo"):
            if campo in filtros:
                queryset = queryset.filter(**{campo: filtros[campo]})
        return queryset.order_by("id")

    def create(self, request, *args, **kwargs):
        self.categoria()
        return super().create(request, *args, **kwargs)


@extend_schema_view(get=extend_schema(
    tags=[TAG], summary="Opciones de atributos para completar productos",
    description=(
        "Requiere crear_producto, editar_producto o editar_categoria; no exige listar categorías. "
        "Solo definiciones activas con sus opciones activas; página vacía si la capacidad está apagada."
    ),
    parameters=[SEARCH, OpenApiParameter("activo", OpenApiTypes.STR, enum=["true"])],
    responses={200: AtributoOpcionSerializer(many=True), **ERRORES},
))
class AtributosOpcionesView(AtributosMixin, generics.ListAPIView):
    http_method_names = ["get", "head", "options"]
    permisos_por_metodo = {"GET": ("crear_producto", "editar_producto", "editar_categoria")}
    serializer_class = AtributoOpcionSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return AtributoCategoria.objects.none()
        filtros = self.filtros(FiltrosOpcionesAtributosSerializer)
        categoria = self.categoria()
        if not ConfiguracionProductos.objects.filter(negocio_id=categoria.negocio_id, atributos=True).exists():
            return AtributoCategoria.objects.none()
        return self.buscar(categoria.atributos.filter(activo=True), filtros.get("search")).order_by("id")


@extend_schema_view(
    get=extend_schema(tags=[TAG], summary="Detalle de atributo",
                      description="Requiere listar_categorias o editar_categoria.",
                      responses={200: AtributoCategoriaSerializer, **ERRORES}),
    patch=extend_schema(
        tags=[TAG], summary="Editar o archivar atributo",
        description=(
            "Requiere editar_categoria y CSRF. Admite etiqueta, obligatorio, activo y opciones; código y tipo "
            "solo mientras no existan valores (409 si los hay). Las opciones usadas se desactivan, no se quitan."
        ),
        request=ActualizarAtributoSerializer,
        responses={200: AtributoCategoriaSerializer, 400: ErrorSerializer, 403: ErrorSerializer,
                   404: ErrorSerializer, 409: ErrorSerializer},
    ),
)
class AtributoDetalleView(AtributosMixin, generics.RetrieveUpdateAPIView):
    http_method_names = ["get", "patch", "head", "options"]
    permisos_por_metodo = {"GET": ("listar_categorias", "editar_categoria"), "PATCH": "editar_categoria"}
    lookup_url_kwarg = "atributo_id"

    def get_serializer_class(self):
        return ActualizarAtributoSerializer if self.request.method == "PATCH" else AtributoCategoriaSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return AtributoCategoria.objects.none()
        return self.categoria().atributos.all()

    def get_object(self):
        if self.request.query_params:
            raise ValidationError({clave: ["Parámetro no permitido."] for clave in self.request.query_params})
        return super().get_object()
