from django.db.models import Q
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework.generics import ListCreateAPIView

from api.common.permissions import TienePermisoNegocio
from api.common.schema import ErrorSerializer
from negocios.models import Negocio
from .serializers import CrearSucursalSerializer, SucursalSerializer
from .services import exigir_administrador_general


@extend_schema_view(
    get=extend_schema(tags=["Sucursales"], summary="Listar sede principal y sucursales",
        description="Solo administrador general de la matriz. Lista paginada; cada local mantiene sus propios datos.",
        responses={200: SucursalSerializer(many=True), 403: ErrorSerializer}),
    post=extend_schema(tags=["Sucursales"], summary="Crear sucursal con administrador local",
        description="Solo matriz, sesión y CSRF. Cuenta nueva/existente; clave UUID estable en reintentos. Mismo cuerpo y clave devuelve el mismo local; otro cuerpo produce 409.",
        request=CrearSucursalSerializer, responses={201: SucursalSerializer, 400: ErrorSerializer, 403: ErrorSerializer, 409: ErrorSerializer}),
)
class SucursalesView(ListCreateAPIView):
    permission_classes = [TienePermisoNegocio]
    permisos_por_metodo = {"GET": "listar_sucursales", "POST": "crear_sucursal"}

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        exigir_administrador_general(self.contexto_negocio)

    def get_serializer_class(self):
        return CrearSucursalSerializer if self.request.method == "POST" else SucursalSerializer

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "contexto_negocio": getattr(self, "contexto_negocio", None)}

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Negocio.objects.none()
        matriz = self.contexto_negocio.negocio
        return Negocio.objects.filter(Q(pk=matriz.pk) | Q(matriz=matriz)).order_by("id")
