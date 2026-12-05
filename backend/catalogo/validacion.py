"""Validaciones relacionales compartidas; no sustituyen permisos o bloqueos del servicio."""
import unicodedata

from django.core.exceptions import ValidationError


MAX_ENTERO_SEGURO = 9007199254740991
HUELLA_VALIDA = r"^[0-9a-f]{64}$"
CODIGO_ATRIBUTO = r"^[a-z][a-z0-9_]{0,49}$"


def texto_limpio(valor):
    if not isinstance(valor, str):
        return valor
    valor = valor.strip()
    try:
        valor.encode("utf-8")
    except UnicodeEncodeError as error:
        raise ValidationError("Usa caracteres Unicode válidos.") from error
    if any(unicodedata.category(c).startswith("C") for c in valor):
        raise ValidationError("No se permiten caracteres de control.")
    return valor


def relacion_del_negocio(instancia, modelo, campo, *, producto_id=None):
    pk = getattr(instancia, campo + "_id")
    if pk is None:
        return None
    if type(pk) is not int or not 0 < pk <= MAX_ENTERO_SEGURO:
        raise ValidationError({campo: "Selecciona un ID entero positivo válido."})
    datos = modelo.objects.filter(pk=pk).values().first()
    if datos and (datos["negocio_id"] != instancia.negocio_id or (
        producto_id is not None and datos.get("producto_id") != producto_id
    )):
        raise ValidationError({campo: "Selecciona una referencia del mismo negocio y producto."})
    return datos


def conservar_identidad(instancia, *campos):
    if instancia.pk is None:
        return None
    anterior = type(instancia).objects.filter(pk=instancia.pk).values(*campos).first()
    if anterior and any(getattr(instancia, c) != anterior[c] for c in campos):
        raise ValidationError("La identidad de un registro existente no se puede cambiar.")
    return anterior
