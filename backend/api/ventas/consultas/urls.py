from django.urls import path

from .views import VentaDetalleView

# El GET de la colección `ventas/` vive en ListadoVentasMixin, compuesto por la vista de B5.
urlpatterns = [
    path("<int:venta_id>/", VentaDetalleView.as_view(), name="venta-detalle"),
]
