from django.urls import include, path


urlpatterns = [
    path("existencias/", include("api.inventario.stock.urls")),
    path("productos/<int:producto_id>/lotes/", include("api.inventario.lotes.urls")),
    path("productos/<int:producto_id>/transicion-lotes/", include("api.inventario.transicion_lotes.urls")),
    path("vencimientos/", include("api.inventario.vencimientos.urls")),
    path("", include("api.inventario.movimientos.urls")),
]
