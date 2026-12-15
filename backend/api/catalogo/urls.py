from django.urls import include, path


urlpatterns = [
    path("categorias/", include("api.catalogo.categorias.urls")),
    path("productos/", include("api.catalogo.productos.urls")),
    path("configuracion/", include("api.catalogo.configuracion.urls")),
    path("marcas/", include("api.catalogo.marcas.urls")),
    path("fabricantes/", include("api.catalogo.fabricantes.urls")),
]
