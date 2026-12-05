"""Vistas comunes de marcas y fabricantes; cada módulo fija modelo, permisos y documentación."""
from rest_framework import generics
from rest_framework.exceptions import ValidationError

from api.common.permissions import TienePermisoNegocio
from catalogo.models import ConfiguracionProductos

from .nombrados import FiltrosNombradoSerializer, FiltrosOpcionesNombradoSerializer


class BaseNombradoMixin:
    permission_classes = [TienePermisoNegocio]
    modelo = None
    capacidad = None

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["contexto_negocio"] = getattr(self, "contexto_negocio", None)
        return context

    def filtros(self, serializer_class):
        serializer = serializer_class(
            data=self.request.query_params.dict(), query_params=self.request.query_params,
        )
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data

    def base_queryset(self):
        return self.modelo.objects.filter(negocio_id=self.contexto_negocio.negocio.pk).order_by("id")


class ListaNombradoView(BaseNombradoMixin, generics.ListCreateAPIView):
    """GET listado administrativo (incluye inactivos) y POST de alta."""

    serializer_lectura = None
    serializer_alta = None

    def get_serializer_class(self):
        return self.serializer_alta if self.request.method == "POST" else self.serializer_lectura

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return self.modelo.objects.none()
        filtros = self.filtros(FiltrosNombradoSerializer)
        queryset = self.base_queryset()
        if filtros.get("search"):
            queryset = queryset.filter(nombre__icontains=filtros["search"])
        if "activo" in filtros:
            queryset = queryset.filter(activo=filtros["activo"])
        return queryset


class OpcionesNombradoView(BaseNombradoMixin, generics.ListAPIView):
    """Solo activos y solo si la capacidad está habilitada; no concede el listado administrativo."""

    http_method_names = ["get", "head", "options"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return self.modelo.objects.none()
        filtros = self.filtros(FiltrosOpcionesNombradoSerializer)
        habilitada = ConfiguracionProductos.objects.filter(
            negocio_id=self.contexto_negocio.negocio.pk, **{self.capacidad: True},
        ).exists()
        if not habilitada:
            # Capacidad apagada: página vacía, sin revelar ni habilitar escrituras.
            return self.modelo.objects.none()
        queryset = self.base_queryset().filter(activo=True)
        if filtros.get("search"):
            queryset = queryset.filter(nombre__icontains=filtros["search"])
        return queryset


class DetalleNombradoView(BaseNombradoMixin, generics.RetrieveUpdateAPIView):
    # Sin PUT ni DELETE: baja lógica mediante PATCH activo=false.
    http_method_names = ["get", "patch", "head", "options"]
    lookup_url_kwarg = "id"
    serializer_lectura = None
    serializer_edicion = None

    def get_serializer_class(self):
        return self.serializer_edicion if self.request.method == "PATCH" else self.serializer_lectura

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return self.modelo.objects.none()
        return self.base_queryset()

    def get_object(self):
        if self.request.query_params:
            raise ValidationError({clave: ["Parámetro no permitido."] for clave in self.request.query_params})
        return super().get_object()
