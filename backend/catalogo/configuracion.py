"""Preparación y concurrencia de configuración; no implementa el PATCH de B5."""
from hashlib import sha256

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import connection, transaction
from rest_framework.exceptions import PermissionDenied

from accesos.catalogo import PERMISOS_NEGOCIO
from api.common.access import resolver_contexto_negocio

from .models import ConfiguracionProductos
from .validacion import MAX_ENTERO_SEGURO


PERMISOS_LECTURA_CONFIGURACION = frozenset(PERMISOS_NEGOCIO) - {
    "consultar_suscripcion", "solicitar_suscripcion", "listar_sucursales", "crear_sucursal", "listar_roles", "crear_rol", "listar_membresias", "crear_membresia", "asignar_rol",
}


@transaction.atomic
def preparar_configuracion(negocio):
    if negocio.pk is None or negocio._state.adding:
        raise ValidationError({"negocio": "Guarda el negocio antes de preparar configuración."})
    # full_clean puede detectar la unicidad antes del INSERT. Serializar evita
    # que dos preparadores produzcan ValidationError en lugar de obtener la fila.
    bloquear_configuracion(negocio.pk, exclusiva=True)
    configuracion, _ = ConfiguracionProductos.objects.get_or_create(negocio=negocio)
    return configuracion


def obtener_configuracion(contexto):
    # No confiar en permisos/is_active capturados al construir un contexto anterior.
    usuario = get_user_model().objects.filter(pk=contexto.membresia.usuario_id).first()
    actual = resolver_contexto_negocio(usuario, contexto.negocio.pk)
    if not actual.permisos & PERMISOS_LECTURA_CONFIGURACION:
        raise PermissionDenied()
    try:
        return ConfiguracionProductos.objects.get(negocio_id=actual.negocio.pk)
    except ConfiguracionProductos.DoesNotExist as error:
        raise ValidationError({"configuracion": "Falta preparar la configuración del negocio."}) from error


def bloquear_configuracion(negocio_id, *, exclusiva=False):
    """Primitiva interna: el llamador autoriza y revalida tras cualquier espera."""
    if not connection.in_atomic_block:
        raise RuntimeError("El bloqueo de configuración requiere transaction.atomic().")
    if connection.vendor != "postgresql":
        raise RuntimeError("El bloqueo de configuración requiere PostgreSQL.")
    if type(negocio_id) is not int or not 0 < negocio_id <= MAX_ENTERO_SEGURO or type(exclusiva) is not bool:
        raise ValidationError({"negocio": "Usa un ID de negocio válido y un modo booleano."})
    clave = int.from_bytes(sha256(f"gestion/config-productos/v1/{negocio_id}".encode("ascii")).digest()[:8], signed=True)
    funcion = "pg_advisory_xact_lock" if exclusiva else "pg_advisory_xact_lock_shared"
    with connection.cursor() as cursor:
        cursor.execute(f"SELECT {funcion}(%s)", [clave])
