from api.catalogo.nombrados import (
    ActualizarNombradoSerializer,
    CatalogoNombradoSerializer,
    CrearNombradoSerializer,
)
from catalogo.models import Marca

from .services import actualizar_marca, crear_marca


class MarcaSerializer(CatalogoNombradoSerializer):
    class Meta(CatalogoNombradoSerializer.Meta):
        model = Marca


class CrearMarcaSerializer(CrearNombradoSerializer):
    salida = MarcaSerializer
    servicio_crear = crear_marca


class ActualizarMarcaSerializer(ActualizarNombradoSerializer):
    salida = MarcaSerializer
    servicio_actualizar = actualizar_marca
