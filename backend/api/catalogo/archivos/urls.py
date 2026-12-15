from django.urls import path

from .views import ArchivoContenidoView, ArchivoDetalleView, ArchivosView

urlpatterns = [
    path("", ArchivosView.as_view(), name="archivos"),
    path("<int:archivo_id>/", ArchivoDetalleView.as_view(), name="archivos-detalle"),
    path("<int:archivo_id>/contenido/", ArchivoContenidoView.as_view(), name="archivos-contenido"),
]
