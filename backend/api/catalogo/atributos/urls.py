from django.urls import path

from .views import AtributoDetalleView, AtributosOpcionesView, AtributosView

urlpatterns = [
    path("", AtributosView.as_view(), name="atributos"),
    path("opciones/", AtributosOpcionesView.as_view(), name="atributos-opciones"),
    path("<int:atributo_id>/", AtributoDetalleView.as_view(), name="atributos-detalle"),
]
