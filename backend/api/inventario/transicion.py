"""Transición auditada de stock previo a lotes (#130).

Identifica el saldo existente de un producto entre lotes sin aumentar el total: no crea movimientos,
incrementa la versión de la existencia una sola vez y deja el registro `TransicionLotes` con sus
asignaciones. Orden de bloqueo del contrato: configuración compartida → producto → existencia → lotes.
"""
import json
from hashlib import sha256

from django.db import transaction
from rest_framework.exceptions import ValidationError

from api.common.access import resolver_contexto_negocio
from catalogo.configuracion import bloquear_configuracion
from catalogo.models import ConfiguracionProductos, Producto
from inventario.lotes import obtener_o_crear_lote
from inventario.models import AsignacionTransicionLote, SaldoLote, TransicionLotes
from inventario.operaciones import MAX_ENTERO_API, bloquear_existencias

from .ampliaciones import _entero, _normalizar_lotes, _unidad
from .exceptions import ConflictoInventario
from .services import _normalizar_clave, _normalizar_motivo, _revalidar_contexto

PERMISO = "transicionar_lotes"
_PRODUCTO_INVALIDO = "Selecciona un producto activo del negocio."


def _remapear(error, indice):
    detalle = error.detail if isinstance(error.detail, dict) else {"lotes": error.detail}
    return ValidationError({
        (f"lotes.{indice}.{campo}" if campo in ("codigo", "fecha_vencimiento") else campo): mensajes
        for campo, mensajes in detalle.items()
    })


def _huella(actor, producto_id, **datos):
    contenido = {"actor": actor, "producto_id": producto_id, **datos}
    return sha256(json.dumps(contenido, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def _transicion_confirmada(negocio_id, clave, usuario_id, huella):
    anterior = TransicionLotes.objects.filter(negocio_id=negocio_id, clave_operacion=clave).first()
    if anterior is not None and (anterior.usuario_id != usuario_id or anterior.huella_solicitud != huella):
        raise ConflictoInventario("La clave de operación ya está asociada a otra solicitud.")
    return anterior


@transaction.atomic
def transicionar_stock_a_lotes(
    contexto, *, producto_id, version_esperada, configuracion_version_esperada, unidad_esperada,
    clave_operacion, motivo, control_vencimiento, lotes,
):
    """Confirma la transición o devuelve la original si es una repetición autorizada idéntica."""
    contexto = _revalidar_contexto(contexto, PERMISO)
    if type(producto_id) is not int or not 0 < producto_id <= MAX_ENTERO_API:
        raise ValidationError({"producto_id": "Envía un ID de producto entero y positivo."})
    version = _entero(version_esperada, "version_esperada", 0)
    version_configuracion = _entero(configuracion_version_esperada, "configuracion_version_esperada", 0)
    unidad = _unidad(unidad_esperada, "unidad_esperada")
    clave = _normalizar_clave(clave_operacion)
    motivo = _normalizar_motivo(motivo)
    if type(control_vencimiento) is not bool:
        raise ValidationError({"control_vencimiento": "Envía verdadero o falso."})
    if lotes is None:
        raise ValidationError({"lotes": "Envía la lista de lotes; usa [] si el saldo es cero."})
    filas = _normalizar_lotes("transicion", lotes)

    negocio_id, usuario_id = contexto.negocio.pk, contexto.membresia.usuario_id
    huella = _huella(
        usuario_id, producto_id, version_esperada=version, configuracion=version_configuracion, unidad=unidad,
        motivo=motivo, control_vencimiento=control_vencimiento,
        lotes=sorted(
            ({"codigo": f["codigo"], "fecha": f["fecha_vencimiento"].isoformat() if f["fecha_vencimiento"] else None,
              "cantidad": format(f["valor"], ".3f")} for f in filas),
            key=lambda f: f["codigo"],
        ),
    )

    bloquear_configuracion(negocio_id)
    producto = Producto.objects.select_for_update(of=("self",)).filter(
        pk=producto_id, negocio_id=negocio_id, activo=True, categoria__negocio_id=negocio_id, categoria__activo=True,
    ).first()
    existencia = bloquear_existencias(negocio_id, [producto_id]).get(producto_id)
    contexto = _revalidar_contexto(contexto, PERMISO)
    anterior = _transicion_confirmada(negocio_id, clave, usuario_id, huella)
    if anterior is not None:
        return anterior

    if producto is None or existencia is None:
        raise ValidationError({"producto_id": _PRODUCTO_INVALIDO})
    if TransicionLotes.objects.filter(producto_id=producto_id).exists() or producto.lotes.exists():
        raise ConflictoInventario("El producto ya tiene lotes: su política de trazabilidad es inmutable.")
    configuracion = ConfiguracionProductos.objects.filter(negocio_id=negocio_id).first()
    if configuracion is None:
        raise ValidationError({"configuracion": "Falta preparar la configuración del negocio."})
    if not configuracion.lotes:
        raise ValidationError({"configuracion": "El negocio no tiene habilitados los lotes."})
    if control_vencimiento and not configuracion.vencimientos:
        raise ValidationError({"control_vencimiento": "El negocio no tiene habilitados los vencimientos."})
    if configuracion.version != version_configuracion:
        raise ConflictoInventario("La configuración cambió. Revísala antes de volver a enviar.")
    if producto.unidad != unidad:
        raise ConflictoInventario("La unidad base del producto cambió. Revísala antes de volver a enviar.")
    if existencia.version != version:
        raise ConflictoInventario("El saldo cambió. Consulta la existencia antes de volver a distribuir.")
    if control_vencimiento:
        for fila in filas:
            if fila["fecha_vencimiento"] is None:
                raise ValidationError({f"lotes.{fila['indice']}.fecha_vencimiento": "Este producto exige fecha de vencimiento."})
    if sum((f["valor"] for f in filas), 0) != existencia.cantidad:
        raise ValidationError({"lotes": "La suma de lotes debe ser exactamente la existencia física actual."})

    if producto.control_lotes:
        # Producto creado ya con control y todavía sin lotes: solo se completa su política de vencimiento.
        if producto.control_vencimiento != control_vencimiento:
            producto.control_vencimiento = control_vencimiento
            producto.save(update_fields=["control_vencimiento"])
    else:
        producto.control_lotes, producto.control_vencimiento = True, control_vencimiento
        producto.save(update_fields=["control_lotes", "control_vencimiento"])

    transicion = TransicionLotes.objects.create(
        negocio_id=negocio_id, producto=producto, usuario_id=usuario_id, motivo=motivo, cantidad=existencia.cantidad,
        version_anterior=existencia.version, version_posterior=existencia.version + 1,
        control_vencimiento=control_vencimiento, clave_operacion=clave, huella_solicitud=huella,
    )
    for fila in sorted(filas, key=lambda f: f["codigo"]):
        try:
            lote = obtener_o_crear_lote(
                negocio_id, producto_id, codigo=fila["codigo"], fecha_vencimiento=fila["fecha_vencimiento"],
            )
        except ValidationError as error:
            raise _remapear(error, fila["indice"]) from error
        saldo = SaldoLote.objects.select_for_update().get(lote=lote)
        saldo.cantidad, saldo.version = fila["valor"], 1
        saldo.save(update_fields=["cantidad", "version"])
        AsignacionTransicionLote.objects.create(
            negocio_id=negocio_id, producto_id=producto_id, transicion=transicion, lote=lote,
            codigo=lote.codigo, fecha_vencimiento=lote.fecha_vencimiento, cantidad=fila["valor"],
        )
    existencia.version += 1
    existencia.save(update_fields=["version"])
    return transicion
