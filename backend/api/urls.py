from django.urls import include, path

urlpatterns = [
    path("negocios/<int:negocio_id>/", include("api.suscripciones.urls")),
    path("auth/", include("api.auth.urls")),
    path("plataforma/", include("api.plataforma.urls")),
    path("negocios/<int:negocio_id>/", include("api.sucursales.urls")),
    path("negocios/<int:negocio_id>/", include("api.roles.urls")),
    path("negocios/<int:negocio_id>/", include("api.membresias.urls")),
    path("negocios/<int:negocio_id>/", include("api.catalogo.urls")),
    path("negocios/<int:negocio_id>/", include("api.inventario.urls")),
    path("negocios/<int:negocio_id>/", include("api.ventas.urls")),
    path("negocios/<int:negocio_id>/", include("api.clientes.urls")),
]
