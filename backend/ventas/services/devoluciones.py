"""Identificación explícita de lotes al devolver ventas históricas sin origen registrado."""
from collections.abc import Mapping
from rest_framework.exceptions import ValidationError

from api.inventario.ampliaciones import aplicar_devolucion_historica, normalizar_lotes_devolucion
from inventario.lotes import aplicar_asignaciones_lote

from .common import normalizar_entero


def normalizar_asignaciones_historicas(asignaciones):
    if asignaciones is None:
        return []
    if not isinstance(asignaciones, list) or len(asignaciones) > 100:
        raise ValidationError({"asignaciones_historicas": "Envía una lista de hasta 100 detalles."})
    resultado, vistos = [], set()
    for indice, fila in enumerate(asignaciones):
        prefijo = f"asignaciones_historicas.{indice}"
        if not isinstance(fila, Mapping):
            raise ValidationError({prefijo: "Envía un objeto con detalle_id y lotes."})
        errores = {prefijo + "." + c: "Campo no permitido." for c in fila.keys() - {"detalle_id", "lotes"}}
        errores.update({prefijo + "." + c: "Este campo es obligatorio." for c in {"detalle_id", "lotes"} - fila.keys()})
        if errores:
            raise ValidationError(errores)
        detalle_id = normalizar_entero(fila["detalle_id"], campo=prefijo + ".detalle_id")
        if detalle_id in vistos:
            raise ValidationError({prefijo + ".detalle_id": "No repitas detalles."})
        vistos.add(detalle_id)
        if not isinstance(fila["lotes"], list) or not fila["lotes"]:
            raise ValidationError({prefijo + ".lotes": "Identifica los lotes físicos a devolver."})
        try:
            lotes = normalizar_lotes_devolucion(fila["lotes"])
        except ValidationError as error:
            raise ValidationError({prefijo + "." + k: v for k, v in error.detail.items()}) from error
        resultado.append({"indice": indice, "detalle_id": detalle_id, "lotes": lotes})
    return resultado


def asignaciones_salida(detalle):
    for vinculo in detalle.vinculos_movimientos.all():
        if vinculo.operacion == "venta":
            return list(vinculo.movimiento.asignaciones_lote.all())
    return []


def preparar_devoluciones(detalles, productos, historicas):
    originales, requeridos = {}, set()
    for detalle in detalles:
        producto = productos.get(detalle.producto_id)
        if producto is None:
            raise ValidationError({"venta_id": "La venta no tiene productos coherentes para reponer."})
        asignaciones = asignaciones_salida(detalle)
        if detalle.origen_stock == "con_lotes" and not asignaciones:
            raise ValidationError({"venta_id": "Falta la trazabilidad original de la venta."})
        if asignaciones and sum(a.cantidad for a in asignaciones) != -detalle.cantidad_base_efectiva:
            raise ValidationError({"venta_id": "Las asignaciones originales no concilian con la venta."})
        originales[detalle.pk] = asignaciones
        if producto.control_lotes and not asignaciones:
            requeridos.add(detalle.pk)
    recibidos = {f["detalle_id"] for f in historicas}
    if requeridos - recibidos:
        raise ValidationError({"asignaciones_historicas": "Identifica los lotes físicos de todos los detalles históricos que ahora controlan lotes."})
    for fila in historicas:
        prefijo = f"asignaciones_historicas.{fila['indice']}"
        if fila["detalle_id"] not in requeridos:
            raise ValidationError({prefijo + ".detalle_id": "Selecciona un detalle histórico requerido de esta venta."})
        detalle = next(d for d in detalles if d.pk == fila["detalle_id"])
        if sum(f["valor"] for f in fila["lotes"]) != detalle.cantidad_base_efectiva:
            raise ValidationError({prefijo + ".lotes": "La suma debe coincidir exactamente con la cantidad base a devolver."})
    return originales


def devolver_lotes(movimiento, detalle, producto, originales, historicas):
    if originales:
        aplicar_asignaciones_lote(movimiento, [
            {"lote_id": a.lote_id, "cantidad": -a.cantidad, "origen_asignacion_id": a.pk} for a in originales
        ])
    elif producto.control_lotes:
        fila = next(f for f in historicas if f["detalle_id"] == detalle.pk)
        try:
            aplicar_devolucion_historica(movimiento, producto, fila["lotes"])
        except ValidationError as error:
            raise ValidationError({f"asignaciones_historicas.{fila['indice']}." + k: v for k, v in error.detail.items()}) from error


def snapshots_devolucion(detalle, producto):
    if detalle.cantidad_base is None and not producto.control_lotes:
        return None
    return {"presentacion_id": detalle.presentacion_id, "presentacion_nombre": detalle.presentacion_nombre,
            "unidad_operacion": detalle.unidad, "cantidad_operacion": detalle.cantidad,
            "factor_conversion": detalle.factor_efectivo}
