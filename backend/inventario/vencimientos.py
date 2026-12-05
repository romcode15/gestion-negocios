"""Corte diario único para consultas y escrituras de inventario."""
from datetime import date, datetime
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.utils import timezone


def fecha_operacion(ahora=None):
    ahora = timezone.now() if ahora is None else ahora
    if not isinstance(ahora, datetime) or timezone.is_naive(ahora):
        raise ValidationError({"fecha": "Usa un instante con zona horaria."})
    return ahora.astimezone(ZoneInfo("America/Guayaquil")).date()


def clasificar_vencimiento(fecha, *, hoy, dias_alerta):
    if type(hoy) is not date or (fecha is not None and type(fecha) is not date):
        raise ValidationError({"fecha": "Usa fechas válidas, sin hora."})
    if type(dias_alerta) is not int or not 0 <= dias_alerta <= 365:
        raise ValidationError({"dias_alerta": "Usa un entero de 0 a 365."})
    if fecha is None:
        return "sin_fecha"
    if fecha < hoy:
        return "vencido"
    return "proximo" if (fecha - hoy).days <= dias_alerta else "vigente"
