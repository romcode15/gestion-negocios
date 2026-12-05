"""Consultas de catálogo para operar (#125), consumidas por inventario (B10) y ventas (B3).

No autorizan ni bloquean: el servicio que las llama resuelve permisos, configuración y
bloqueos en el orden del contrato. Toda conversión usa `convertir_a_base` (Decimal exacto).
"""
from dataclasses import dataclass
from decimal import Decimal

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.exceptions import ValidationError

from .models import CodigoBarras, Presentacion
from .unidades import convertir_a_base


@dataclass(frozen=True)
class Operacion:
    cantidad_base: Decimal
    factor: Decimal
    presentacion: Presentacion | None
    unidad_operacion: str


def resolver_operacion(producto, cantidad, *, configuracion, presentacion_id=None, unidad_operacion=None):
    """Convierte la cantidad pedida a unidad base del producto.

    - Con `presentacion_id`: la presentación debe ser del producto/negocio, estar activa y la
      capacidad `presentaciones` habilitada. Aporta su factor.
    - Con `unidad_operacion`: debe estar habilitada y tener la misma dimensión que la base.
    - Sin ambos: cantidad en unidad base, factor 1.
    Rechaza conversiones no representables en 14/3 o fraccionarias para conteo.
    """
    if presentacion_id is not None and unidad_operacion is not None:
        raise ValidationError({"unidad_operacion": ["No combines unidad de operación y presentación."]})
    presentacion = None
    factor_presentacion = None
    if presentacion_id is not None:
        presentacion = Presentacion.objects.filter(
            negocio_id=producto.negocio_id, producto_id=producto.pk, pk=presentacion_id, activo=True,
        ).first()
        if presentacion is None or not configuracion.presentaciones:
            raise ValidationError({"presentacion_id": ["Selecciona una presentación activa del producto."]})
        factor_presentacion = presentacion.factor
    if unidad_operacion is not None and unidad_operacion not in configuracion.unidades_habilitadas:
        raise ValidationError({"unidad_operacion": ["La unidad no está habilitada en el negocio."]})
    try:
        conversion = convertir_a_base(
            cantidad, unidad_base=producto.unidad, unidad_operacion=unidad_operacion,
            factor_presentacion=factor_presentacion,
        )
    except DjangoValidationError as error:
        raise ValidationError({campo: mensajes for campo, mensajes in error.message_dict.items()}) from error
    return Operacion(
        cantidad_base=conversion.cantidad_base, factor=conversion.factor, presentacion=presentacion,
        unidad_operacion=unidad_operacion or producto.unidad,
    )


def buscar_por_codigo(negocio_id, codigo):
    """Reserva activa del código exacto en el negocio, con producto y presentación; None si no existe."""
    return (
        CodigoBarras.objects.select_related("producto", "presentacion")
        .filter(negocio_id=negocio_id, codigo=codigo, activo=True).first()
    )
