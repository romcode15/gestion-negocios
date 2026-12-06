import json
import re
from decimal import Decimal
from hashlib import sha256
from uuid import UUID

from django.contrib.auth import get_user_model
from django.core.exceptions import NON_FIELD_ERRORS, ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from psycopg.errors import UniqueViolation
from rest_framework.exceptions import ValidationError

from api.common.access import resolver_contexto_negocio
from catalogo.configuracion import bloquear_configuracion
from catalogo.models import ConfiguracionProductos, Producto, tiene_fraccion
from inventario.models import MovimientoInventario
from inventario.operaciones import (
    MAX_ENTERO_API, aplicar_delta_bloqueado, bloquear_existencias,
    validar_rango_cantidad as _validar_rango_decimal,
)

from . import ampliaciones
from .exceptions import ConflictoInventario


Tipo = MovimientoInventario.Tipo
_PERMISOS = {
    Tipo.ENTRADA: "registrar_entrada",
    Tipo.SALIDA: "registrar_salida",
    Tipo.AJUSTE: "ajustar_inventario",
}
_PATRON_DECIMAL = re.compile(r"-?[0-9]+(?:\.[0-9]+)?")
_ESCALA = Decimal("0.001")
_MAX_ENTERO_API = MAX_ENTERO_API
_PRODUCTO_INVALIDO = "Selecciona un producto activo del negocio."
_RESTRICCION_CLAVE = "movimiento_clave_unica_por_negocio"


def _normalizar_decimal(valor, campo):
    if isinstance(valor, str) and _PATRON_DECIMAL.fullmatch(valor):
        valor = Decimal(valor)
    if not isinstance(valor, Decimal) or not valor.is_finite():
        raise ValidationError({campo: "Envía una cadena decimal sin coma ni exponentes."})
    _validar_rango_decimal(valor, campo)
    return (valor or Decimal(0)).quantize(_ESCALA)


def _normalizar_cantidad(tipo, cantidad, stock_objetivo, version_esperada):
    if tipo == Tipo.AJUSTE:
        if cantidad is not None:
            raise ValidationError({"cantidad": "Para un ajuste envía el stock objetivo."})
        if type(version_esperada) is not int or not 0 <= version_esperada <= _MAX_ENTERO_API:
            raise ValidationError({"version_esperada": "Envía una versión entera no negativa dentro del rango."})
        objetivo = _normalizar_decimal(stock_objetivo, "stock_objetivo")
        if objetivo < 0:
            raise ValidationError({"stock_objetivo": "El stock objetivo debe ser mayor o igual a cero."})
        return objetivo, "stock_objetivo"

    if stock_objetivo is not None:
        raise ValidationError({"stock_objetivo": "El stock objetivo solo se usa en ajustes."})
    if version_esperada is not None and (
        type(version_esperada) is not int or not 0 <= version_esperada <= _MAX_ENTERO_API
    ):
        raise ValidationError({"version_esperada": "Envía una versión entera no negativa dentro del rango."})
    cantidad = _normalizar_decimal(cantidad, "cantidad")
    if cantidad <= 0:
        raise ValidationError({"cantidad": "La cantidad debe ser positiva."})
    return cantidad, "cantidad"


def _normalizar_clave(valor):
    if isinstance(valor, UUID):
        return valor
    if isinstance(valor, str):
        try:
            clave = UUID(valor)
        except ValueError:
            pass
        else:
            if str(clave) == valor.lower():
                return clave
    raise ValidationError({"clave_operacion": "Envía un UUID válido."})


def _normalizar_motivo(motivo):
    motivo = motivo.strip() if isinstance(motivo, str) else ""
    if not 1 <= len(motivo) <= 255 or "\x00" in motivo:
        raise ValidationError({"motivo": "Ingresa un motivo válido de hasta 255 caracteres."})
    try:
        motivo.encode("utf-8")
    except UnicodeEncodeError as error:
        raise ValidationError({"motivo": "Ingresa un motivo con caracteres válidos."}) from error
    return motivo


def _revalidar_contexto(contexto, permiso):
    usuario = get_user_model().objects.only("id", "is_active").filter(pk=contexto.membresia.usuario_id).first()
    return resolver_contexto_negocio(usuario, contexto.negocio.pk, permiso)


def _movimiento_confirmado(negocio_id, clave, usuario_id, huella):
    movimiento = MovimientoInventario.objects.filter(negocio_id=negocio_id, clave_operacion=clave).first()
    if movimiento is not None and (movimiento.usuario_id != usuario_id or movimiento.huella_solicitud != huella):
        raise ConflictoInventario("La clave de operación ya está asociada a otra solicitud.")
    return movimiento


def _es_colision_de_clave(error):
    if isinstance(error, IntegrityError):
        causa = error.__cause__
        return isinstance(causa, UniqueViolation) and causa.diag.constraint_name == _RESTRICCION_CLAVE

    # full_clean también detecta la restricción si la otra transacción confirmó antes del INSERT.
    errores = getattr(error, "error_dict", {})
    if set(errores) != {NON_FIELD_ERRORS}:
        return False
    return all(
        detalle.code == "unique_together"
        and (detalle.params or {}).get("model_class") is MovimientoInventario
        and (detalle.params or {}).get("unique_check") == ("negocio", "clave_operacion")
        for detalle in errores[NON_FIELD_ERRORS]
    )




@transaction.atomic
def registrar_movimiento(
    contexto, *, producto_id, tipo, motivo, clave_operacion,
    cantidad=None, stock_objetivo=None, version_esperada=None,
    presentacion_id=None, unidad_operacion=None, lotes=None,
    configuracion_version_esperada=None, unidad_esperada=None, factor_esperado=None,
):
    """Confirma un movimiento o devuelve la operación original de una repetición autorizada.

    Orden de bloqueo del contrato: configuración compartida → producto → existencia →
    presentación → lotes/saldos. Todo fallo posterior al total revierte la transacción completa.
    """
    if not isinstance(tipo, str) or tipo not in _PERMISOS:
        raise ValidationError({"tipo": "Selecciona entrada, salida o ajuste."})
    permiso = _PERMISOS[tipo]
    contexto = _revalidar_contexto(contexto, permiso)

    if type(producto_id) is not int or not 0 < producto_id <= _MAX_ENTERO_API:
        raise ValidationError({"producto_id": "Envía un ID de producto entero y positivo."})
    motivo = _normalizar_motivo(motivo)
    clave = _normalizar_clave(clave_operacion)
    valor, campo = _normalizar_cantidad(tipo, cantidad, stock_objetivo, version_esperada)
    amp = ampliaciones.normalizar_ampliacion(
        tipo, presentacion_id=presentacion_id, unidad_operacion=unidad_operacion, lotes=lotes,
        configuracion_version_esperada=configuracion_version_esperada, unidad_esperada=unidad_esperada,
        factor_esperado=factor_esperado,
    )
    negocio_id = contexto.negocio.pk
    usuario_id = contexto.membresia.usuario_id
    datos_normalizados = {
        "actor": usuario_id, "producto_id": producto_id, "tipo": tipo, "motivo": motivo, campo: format(valor, ".3f"),
    }
    if tipo == Tipo.AJUSTE or version_esperada is not None:
        datos_normalizados["version_esperada"] = version_esperada
    datos_normalizados.update(amp.para_huella())
    huella = sha256(json.dumps(datos_normalizados, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()

    bloquear_configuracion(negocio_id)
    producto = Producto.objects.select_for_update(of=("self",)).filter(
        pk=producto_id, negocio_id=negocio_id, activo=True, categoria__negocio_id=negocio_id, categoria__activo=True,
    ).first()
    existencia = bloquear_existencias(negocio_id, [producto_id]).get(producto_id)
    # Un cambio de permisos o de estado puede ocurrir mientras esperamos el bloqueo.
    contexto = _revalidar_contexto(contexto, permiso)
    anterior = _movimiento_confirmado(negocio_id, clave, usuario_id, huella)
    if anterior is not None:
        return anterior

    if producto is None or existencia is None:
        raise ValidationError({"producto_id": _PRODUCTO_INVALIDO})
    controlado = producto.control_lotes
    ampliaciones.exigir_esperados(amp, producto, controlado=controlado)
    if controlado and not amp.lotes:
        raise ValidationError({"lotes": "Indica las cantidades por lote."})
    if not controlado and amp.lotes:
        raise ValidationError({"lotes": "El producto no controla lotes."})
    if controlado and tipo != Tipo.AJUSTE and version_esperada is None:
        raise ValidationError({"version_esperada": "Envía la versión esperada del saldo."})
    configuracion = None
    if amp.usa_f4 or controlado:
        configuracion = ConfiguracionProductos.objects.filter(negocio_id=negocio_id).first()
        if configuracion is None:
            raise ValidationError({"configuracion": "Falta preparar la configuración del negocio."})
    presentacion = ampliaciones.obtener_presentacion(amp, producto, configuracion) if amp.usa_f4 else None
    if version_esperada is not None and version_esperada != existencia.version:
        raise ConflictoInventario("El saldo cambió. Consulta la existencia antes de volver a operar.")
    if configuracion is not None:
        ampliaciones.comprobar_esperados(amp, producto, configuracion, presentacion)

    snapshots = None
    if tipo != Tipo.AJUSTE:
        valor, snapshots = ampliaciones.convertir(amp, producto, configuracion, presentacion, valor)
    if producto.unidad == Producto.Unidad.UNIDAD and tiene_fraccion(valor):
        raise ValidationError({campo: "Esta unidad requiere cantidades enteras."})

    saldo_anterior = existencia.cantidad
    if tipo == Tipo.AJUSTE:
        delta = valor - saldo_anterior
        if delta == 0:
            raise ValidationError({campo: "El objetivo debe cambiar el saldo."})
    else:
        delta = -valor if tipo == Tipo.SALIDA else valor
    if controlado and tipo != Tipo.AJUSTE:
        ampliaciones.validar_suma(amp, valor)
    if snapshots is None and amp.usa_f4:
        snapshots = ampliaciones.snapshot_base(producto, delta)
    snapshots = ampliaciones.firmar(snapshots, delta)

    try:
        movimiento = aplicar_delta_bloqueado(
            contexto, existencia, tipo=tipo, delta=delta, motivo=motivo,
            clave_operacion=clave, huella_solicitud=huella, campo=campo, snapshots=snapshots,
        )
    except (IntegrityError, DjangoValidationError) as error:
        if _es_colision_de_clave(error):
            repetido = _movimiento_confirmado(negocio_id, clave, usuario_id, huella)
            if repetido is not None:
                return repetido
        raise
    if controlado:
        # Si falla el desglose se propaga el error: el movimiento total se revierte con él.
        if tipo == Tipo.AJUSTE:
            ampliaciones.aplicar_ajuste(movimiento, amp, producto)
        else:
            ampliaciones.aplicar_entrada_salida(movimiento, amp, producto, signo=1 if tipo == Tipo.ENTRADA else -1)
    return movimiento
