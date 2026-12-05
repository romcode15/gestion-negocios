"""Revalidación del acceso persistido para servicios de catálogo de fase 4."""
from django.contrib.auth import get_user_model

from api.common.access import resolver_contexto_negocio


def contexto_actual(contexto, permiso):
    """Relee cuenta, membresía, rol y negocio; no confía en un contexto capturado antes de esperar."""
    usuario = get_user_model().objects.only("id", "is_active").filter(pk=contexto.membresia.usuario_id).first()
    return resolver_contexto_negocio(usuario, contexto.negocio.pk, permiso)
