from django.http import FileResponse
from drf_spectacular.utils import OpenApiParameter, OpenApiResponse, OpenApiTypes, extend_schema, extend_schema_view
from rest_framework import generics
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.negotiation import DefaultContentNegotiation
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.response import Response

from api.common.access import resolver_contexto_negocio
from api.common.permissions import TienePermisoNegocio
from api.common.schema import ErrorSerializer
from catalogo import archivos as almacen
from catalogo.models import ArchivoProducto, Producto

from .serializers import (
    ActualizarArchivoSerializer,
    ArchivoProductoSerializer,
    CargarArchivoSerializer,
    FiltrosArchivosSerializer,
)
from .services import cargar_archivo

TAG = "Archivos de producto"
CAMPOS_CARGA = {"archivo", "tipo", "clave_operacion"}
# Margen para los límites y separadores multipart: se rechaza antes de leer el cuerpo completo.
MAX_CUERPO = almacen.LIMITES["documento"] + 256 * 1024
ERRORES = {400: ErrorSerializer, 403: ErrorSerializer, 404: ErrorSerializer}


class SinNegociacionDeRespuesta(DefaultContentNegotiation):
    """La descarga devuelve binario; un Accept de PDF/imagen no debe producir 406."""

    def select_renderer(self, request, renderers, format_suffix=None):
        return renderers[0], renderers[0].media_type


class ArchivosMixin:
    permission_classes = [TienePermisoNegocio]

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["contexto_negocio"] = getattr(self, "contexto_negocio", None)
        return context

    def producto(self):
        # Producto ajeno o inexistente → 404 sin revelar si existe.
        producto = Producto.objects.filter(negocio_id=self.contexto_negocio.negocio.pk,
                                           pk=self.kwargs["producto_id"]).first()
        if producto is None:
            raise NotFound()
        return producto

    def sin_parametros(self):
        if self.request.query_params:
            raise ValidationError({clave: ["Parámetro no permitido."] for clave in self.request.query_params})


@extend_schema_view(
    get=extend_schema(
        tags=[TAG], summary="Listar archivos del producto",
        description="Requiere listar_productos o editar_producto. Incluye inactivos; orden por id. Sin rutas ni URLs.",
        parameters=[OpenApiParameter("search", OpenApiTypes.STR, description="Texto parcial del nombre original."),
                    OpenApiParameter("activo", OpenApiTypes.STR, enum=["true", "false"])],
        responses={200: ArchivoProductoSerializer(many=True), **ERRORES},
    ),
    post=extend_schema(
        tags=[TAG], summary="Cargar imagen o documento (multipart)",
        description=(
            "Requiere editar_producto, CSRF y la capacidad `imagenes` o `documentos`. Cuerpo multipart/form-data "
            "con exactamente `archivo`, `tipo` (imagen|documento) y `clave_operacion` (UUID). Imagen JPEG/PNG/WebP "
            "hasta 5 MiB; documento PDF hasta 10 MiB, no cifrado y sin JavaScript, acciones ni adjuntos. Se valida "
            "el contenido real: SVG/HTML, extensión o MIME engañosos y archivos dañados → 400. Máximo 5 activos por "
            "tipo. Repetir la misma carga con la misma clave devuelve el registro original (201) sin duplicar; la "
            "misma clave con otra carga → 409."
        ),
        request={"multipart/form-data": CargarArchivoSerializer},
        responses={201: ArchivoProductoSerializer, 400: ErrorSerializer, 403: ErrorSerializer,
                   404: ErrorSerializer, 409: ErrorSerializer},
    ),
)
class ArchivosView(ArchivosMixin, generics.ListAPIView):
    permisos_por_metodo = {"GET": ("listar_productos", "editar_producto"), "POST": "editar_producto"}
    parser_classes = [MultiPartParser]
    serializer_class = ArchivoProductoSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return ArchivoProducto.objects.none()
        serializer = FiltrosArchivosSerializer(data=self.request.query_params.dict(),
                                               query_params=self.request.query_params)
        serializer.is_valid(raise_exception=True)
        filtros = serializer.validated_data
        queryset = self.producto().archivos.all()
        if filtros.get("search"):
            queryset = queryset.filter(nombre_original__icontains=filtros["search"])
        if "activo" in filtros:
            queryset = queryset.filter(activo=filtros["activo"])
        return queryset.order_by("id")

    def initial(self, request, *args, **kwargs):
        # Antes de autenticar: la comprobación CSRF lee el cuerpo, así que un cuerpo excesivo se rechaza
        # por su longitud declarada sin llegar a leerlo.
        if request.method == "POST":
            try:
                longitud = int(request.META.get("CONTENT_LENGTH") or 0)
            except ValueError:
                longitud = 0
            if longitud > MAX_CUERPO:
                raise ValidationError({"archivo": [
                    "El archivo supera el máximo permitido (10 MiB para PDF, 5 MiB para imagen).",
                ]})
        super().initial(request, *args, **kwargs)

    def post(self, request, *args, **kwargs):
        self.sin_parametros()
        if not request.content_type.startswith("multipart/form-data"):
            raise ValidationError({"non_field_errors": ["Envía el archivo como multipart/form-data."]})
        producto = self.producto()
        errores = {}
        for campo in sorted((set(request.data.keys()) | set(request.FILES.keys())) - CAMPOS_CARGA):
            errores[campo] = ["Campo no permitido."]
        for campo in CAMPOS_CARGA:
            valores = request.FILES.getlist(campo) if campo == "archivo" else request.data.getlist(campo)
            if campo == "archivo" and campo in request.data and campo not in request.FILES:
                errores[campo] = ["Envía un archivo binario, no texto."]
            elif not valores:
                errores[campo] = ["Este campo es requerido."]
            elif len(valores) > 1:
                errores[campo] = ["Envía un solo valor."]
        if errores:
            raise ValidationError(errores)
        tipo = request.data["tipo"]
        if tipo not in almacen.LIMITES:
            raise ValidationError({"tipo": ["Selecciona imagen o documento."]})
        registro = cargar_archivo(self.contexto_negocio, producto.pk, archivo=request.FILES["archivo"], tipo=tipo,
                                  clave_operacion=request.data["clave_operacion"])
        return Response(ArchivoProductoSerializer(registro).data, status=201)


@extend_schema_view(
    get=extend_schema(tags=[TAG], summary="Metadatos de archivo",
                      description="Requiere listar_productos o editar_producto.",
                      responses={200: ArchivoProductoSerializer, **ERRORES}),
    patch=extend_schema(
        tags=[TAG], summary="Dar de baja o reactivar archivo",
        description=(
            "Requiere editar_producto y CSRF. Solo acepta `activo`. La baja es lógica y conserva el contenido; "
            "reactivar respeta la capacidad y el máximo de 5 activos por tipo."
        ),
        request=ActualizarArchivoSerializer,
        responses={200: ArchivoProductoSerializer, **ERRORES},
    ),
)
class ArchivoDetalleView(ArchivosMixin, generics.RetrieveUpdateAPIView):
    http_method_names = ["get", "patch", "head", "options"]
    permisos_por_metodo = {"GET": ("listar_productos", "editar_producto"), "PATCH": "editar_producto"}
    parser_classes = [JSONParser]
    lookup_url_kwarg = "archivo_id"

    def get_serializer_class(self):
        return ActualizarArchivoSerializer if self.request.method == "PATCH" else ArchivoProductoSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return ArchivoProducto.objects.none()
        return self.producto().archivos.all()

    def get_object(self):
        self.sin_parametros()
        return super().get_object()


@extend_schema_view(get=extend_schema(
    tags=[TAG], summary="Descargar contenido privado",
    description=(
        "Requiere listar_productos o editar_producto; un archivo dado de baja solo con editar_producto. Responde "
        "como adjunto con el Content-Type validado, `X-Content-Type-Options: nosniff` y `Cache-Control: private, "
        "no-store`. Para vista previa, obtener el binario con la sesión y crear una URL de objeto del navegador."
    ),
    responses={(200, "application/octet-stream"): OpenApiResponse(OpenApiTypes.BINARY, description="Contenido."),
                **ERRORES},
))
class ArchivoContenidoView(ArchivosMixin, generics.GenericAPIView):
    http_method_names = ["get", "options"]
    permisos_por_metodo = {"GET": ("listar_productos", "editar_producto")}
    content_negotiation_class = SinNegociacionDeRespuesta
    queryset = ArchivoProducto.objects.none()

    def get(self, request, *args, **kwargs):
        self.sin_parametros()
        registro = self.producto().archivos.filter(pk=self.kwargs["archivo_id"]).first()
        if registro is None:
            raise NotFound()
        if not registro.activo:
            try:
                resolver_contexto_negocio(request.user, self.contexto_negocio.negocio.pk, "editar_producto")
            except PermissionDenied:
                raise PermissionDenied("Un archivo dado de baja solo se descarga con permiso para editar productos.")
        ruta = almacen.ruta_absoluta(registro.archivo.name)
        if ruta is None or not ruta.is_file():
            raise NotFound("El contenido del archivo no está disponible.")
        respuesta = FileResponse(open(ruta, "rb"), as_attachment=True, filename=registro.nombre_original,
                                 content_type=registro.mime)
        respuesta["X-Content-Type-Options"] = "nosniff"
        respuesta["Cache-Control"] = "private, no-store"
        respuesta["Content-Security-Policy"] = "default-src 'none'; sandbox"
        return respuesta
