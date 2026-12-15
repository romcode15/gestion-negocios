"""Primitivas de lotes y saldos por lote. No autorizan: el servicio invocador lo hace.

El saldo por lote desglosa a Existencia; no es otro inventario. Orden de bloqueo del
contrato: configuración → productos → existencias → lotes/saldos por ID ascendente.
"""
from datetime import date
from decimal import Decimal

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import F, Q, Sum
from rest_framework.exceptions import ValidationError

from catalogo.models import ConfiguracionProductos, Producto, tiene_fraccion
from catalogo.validacion import texto_limpio
from inventario.models import AsignacionMovimientoLote, Existencia, Lote, SaldoLote
from inventario.operaciones import MAX_ENTERO_API, validar_rango_cantidad

CERO = Decimal("0.000")


def _exigir_transaccion():
    if not transaction.get_connection().in_atomic_block:
        raise transaction.TransactionManagementError("Las operaciones de lotes requieren una transacción externa.")


def _validar_id(valor, campo):
    if type(valor) is not int or not 0 < valor <= MAX_ENTERO_API:
        raise ValidationError({campo: "Usa un ID entero positivo válido."})


def _validar_dia(hoy):
    # type() y no isinstance(): un datetime no es un día de operación.
    if type(hoy) is not date:
        raise ValidationError({"fecha": "Usa una fecha válida, sin hora."})


def _producto_controlado(negocio_id, producto_id):
    """Relee la política persistida; una instancia anterior a un bloqueo puede estar vieja."""
    producto = Producto.objects.filter(pk=producto_id, negocio_id=negocio_id).first()
    if producto is None:
        raise ValidationError({"producto_id": "Selecciona un producto del negocio."})
    if not producto.control_lotes:
        raise ValidationError({"lotes": "El producto no controla lotes."})
    return producto


def _bloquear_existencia(negocio_id, producto_id):
    existencia = Existencia.objects.select_for_update().filter(negocio_id=negocio_id, producto_id=producto_id).first()
    if existencia is None:
        raise ValidationError({"producto_id": "Selecciona un producto del negocio."})
    return existencia


def filtro_vendible(*, control_vencimiento, hoy, prefijo=""):
    """Q de los lotes vendibles: la fecha vale durante todo el día de vencimiento."""
    vigente = Q(**{f"{prefijo}fecha_vencimiento__gte": hoy})
    if control_vencimiento:
        return vigente
    return vigente | Q(**{f"{prefijo}fecha_vencimiento__isnull": True})


def obtener_o_crear_lote(negocio_id, producto_id, *, codigo, fecha_vencimiento=None):
    """Devuelve el Lote identificado por (negocio, producto, código), con saldo preparado.

    Un lote nuevo empieza en cero. La fecha de un lote existente nunca se sobrescribe.
    Bloquea la Existencia, por lo que dos altas simultáneas obtienen el mismo lote.
    """
    _exigir_transaccion()
    _validar_id(negocio_id, "negocio_id")
    _validar_id(producto_id, "producto_id")
    try:
        codigo = texto_limpio(codigo)
    except DjangoValidationError as error:
        raise ValidationError({"codigo": error.messages}) from error
    if not isinstance(codigo, str) or not 1 <= len(codigo) <= 100:
        raise ValidationError({"codigo": "Ingresa un código de 1 a 100 caracteres."})
    if fecha_vencimiento is not None and type(fecha_vencimiento) is not date:
        raise ValidationError({"fecha_vencimiento": "Usa una fecha válida, sin hora."})

    with transaction.atomic():
        _bloquear_existencia(negocio_id, producto_id)
        producto = _producto_controlado(negocio_id, producto_id)
        if producto.control_vencimiento and fecha_vencimiento is None:
            raise ValidationError({"fecha_vencimiento": "Este producto exige fecha de vencimiento."})
        lote = Lote.objects.filter(negocio_id=negocio_id, producto_id=producto_id, codigo=codigo).first()
        if lote is not None:
            if lote.fecha_vencimiento != fecha_vencimiento:
                raise ValidationError({"fecha_vencimiento": "El lote ya existe con otra fecha de vencimiento."})
            return lote
        if fecha_vencimiento is not None and not producto.control_vencimiento and not (
            ConfiguracionProductos.objects.filter(negocio_id=negocio_id, vencimientos=True).exists()
        ):
            raise ValidationError({"fecha_vencimiento": "El negocio no tiene habilitados los vencimientos."})
        lote = Lote.objects.create(
            negocio_id=negocio_id, producto_id=producto_id, codigo=codigo, fecha_vencimiento=fecha_vencimiento,
        )
        SaldoLote.objects.create(negocio_id=negocio_id, producto_id=producto_id, lote=lote)
        return lote


def bloquear_saldos_lote(negocio_id, producto_id, lote_ids):
    """Devuelve lote_id → SaldoLote, bloqueados por lote ascendente. Bloquear antes la Existencia.

    Los IDs ajenos o inexistentes no aparecen; el llamador decide el error por campo.
    """
    _exigir_transaccion()
    ids = list(lote_ids)
    _validar_id(negocio_id, "negocio_id")
    _validar_id(producto_id, "producto_id")
    for lote_id in ids:
        _validar_id(lote_id, "lote_id")
    saldos = SaldoLote.objects.select_for_update(of=("self",)).select_related("lote").filter(
        negocio_id=negocio_id, producto_id=producto_id, lote_id__in=ids,
    ).order_by("lote_id")
    return {saldo.lote_id: saldo for saldo in saldos}


def aplicar_asignaciones_lote(movimiento, asignaciones):
    """Desglosa por lote un movimiento total recién aplicado en la misma transacción.

    `asignaciones`: lista de {lote_id, cantidad firmada en unidad base} y, solo para
    devoluciones, origen_asignacion_id o devolucion_historica. Deben sumar el delta del
    movimiento y dejar la suma de lotes igual a la Existencia. Devuelve las asignaciones
    creadas en orden de lote; ante un error no queda ningún cambio de lotes. El llamador
    no debe capturar el error sin revertir también el movimiento total.
    """
    _exigir_transaccion()
    asignaciones = list(asignaciones)
    if not asignaciones:
        raise ValidationError({"lotes": "Indica las cantidades por lote."})
    por_lote = {}
    for indice, asignacion in enumerate(asignaciones):
        lote_id, delta = asignacion.get("lote_id"), asignacion.get("cantidad")
        _validar_id(lote_id, f"lotes.{indice}.lote_id")
        validar_rango_cantidad(delta, f"lotes.{indice}.cantidad")
        if delta == 0:
            raise ValidationError({f"lotes.{indice}.cantidad": "La cantidad no puede ser cero."})
        if (movimiento.tipo == "entrada" and delta < 0) or (movimiento.tipo == "salida" and delta > 0):
            raise ValidationError({f"lotes.{indice}.cantidad": "El signo no corresponde al movimiento."})
        if lote_id in por_lote:
            raise ValidationError({f"lotes.{indice}.lote_id": "No repitas lotes."})
        por_lote[lote_id] = (indice, asignacion)
    if sum(a["cantidad"] for a in asignaciones) != movimiento.cantidad:
        raise ValidationError({"lotes": "La suma de lotes debe coincidir con la cantidad base."})

    negocio_id, producto_id = movimiento.negocio_id, movimiento.producto_id
    with transaction.atomic():
        existencia = _bloquear_existencia(negocio_id, producto_id)
        producto = _producto_controlado(negocio_id, producto_id)
        if existencia.cantidad != movimiento.saldo_posterior or movimiento.asignaciones_lote.exists():
            raise ValidationError({"lotes": "El movimiento ya no admite asignaciones."})
        saldos = bloquear_saldos_lote(negocio_id, producto_id, por_lote)
        creadas = []
        for lote_id in sorted(por_lote):
            indice, asignacion = por_lote[lote_id]
            saldo = saldos.get(lote_id)
            if saldo is None:
                raise ValidationError({f"lotes.{indice}.lote_id": "Selecciona un lote del producto."})
            delta = asignacion["cantidad"]
            if producto.unidad == Producto.Unidad.UNIDAD and tiene_fraccion(delta):
                raise ValidationError({f"lotes.{indice}.cantidad": "Esta unidad requiere cantidades enteras."})
            anterior, posterior = saldo.cantidad, saldo.cantidad + delta
            if posterior < 0:
                raise ValidationError({f"lotes.{indice}.cantidad": "Saldo insuficiente en el lote."})
            validar_rango_cantidad(posterior, f"lotes.{indice}.cantidad")
            if saldo.version >= MAX_ENTERO_API:
                raise ValidationError({"version_esperada": "Versión fuera de rango."})
            saldo.cantidad = posterior
            saldo.version += 1
            saldo.save(update_fields=["cantidad", "version"])
            creadas.append(AsignacionMovimientoLote.objects.create(
                negocio_id=negocio_id, producto_id=producto_id, movimiento=movimiento, lote=saldo.lote,
                cantidad=delta, saldo_anterior=anterior, saldo_posterior=posterior,
                codigo=saldo.lote.codigo, fecha_vencimiento=saldo.lote.fecha_vencimiento,
                origen_asignacion_id=asignacion.get("origen_asignacion_id"),
                devolucion_historica=asignacion.get("devolucion_historica", False),
            ))
        total = SaldoLote.objects.filter(negocio_id=negocio_id, producto_id=producto_id).aggregate(
            total=Sum("cantidad"))["total"]
        if total != existencia.cantidad:
            raise ValidationError({"lotes": "La suma de lotes no coincide con la existencia del producto."})
        return creadas


def disponibilidad_por_lotes(producto, *, hoy):
    """{fisica, vendible, no_vendible} en unidad base. Solo lectura, sin bloqueos.

    Considera fechas, no si el producto o su categoría están activos.
    """
    _validar_dia(hoy)
    if not producto.control_lotes:
        existencia = Existencia.objects.filter(negocio_id=producto.negocio_id, producto_id=producto.pk).first()
        fisica = vendible = existencia.cantidad if existencia else CERO
    else:
        totales = SaldoLote.objects.filter(negocio_id=producto.negocio_id, producto_id=producto.pk).aggregate(
            fisica=Sum("cantidad"),
            vendible=Sum("cantidad", filter=filtro_vendible(
                control_vencimiento=producto.control_vencimiento, hoy=hoy, prefijo="lote__")),
        )
        fisica, vendible = totales["fisica"] or CERO, totales["vendible"] or CERO
    return {"fisica": fisica, "vendible": vendible, "no_vendible": fisica - vendible}


def planificar_fefo(producto, cantidad_base, *, hoy):
    """Lista ordenada {lote_id, cantidad positiva}: vence antes, sin fecha al final, luego ID.

    Llamar dentro de la transacción y después de bloquear la Existencia. No reserva ni
    escribe; el llamador niega las cantidades al registrar una salida.
    """
    _exigir_transaccion()
    _validar_dia(hoy)
    validar_rango_cantidad(cantidad_base, "cantidad")
    if cantidad_base <= 0:
        raise ValidationError({"cantidad": "La cantidad debe ser positiva."})
    actual = _producto_controlado(producto.negocio_id, producto.pk)
    if actual.unidad == Producto.Unidad.UNIDAD and tiene_fraccion(cantidad_base):
        raise ValidationError({"cantidad": "Esta unidad requiere cantidades enteras."})
    candidatos = SaldoLote.objects.filter(
        filtro_vendible(control_vencimiento=actual.control_vencimiento, hoy=hoy, prefijo="lote__"),
        negocio_id=actual.negocio_id, producto_id=actual.pk, cantidad__gt=0,
    ).order_by(F("lote__fecha_vencimiento").asc(nulls_last=True), "lote_id").values_list("lote_id", "cantidad")
    plan, pendiente = [], cantidad_base
    for lote_id, disponible in candidatos:
        tomada = min(disponible, pendiente)
        plan.append({"lote_id": lote_id, "cantidad": tomada})
        pendiente -= tomada
        if not pendiente:
            return plan
    raise ValidationError({"cantidad": "Stock vendible insuficiente."})
