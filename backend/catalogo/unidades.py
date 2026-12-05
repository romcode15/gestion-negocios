"""Unidades cerradas y conversión exacta del contrato F4, sin aproximaciones float."""
from dataclasses import dataclass
from decimal import Decimal, localcontext

from django.core.exceptions import ValidationError

from ventas.decimales import validar_decimal


UNIDADES = (
    ("unidad", "Unidad", "conteo", "1.000000"),
    ("kg", "Kilogramo", "masa", "1.000000"),
    ("g", "Gramo", "masa", "0.001000"),
    ("litro", "Litro", "volumen", "1.000000"),
    ("ml", "Mililitro", "volumen", "0.001000"),
    ("m", "Metro", "longitud", "1.000000"),
    ("cm", "Centímetro", "longitud", "0.010000"),
    ("mm", "Milímetro", "longitud", "0.001000"),
    ("m2", "Metro cuadrado", "superficie", "1.000000"),
    ("m3", "Metro cúbico", "volumen", "1000.000000"),
)
CODIGOS_UNIDAD = tuple(u[0] for u in UNIDADES)
_UNIDADES = {codigo: (dimension, Decimal(factor)) for codigo, _, dimension, factor in UNIDADES}


def unidades_iniciales():
    return ["unidad", "kg", "litro"]


@dataclass(frozen=True)
class Conversion:
    cantidad_base: Decimal
    factor: Decimal


def convertir_a_base(cantidad, *, unidad_base, unidad_operacion=None, factor_presentacion=None):
    validar_decimal(cantidad, campo="cantidad", digitos=14, escala=3, positivo=True)
    if not isinstance(unidad_base, str) or unidad_base not in _UNIDADES:
        raise ValidationError({"unidad_base": "Selecciona una unidad base válida."})
    if unidad_operacion is not None and factor_presentacion is not None:
        raise ValidationError({"unidad_operacion": "No combines unidad de operación y presentación."})
    with localcontext() as ctx:
        ctx.prec = 48
        if factor_presentacion is not None:
            factor = validar_decimal(factor_presentacion, campo="factor", digitos=18, escala=6, positivo=True)
        else:
            origen = unidad_operacion if unidad_operacion is not None else unidad_base
            if not isinstance(origen, str) or origen not in _UNIDADES:
                raise ValidationError({"unidad_operacion": "Selecciona una unidad válida."})
            dimension, referencia = _UNIDADES[origen]
            if dimension != _UNIDADES[unidad_base][0]:
                raise ValidationError({"unidad_operacion": "Las unidades tienen dimensiones incompatibles."})
            factor = referencia / _UNIDADES[unidad_base][1]
        resultado = cantidad * factor
        if resultado != resultado.quantize(Decimal("0.001")):
            raise ValidationError({"cantidad": "La conversión no es representable con tres decimales."})
        resultado = resultado.quantize(Decimal("0.001"))
        validar_decimal(resultado, campo="cantidad", digitos=14, escala=3, positivo=True)
        if unidad_base == "unidad" and resultado != resultado.to_integral_value():
            raise ValidationError({"cantidad": "La cantidad base debe ser entera para conteo."})
        return Conversion(resultado.quantize(Decimal("0.001")), factor.quantize(Decimal("0.000001")))
