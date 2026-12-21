from django.urls import path

from .views import ClienteDetalleView, ClientesView

urlpatterns = [
    path("clientes/", ClientesView.as_view(), name="clientes"),
    path("clientes/<int:id>/", ClienteDetalleView.as_view(), name="clientes-detalle"),
]
