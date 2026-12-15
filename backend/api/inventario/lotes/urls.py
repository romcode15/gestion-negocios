from django.urls import path

from .views import LoteDetalleView, LotesView

app_name = "lotes"
urlpatterns = [
    path("", LotesView.as_view(), name="lista"),
    path("<int:lote_id>/", LoteDetalleView.as_view(), name="detalle"),
]
