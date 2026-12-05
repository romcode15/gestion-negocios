"""Reservas de códigos de barras (#125): únicas por negocio entre productos y presentaciones.

Una reserva nunca se reasigna a otro artículo, ni siquiera archivada. Cambiar o quitar el
código archiva la reserva anterior; el mismo artículo puede reactivar su propia reserva.
Llamar dentro de una transacción con el producto bloqueado por el servicio autorizado.
"""
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework.exceptions import ValidationError

from .models import CodigoBarras
from .validacion import texto_limpio

CODIGO_RESERVADO = "Este código de barras ya está reservado por otro artículo del negocio."


def normalizar_codigo(valor, *, campo="codigo_barras"):
    """Texto 1–100 recortado; conserva ceros iniciales, mayúsculas y minúsculas. `None` quita el código."""
    if valor is None:
        return None
    if not isinstance(valor, str):
        raise ValidationError({campo: ["Envía el código como texto o null."]})
    try:
        codigo = texto_limpio(valor)
    except DjangoValidationError as error:
        raise ValidationError({campo: error.messages}) from error
    if not 1 <= len(codigo) <= 100:
        raise ValidationError({campo: ["El código debe tener entre 1 y 100 caracteres."]})
    return codigo


def _reserva_activa(producto, presentacion):
    return CodigoBarras.objects.filter(
        producto_id=producto.pk, presentacion_id=presentacion.pk if presentacion else None, activo=True,
    ).first()


def codigo_activo(producto, presentacion=None):
    reserva = _reserva_activa(producto, presentacion)
    return reserva.codigo if reserva else None


def asignar_codigo(producto, codigo, *, presentacion=None, campo="codigo_barras"):
    """Deja `codigo` (ya normalizado o None) como reserva activa del producto base o de la presentación."""
    actual = _reserva_activa(producto, presentacion)
    if actual is not None and actual.codigo == codigo:
        return actual
    destino_presentacion = presentacion.pk if presentacion else None
    existente = None
    if codigo is not None:
        existente = CodigoBarras.objects.filter(negocio_id=producto.negocio_id, codigo=codigo).first()
        if existente is not None and (existente.producto_id, existente.presentacion_id) != (producto.pk, destino_presentacion):
            raise ValidationError({campo: [CODIGO_RESERVADO]})
    if actual is not None:
        actual.activo = False
        actual.save(update_fields=["activo"])
    if codigo is None:
        return None
    try:
        with transaction.atomic():
            if existente is not None:
                existente.activo = True
                existente.save(update_fields=["activo"])
                return existente
            return CodigoBarras.objects.create(
                negocio_id=producto.negocio_id, producto=producto, presentacion=presentacion, codigo=codigo,
            )
    except (IntegrityError, DjangoValidationError) as error:
        # Dos altas simultáneas del mismo código: la restricción única de PostgreSQL decide.
        if CodigoBarras.objects.filter(negocio_id=producto.negocio_id, codigo=codigo).exists():
            raise ValidationError({campo: [CODIGO_RESERVADO]}) from error
        raise
