from django.urls import path

from .views import MarcaDetalleView, MarcaOpcionesView, MarcasView

urlpatterns = [
    path("", MarcasView.as_view(), name="marcas"),
    path("opciones/", MarcaOpcionesView.as_view(), name="marcas-opciones"),
    path("<int:id>/", MarcaDetalleView.as_view(), name="marcas-detalle"),
]
