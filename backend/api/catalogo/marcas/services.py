"""Servicios de marcas; las reglas comunes están en api/catalogo/nombrados.py."""
from django.db import transaction

from api.catalogo.nombrados import actualizar_nombrado, crear_nombrado
from catalogo.models import Marca


@transaction.atomic
def crear_marca(contexto, *, nombre):
    return crear_nombrado(contexto, modelo=Marca, capacidad="marcas", permiso="crear_marca",
                          nombre=nombre, etiqueta="marcas")


@transaction.atomic
def actualizar_marca(contexto, marca_id, datos):
    return actualizar_nombrado(contexto, marca_id, datos, modelo=Marca, permiso="editar_marca",
                               etiqueta="marcas")
