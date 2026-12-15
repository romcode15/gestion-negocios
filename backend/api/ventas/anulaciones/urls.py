from django.urls import path

from .views import AnularVentaView
from .opciones import OpcionesLotesDevolucionView


urlpatterns = [
    path("<int:venta_id>/lotes-devolucion/opciones/", OpcionesLotesDevolucionView.as_view(), name="venta-lotes-devolucion-opciones"),
    path("<int:venta_id>/anulacion/", AnularVentaView.as_view(), name="venta-anulacion"),
]
