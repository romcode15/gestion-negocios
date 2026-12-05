"""Valores de atributos de un producto (#125).

Reglas sin pérdida silenciosa:
- Un valor nunca se borra: quitarlo (`valor: null`) o cambiar de categoría lo archiva y sigue visible
  en `atributos_archivados` del detalle.
- Cambiar de categoría con valores activos exige `archivar_atributos_anteriores: true`.
- Los obligatorios se exigen al crear y cuando el PATCH toca atributos o categoría; un obligatorio
  agregado después no invalida productos existentes, que lo muestran en `atributos_faltantes`.
- Desactivar una definición conserva los valores; vuelven a mostrarse si se reactiva.
"""
import re
from decimal import Decimal, InvalidOperation

from rest_framework.exceptions import ValidationError

from catalogo.models import AtributoCategoria, ValorAtributo
from catalogo.validacion import texto_limpio

_DECIMAL = re.compile(r"-?[0-9]+(?:\.[0-9]+)?")
COLUMNAS = ("valor_texto", "valor_decimal", "valor_booleano", "valor_opcion")


def _decimal(valor):
    if not isinstance(valor, str) or not _DECIMAL.fullmatch(valor):
        raise ValueError("Usa una cadena decimal sin coma ni exponentes.")
    try:
        numero = Decimal(valor)
    except InvalidOperation as error:  # pragma: no cover - el patrón ya lo impide
        raise ValueError("Usa una cadena decimal válida.") from error
    if -numero.as_tuple().exponent > 6:
        raise ValueError("Se excedió la precisión decimal permitida (6 decimales).")
    if abs(numero) >= Decimal(10) ** 12:
        raise ValueError("El valor está fuera de rango.")
    return numero.quantize(Decimal("0.000001"))


def convertir_valor(atributo, valor, anterior=None):
    """Devuelve las columnas tipadas para `valor` según la definición; ValueError con mensaje si no aplica."""
    columnas = dict.fromkeys(COLUMNAS)
    etiqueta_opcion = ""
    if atributo.tipo == "texto":
        if not isinstance(valor, str):
            raise ValueError("Envía texto.")
        texto = texto_limpio(valor)
        if not 1 <= len(texto) <= 255:
            raise ValueError("El texto debe tener entre 1 y 255 caracteres.")
        columnas["valor_texto"] = texto
    elif atributo.tipo == "decimal":
        columnas["valor_decimal"] = _decimal(valor)
    elif atributo.tipo == "booleano":
        if type(valor) is not bool:
            raise ValueError("Envía true o false.")
        columnas["valor_booleano"] = valor
    else:
        opciones = {o["codigo"]: o for o in atributo.opciones}
        conservada = anterior is not None and anterior.valor_opcion == valor
        if not isinstance(valor, str) or valor not in opciones or not (opciones[valor]["activo"] or conservada):
            raise ValueError("Selecciona una opción activa del atributo.")
        columnas["valor_opcion"] = valor
        etiqueta_opcion = opciones[valor]["etiqueta"]
    return columnas, etiqueta_opcion


def representar(valor):
    if valor.tipo == "texto":
        return valor.valor_texto
    if valor.tipo == "decimal":
        return f"{valor.valor_decimal:.6f}"
    if valor.tipo == "booleano":
        return valor.valor_booleano
    return valor.valor_opcion


def faltantes(producto, definiciones=None, valores=None):
    """Códigos de definiciones activas obligatorias de la categoría sin valor activo."""
    if definiciones is None:
        definiciones = list(AtributoCategoria.objects.filter(categoria_id=producto.categoria_id, activo=True))
    if valores is None:
        valores = list(producto.valores_atributo.filter(activo=True))
    con_valor = {v.atributo_id for v in valores if v.activo}
    return [d.codigo for d in definiciones if d.activo and d.obligatorio and d.pk not in con_valor]


def archivar_de_otra_categoria(producto, nueva_categoria_id, *, confirmar):
    """Antes de mover el producto: archiva (no borra) los valores activos de otra categoría si se confirmó."""
    anteriores = list(ValorAtributo.objects.select_for_update().filter(producto=producto, activo=True).exclude(
        atributo__categoria_id=nueva_categoria_id))
    if anteriores and not confirmar:
        raise ValidationError({"archivar_atributos_anteriores": [
            "El producto tiene valores de la categoría anterior. Envía true para archivarlos y conservarlos.",
        ]})
    for valor in anteriores:
        valor.activo = False
        valor.save(update_fields=["activo"])


def aplicar_valores(producto, entradas, *, configuracion, exigir_obligatorios=True):
    """Aplica `[{atributo_id, valor}]` al producto ya guardado y bloqueado. Todo o nada (transacción del llamador)."""
    entradas = entradas or []
    if entradas and not (configuracion and configuracion.atributos):
        raise ValidationError({"atributos": ["La capacidad de atributos está deshabilitada."]})
    existentes = {v.atributo_id: v for v in ValorAtributo.objects.select_for_update().filter(producto=producto)}
    # Con la capacidad apagada no se exigen obligatorios: el producto básico sigue funcionando como en Fase 2.
    exigir_obligatorios = exigir_obligatorios and bool(configuracion and configuracion.atributos)

    definiciones = {d.pk: d for d in AtributoCategoria.objects.filter(
        negocio_id=producto.negocio_id, categoria_id=producto.categoria_id)}
    errores, vistos = {}, set()
    for i, entrada in enumerate(entradas):
        atributo_id = entrada["atributo_id"]
        atributo = definiciones.get(atributo_id)
        if atributo_id in vistos:
            errores[f"atributos.{i}.atributo_id"] = ["No repitas el atributo."]
            continue
        vistos.add(atributo_id)
        if atributo is None or not atributo.activo:
            errores[f"atributos.{i}.atributo_id"] = ["Selecciona un atributo activo de la categoría del producto."]
            continue
        anterior = existentes.get(atributo_id)
        if entrada["valor"] is None:
            if atributo.obligatorio and exigir_obligatorios:
                errores[f"atributos.{i}.valor"] = ["El atributo es obligatorio."]
            elif anterior is not None and anterior.activo:
                anterior.activo = False
                anterior.save(update_fields=["activo"])
            continue
        try:
            columnas, etiqueta_opcion = convertir_valor(atributo, entrada["valor"], anterior)
        except ValueError as error:
            errores[f"atributos.{i}.valor"] = [str(error)]
            continue
        valor = anterior or ValorAtributo(negocio_id=producto.negocio_id, producto=producto, atributo=atributo)
        for campo, dato in columnas.items():
            setattr(valor, campo, dato)
        valor.tipo, valor.etiqueta, valor.opcion_etiqueta, valor.activo = (
            atributo.tipo, atributo.etiqueta, etiqueta_opcion, True)
        valor.save()
        existentes[atributo_id] = valor
    if errores:
        raise ValidationError(errores)
    if exigir_obligatorios:
        pendientes = faltantes(producto, [d for d in definiciones.values() if d.activo],
                               [v for v in existentes.values() if v.activo])
        if pendientes:
            raise ValidationError({"atributos": [f"Completa los atributos obligatorios: {', '.join(pendientes)}."]})
