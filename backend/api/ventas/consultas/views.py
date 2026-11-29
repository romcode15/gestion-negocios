from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import generics
from rest_framework.exceptions import ValidationError

from api.common.permissions import TienePermisoNegocio
from api.common.schema import ErrorSerializer
from api.ventas.serializers import VentaDetalleSerializer
from ventas.models import Venta

from .selectors import venta_con_detalle


@extend_schema_view(get=extend_schema(
    tags=["Ventas"], summary="Detalle de venta",
    description=(
        "Requiere registrar_venta, listar_ventas o anular_venta; no depende del listado. "
        "Muestra vendedor, líneas con los datos guardados al confirmar y la anulación, si existe. "
        "404 si la venta no pertenece al negocio."
    ),
    responses={200: VentaDetalleSerializer, 400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer},
))
class VentaDetalleView(generics.RetrieveAPIView):
    permission_classes = [TienePermisoNegocio]
    permisos_por_metodo = {"GET": ("registrar_venta", "listar_ventas", "anular_venta")}
    # Una venta confirmada no se edita ni borra: PUT/PATCH/DELETE responden 405.
    http_method_names = ["get", "head", "options"]
    serializer_class = VentaDetalleSerializer
    lookup_url_kwarg = "venta_id"

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Venta.objects.none()
        return venta_con_detalle(self.contexto_negocio)

    def get_object(self):
        # El detalle no declara parámetros de consulta.
        if self.request.query_params:
            raise ValidationError({clave: ["Parámetro no permitido."] for clave in self.request.query_params})
        return super().get_object()
