from django.urls import path

from .views import TransicionLotesView

app_name = "transicion_lotes"
urlpatterns = [path("", TransicionLotesView.as_view(), name="transicion")]
