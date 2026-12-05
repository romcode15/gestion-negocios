from django.urls import path

from .views import ConfiguracionProductosView

urlpatterns = [
    path("productos/", ConfiguracionProductosView.as_view(), name="configuracion-productos"),
]
