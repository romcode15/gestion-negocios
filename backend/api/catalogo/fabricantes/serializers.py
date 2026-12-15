from api.catalogo.nombrados import (
    ActualizarNombradoSerializer,
    CatalogoNombradoSerializer,
    CrearNombradoSerializer,
)
from catalogo.models import Fabricante

from .services import actualizar_fabricante, crear_fabricante


class FabricanteSerializer(CatalogoNombradoSerializer):
    class Meta(CatalogoNombradoSerializer.Meta):
        model = Fabricante


class CrearFabricanteSerializer(CrearNombradoSerializer):
    salida = FabricanteSerializer
    servicio_crear = crear_fabricante


class ActualizarFabricanteSerializer(ActualizarNombradoSerializer):
    salida = FabricanteSerializer
    servicio_actualizar = actualizar_fabricante
