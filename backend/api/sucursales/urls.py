from django.urls import path
from .views import SucursalesView

urlpatterns = [path("sucursales/", SucursalesView.as_view(), name="sucursales")]
