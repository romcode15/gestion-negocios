from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import generics
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

from api.common.permissions import TienePermisoNegocio
from api.common.schema import ErrorSerializer
from catalogo.models import Producto
from inventario.models import TransicionLotes

from .serializers import TransicionLotesEntradaSerializer, TransicionLotesSerializer

TAG = "Lotes"


class TransicionLotesView(generics.GenericAPIView):
    permission_classes = [TienePermisoNegocio]
    serializer_class = TransicionLotesEntradaSerializer
    http_method_names = ["get", "post", "head", "options"]
    permisos_por_metodo = {"GET": ("transicionar_lotes", "consultar_existencias"), "POST": "transicionar_lotes"}

    def producto_id(self):
        """El ID de la ruta debe pertenecer al negocio: de lo contrario es 404, sin revelar nada."""
        pk = self.kwargs["producto_id"]
        if not Producto.objects.filter(pk=pk, negocio_id=self.contexto_negocio.negocio.pk).exists():
            raise NotFound()
        return pk

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["contexto_negocio"] = getattr(self, "contexto_negocio", None)
        return context

    @extend_schema(
        tags=[TAG], summary="Consultar la transición de un producto a lotes",
        description="Requiere transicionar_lotes o consultar_existencias. 404 si el producto no tiene transición.",
        responses={200: TransicionLotesSerializer, 403: ErrorSerializer, 404: ErrorSerializer},
    )
    def get(self, request, *args, **kwargs):
        if request.query_params:
            return Response(
                {"code": "validation_error", "detail": "Revisa los campos indicados.",
                 "errors": {clave: ["Parámetro no permitido."] for clave in request.query_params}}, status=400)
        transicion = TransicionLotes.objects.filter(
            negocio_id=self.contexto_negocio.negocio.pk, producto_id=self.producto_id(),
        ).select_related("usuario").prefetch_related("asignaciones").first()
        if transicion is None:
            raise NotFound()
        return Response(TransicionLotesSerializer(transicion, context=self.get_serializer_context()).data)

    @extend_schema(
        tags=[TAG], summary="Distribuir el stock existente entre lotes",
        description=(
            "Requiere sesión, CSRF y transicionar_lotes. Identifica el saldo físico actual en lotes sin aumentar "
            "el total, activa el control de lotes y deja una auditoría. Todos los campos son obligatorios; la suma "
            "de lotes debe igualar la existencia. Repetir la misma solicitud devuelve 201 con la transición original; "
            "una clave distinta sobre un producto ya transicionado es 409."
        ),
        request=TransicionLotesEntradaSerializer,
        responses={201: TransicionLotesSerializer, 400: ErrorSerializer, 403: ErrorSerializer,
                   404: ErrorSerializer, 409: ErrorSerializer},
    )
    def post(self, request, *args, **kwargs):
        producto_id = self.producto_id()
        serializer = self.get_serializer(data=request.data)
        serializer.context["producto_id"] = producto_id
        serializer.is_valid(raise_exception=True)
        transicion = serializer.save()
        return Response(TransicionLotesSerializer(transicion, context=self.get_serializer_context()).data, status=201)
