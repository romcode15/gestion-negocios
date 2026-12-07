from django.urls import include, path

from .views import ProductoDetalleView, ProductoOperacionView, ProductoOpcionesView, ProductosView

app_name = "productos"
urlpatterns = [
    path("", ProductosView.as_view(), name="lista"),
    path("opciones/", ProductoOpcionesView.as_view(), name="opciones"),
    path("opciones/<int:producto_id>/", ProductoOperacionView.as_view(), name="opcion-operacion"),
    path("<int:producto_id>/", ProductoDetalleView.as_view(), name="detalle"),
    path("<int:producto_id>/presentaciones/", include("api.catalogo.presentaciones.urls")),
    path("<int:producto_id>/archivos/", include("api.catalogo.archivos.urls")),
]
