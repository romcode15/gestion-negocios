from drf_spectacular.utils import extend_schema
from rest_framework import generics
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from api.common.permissions import TienePermisoNegocio
from api.common.schema import ErrorSerializer
from catalogo.configuracion import PERMISOS_LECTURA_CONFIGURACION, obtener_configuracion
from catalogo.models import ConfiguracionProductos

from .serializers import ActualizarConfiguracionSerializer, ConfiguracionProductosSerializer

TAG = "Configuración"


class ConfiguracionProductosView(generics.GenericAPIView):
    permission_classes = [TienePermisoNegocio]
    # Lectura con cualquier permiso operativo de configuración/catálogo/inventario/ventas;
    # nunca con permisos solo administrativos de roles o membresías.
    permisos_por_metodo = {
        "GET": tuple(sorted(PERMISOS_LECTURA_CONFIGURACION)),
        "PATCH": "editar_configuracion_productos",
    }
    http_method_names = ["get", "patch", "head", "options"]
    queryset = ConfiguracionProductos.objects.none()

    def get_serializer_class(self):
        return ActualizarConfiguracionSerializer if self.request.method == "PATCH" else ConfiguracionProductosSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["contexto_negocio"] = getattr(self, "contexto_negocio", None)
        return context

    @extend_schema(
        tags=[TAG], summary="Consultar configuración de productos",
        description=(
            "Requiere cualquiera de los permisos de configuración, catálogo, inventario o ventas. "
            "No crea registros al consultar. Incluye el catálogo cerrado `unidades_disponibles`."
        ),
        responses={200: ConfiguracionProductosSerializer, 400: ErrorSerializer, 403: ErrorSerializer},
    )
    def get(self, request, *args, **kwargs):
        if request.query_params:
            raise ValidationError({clave: ["Parámetro no permitido."] for clave in request.query_params})
        configuracion = obtener_configuracion(self.contexto_negocio)
        return Response(ConfiguracionProductosSerializer(configuracion).data)

    @extend_schema(
        tags=[TAG], summary="Modificar configuración de productos",
        description=(
            "Requiere editar_configuracion_productos y CSRF. Exige `version_esperada`; una versión distinta "
            "responde 409. Un cambio efectivo incrementa la versión una vez; repetir los mismos valores no la "
            "cambia. Vencimientos exige lotes. No se deshabilitan lotes/vencimientos mientras haya productos con "
            "ese control, ni se retiran unidades en uso: la respuesta 400 explica el procedimiento. "
            "Deshabilitar otras capacidades conserva los datos existentes."
        ),
        request=ActualizarConfiguracionSerializer,
        responses={200: ConfiguracionProductosSerializer, 400: ErrorSerializer, 403: ErrorSerializer,
                   409: ErrorSerializer},
    )
    def patch(self, request, *args, **kwargs):
        serializer = self.get_serializer(instance=None, data=request.data)
        serializer.is_valid(raise_exception=True)
        configuracion = serializer.update(None, serializer.validated_data)
        return Response(ConfiguracionProductosSerializer(configuracion).data)
