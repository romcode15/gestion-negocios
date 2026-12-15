from django.urls import path

from .views import VencimientosView

app_name = "vencimientos"
urlpatterns = [path("", VencimientosView.as_view(), name="lista")]
