from django.urls import path
from .views import SuscripcionView

urlpatterns = [path('suscripcion/', SuscripcionView.as_view(), name='suscripcion')]
