"""Preparación de ventas F4; comparte conversión y primitivas reales de inventario."""
from decimal import Decimal

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.exceptions import ValidationError

from catalogo.models import ConfiguracionProductos, Presentacion
from catalogo.unidades import convertir_a_base
from inventario.lotes import bloquear_saldos_lote, planificar_fefo
from inventario.models import SaldoLote

from .common import ConflictoVenta, normalizar_decimal, normalizar_entero, normalizar_unidad


CAMPOS_LINEA_F4 = {"presentacion_id", "unidad_esperada", "factor_esperado"}


def normalizar_linea_f4(linea, *, prefijo):
    normalizada = {}
    if "presentacion_id" in linea:
        normalizada["presentacion_id"] = (None if linea["presentacion_id"] is None else
            normalizar_entero(linea["presentacion_id"], campo=prefijo + ".presentacion_id"))
    if "unidad_esperada" in linea:
        normalizada["unidad_esperada"] = normalizar_unidad(linea["unidad_esperada"], campo=prefijo + ".unidad_esperada")
    if "factor_esperado" in linea:
        normalizada["factor_esperado"] = normalizar_decimal(linea["factor_esperado"], campo=prefijo + ".factor_esperado", digitos=18, escala=6, positivo=True)
    if normalizada.get("presentacion_id") is not None:
        faltantes = {prefijo + "." + c: "Este campo es obligatorio con presentación."
                     for c in ("unidad_esperada", "factor_esperado") if c not in normalizada}
        if faltantes:
            raise ValidationError(faltantes)
    return normalizada


def configuracion_para_venta(negocio_id, version):
    configuracion = ConfiguracionProductos.objects.filter(negocio_id=negocio_id).first()
    if configuracion is None:
        raise ValidationError({"configuracion": "Falta preparar la configuración del negocio."})
    if version is not None and configuracion.version != version:
        raise ConflictoVenta("La configuración cambió. Revisa los datos antes de confirmar.")
    return configuracion


def preparar_operacion(linea, producto, configuracion, *, hoy, f4):
    prefijo = f"detalles.{linea['indice']}"
    presentacion = None
    if linea.get("presentacion_id") is not None:
        if not configuracion.presentaciones:
            raise ValidationError({prefijo + ".presentacion_id": "Las presentaciones están deshabilitadas."})
        presentacion = Presentacion.objects.select_for_update().filter(
            pk=linea["presentacion_id"], producto_id=producto.pk, negocio_id=producto.negocio_id, activo=True,
        ).first()
        if presentacion is None:
            raise ValidationError({prefijo + ".presentacion_id": "Selecciona una presentación activa de este producto."})
    factor = presentacion.factor if presentacion else Decimal("1.000000")
    if (linea.get("unidad_esperada", producto.unidad) != producto.unidad or
        linea.get("factor_esperado", factor) != factor):
        raise ConflictoVenta("La unidad o el factor cambió. Revisa los datos antes de confirmar.")
    precio = presentacion.precio_venta if presentacion else producto.precio_venta
    if precio != linea["precio_unitario_esperado"]:
        raise ConflictoVenta("El precio de uno de los productos cambió. Revisa los precios antes de confirmar.")
    try:
        conversion = convertir_a_base(linea["cantidad"], unidad_base=producto.unidad,
            factor_presentacion=presentacion.factor if presentacion else None)
    except DjangoValidationError as error:
        raise ValidationError({prefijo + ".cantidad": error.messages}) from error
    plan = []
    if producto.control_lotes:
        # Bloqueo por ID antes de planificar por fecha: ambos órdenes tienen propósitos distintos.
        ids = SaldoLote.objects.filter(negocio_id=producto.negocio_id, producto_id=producto.pk).values_list("lote_id", flat=True)
        bloquear_saldos_lote(producto.negocio_id, producto.pk, ids)
        try:
            plan = planificar_fefo(producto, conversion.cantidad_base, hoy=hoy)
        except ValidationError as error:
            raise ValidationError({prefijo + ".cantidad": error.detail.get("cantidad", ["Stock vendible insuficiente."])}) from error
    ampliada = f4 or producto.control_lotes
    snapshots = None if not ampliada else {
        "presentacion": presentacion, "presentacion_nombre": presentacion.nombre if presentacion else None,
        "unidad_operacion": producto.unidad, "cantidad_operacion": -linea["cantidad"],
        "factor_conversion": conversion.factor,
    }
    return {"precio": precio, "cantidad_base": conversion.cantidad_base, "presentacion": presentacion,
            "factor": conversion.factor, "plan": plan, "snapshots": snapshots, "ampliada": ampliada}
