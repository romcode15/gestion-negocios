from django.urls import path

from .views import FabricanteDetalleView, FabricanteOpcionesView, FabricantesView

urlpatterns = [
    path("", FabricantesView.as_view(), name="fabricantes"),
    path("opciones/", FabricanteOpcionesView.as_view(), name="fabricantes-opciones"),
    path("<int:id>/", FabricanteDetalleView.as_view(), name="fabricantes-detalle"),
]
