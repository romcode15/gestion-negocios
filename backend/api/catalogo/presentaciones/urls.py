from django.urls import path

from .views import PresentacionDetalleView, PresentacionesOpcionesView, PresentacionesView

urlpatterns = [
    path("", PresentacionesView.as_view(), name="presentaciones"),
    path("opciones/", PresentacionesOpcionesView.as_view(), name="presentaciones-opciones"),
    path("<int:presentacion_id>/", PresentacionDetalleView.as_view(), name="presentaciones-detalle"),
]
