from django.db.models import Q
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema, extend_schema_view
from rest_framework import generics
from rest_framework.exceptions import ValidationError

from api.common.permissions import TienePermisoNegocio
from api.common.schema import ErrorSerializer
from clientes.models import Cliente

from .serializers import ActualizarClienteSerializer, ClienteSerializer, CrearClienteSerializer, FiltrosClientesSerializer

TAG = "Clientes"
ERRORES = {400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer}
SEARCH = OpenApiParameter("search", OpenApiTypes.STR, description="Texto parcial de nombre, documento, teléfono o email; máximo 150.")
ACTIVO = OpenApiParameter("activo", OpenApiTypes.STR, enum=["true", "false"], description="Omitido incluye ambos estados.")


class ClientesMixin:
    permission_classes = [TienePermisoNegocio]

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["contexto_negocio"] = getattr(self, "contexto_negocio", None)
        return context

    def base_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Cliente.objects.none()
        return Cliente.objects.filter(negocio_id=self.contexto_negocio.negocio.pk).order_by("id")


@extend_schema_view(
    get=extend_schema(
        tags=[TAG], summary="Listar clientes",
        description="Requiere listar_clientes. Incluye activos e inactivos; orden por id.",
        parameters=[SEARCH, ACTIVO], responses={200: ClienteSerializer(many=True), **ERRORES},
    ),
    post=extend_schema(
        tags=[TAG], summary="Crear cliente",
        description="Requiere crear_cliente y CSRF. Documento opcional y único en el negocio. Nace activo.",
        request=CrearClienteSerializer, responses={201: ClienteSerializer, 400: ErrorSerializer, 403: ErrorSerializer},
    ),
)
class ClientesView(ClientesMixin, generics.ListCreateAPIView):
    permisos_por_metodo = {"GET": "listar_clientes", "POST": "crear_cliente"}

    def get_serializer_class(self):
        return CrearClienteSerializer if self.request.method == "POST" else ClienteSerializer

    def get_queryset(self):
        queryset = self.base_queryset()
        if getattr(self, "swagger_fake_view", False):
            return queryset
        filtros = FiltrosClientesSerializer(
            data=self.request.query_params.dict(), query_params=self.request.query_params,
        )
        filtros.is_valid(raise_exception=True)
        datos = filtros.validated_data
        if datos.get("search"):
            texto = datos["search"]
            queryset = queryset.filter(
                Q(nombre__icontains=texto) | Q(documento__icontains=texto)
                | Q(telefono__icontains=texto) | Q(email__icontains=texto),
            )
        if "activo" in datos:
            queryset = queryset.filter(activo=datos["activo"])
        return queryset


@extend_schema_view(
    get=extend_schema(
        tags=[TAG], summary="Detalle de cliente",
        description="Requiere listar_clientes o editar_cliente. 404 si no pertenece al negocio.",
        responses={200: ClienteSerializer, **ERRORES},
    ),
    patch=extend_schema(
        tags=[TAG], summary="Editar o desactivar cliente",
        description="Requiere editar_cliente y CSRF. Sin borrado: baja lógica con activo=false.",
        request=ActualizarClienteSerializer, responses={200: ClienteSerializer, **ERRORES},
    ),
)
class ClienteDetalleView(ClientesMixin, generics.RetrieveUpdateAPIView):
    http_method_names = ["get", "patch", "head", "options"]
    lookup_url_kwarg = "id"
    permisos_por_metodo = {"GET": ("listar_clientes", "editar_cliente"), "PATCH": "editar_cliente"}

    def get_serializer_class(self):
        return ActualizarClienteSerializer if self.request.method == "PATCH" else ClienteSerializer

    def get_queryset(self):
        return self.base_queryset()

    def get_object(self):
        if self.request.query_params:
            raise ValidationError({clave: ["Parámetro no permitido."] for clave in self.request.query_params})
        return super().get_object()
