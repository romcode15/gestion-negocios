"""Servicios de fabricantes; las reglas comunes están en api/catalogo/nombrados.py."""
from django.db import transaction

from api.catalogo.nombrados import actualizar_nombrado, crear_nombrado
from catalogo.models import Fabricante


@transaction.atomic
def crear_fabricante(contexto, *, nombre):
    return crear_nombrado(contexto, modelo=Fabricante, capacidad="fabricantes", permiso="crear_fabricante",
                          nombre=nombre, etiqueta="fabricantes")


@transaction.atomic
def actualizar_fabricante(contexto, fabricante_id, datos):
    return actualizar_nombrado(contexto, fabricante_id, datos, modelo=Fabricante, permiso="editar_fabricante",
                               etiqueta="fabricantes")
