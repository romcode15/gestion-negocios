"""Relación del actor con un local para validar registros; no autoriza operaciones.

Los servicios siempre revalidan cuenta, membresía, rol y permisos actuales.
En un histórico existente la relación se conserva después de cambiar el rol.
"""
from .catalogo import ADMINISTRADOR_NEGOCIO
from .models import Membresia
from negocios.models import Negocio


def pertenece_al_local(usuario_id, negocio_id, *, historico=False):
    if not usuario_id or not negocio_id:
        return False
    if Membresia.objects.filter(usuario_id=usuario_id, negocio_id=negocio_id).exists():
        return True
    matriz_id = Negocio.objects.filter(pk=negocio_id).values_list("matriz_id", flat=True).first()
    if matriz_id is None:
        return False
    miembros = Membresia.objects.filter(usuario_id=usuario_id, negocio_id=matriz_id)
    if not historico:
        miembros = miembros.filter(rol__predefinido=True, rol__nombre=ADMINISTRADOR_NEGOCIO, rol__negocio_id=matriz_id)
    return miembros.exists()
