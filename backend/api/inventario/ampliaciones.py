"""Ampliaciones F4 de movimientos: cuerpo, conversión, valores esperados y desglose por lote.

Solo normaliza y calcula; autoriza y bloquea `api.inventario.services` en el orden del contrato.
Los errores usan rutas planas (`lotes.1.cantidad`) porque el manejador común no conserva índices.
"""
import re
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal, localcontext

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.exceptions import ValidationError

from catalogo.models import Presentacion
from catalogo.unidades import CODIGOS_UNIDAD, convertir_a_base
from catalogo.validacion import MAX_ENTERO_SEGURO, texto_limpio
from inventario.lotes import aplicar_asignaciones_lote, bloquear_saldos_lote, obtener_o_crear_lote
from inventario.operaciones import validar_rango_cantidad
from ventas.decimales import validar_decimal

from .exceptions import ConflictoInventario

MAX_LOTES = 100
CAMPO_NO_PERMITIDO = "Campo no permitido."
_PATRON_DECIMAL = re.compile(r"-?[0-9]+(?:\.[0-9]+)?")
_PATRON_FECHA = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
_ESCALA = Decimal("0.001")
_ESCALA_FACTOR = Decimal("0.000001")
_CAMPOS_LOTE = {
    "entrada": {"lote_id", "codigo", "fecha_vencimiento", "cantidad"},
    "salida": {"lote_id", "cantidad"},
    "ajuste": {"lote_id", "codigo", "fecha_vencimiento", "stock_objetivo"},
    "transicion": {"codigo", "fecha_vencimiento", "cantidad"},
}


@dataclass
class Ampliacion:
    presentacion_id: int | None = None
    unidad_operacion: str | None = None
    configuracion_version: int | None = None
    unidad_esperada: str | None = None
    factor_esperado: Decimal | None = None
    lotes: list = field(default_factory=list)

    @property
    def usa_conversion(self):
        return self.presentacion_id is not None or self.unidad_operacion is not None

    @property
    def usa_f4(self):
        return any(valor is not None for valor in (
            self.presentacion_id, self.unidad_operacion, self.configuracion_version, self.unidad_esperada,
            self.factor_esperado)) or bool(self.lotes)

    def para_huella(self):
        """Solo los campos enviados: una solicitud F2 conserva su huella."""
        datos = {}
        for campo in ("presentacion_id", "unidad_operacion", "configuracion_version", "unidad_esperada"):
            if getattr(self, campo) is not None:
                datos[campo] = getattr(self, campo)
        if self.factor_esperado is not None:
            datos["factor_esperado"] = format(self.factor_esperado, ".6f")
        if self.lotes:
            filas = []
            for fila in self.lotes:
                dato = {"valor": format(fila["valor"], ".3f")}
                if fila["lote_id"] is not None:
                    dato["lote_id"] = fila["lote_id"]
                else:
                    dato["codigo"] = fila["codigo"]
                    dato["fecha_vencimiento"] = fila["fecha_vencimiento"].isoformat() if fila["fecha_vencimiento"] else None
                filas.append(dato)
            # El orden recibido solo importa para los errores; la huella no depende de él.
            datos["lotes"] = sorted(filas, key=lambda f: (f.get("lote_id") or 0, f.get("codigo") or ""))
        return datos


def _entero(valor, campo, minimo):
    if type(valor) is not int or not minimo <= valor <= MAX_ENTERO_SEGURO:
        raise ValidationError({campo: "Envía un entero JSON dentro del rango permitido."})
    return valor


def _decimal(valor, campo, *, escala, positivo=False, no_negativo=False):
    if isinstance(valor, str) and _PATRON_DECIMAL.fullmatch(valor):
        valor = Decimal(valor)
    if not isinstance(valor, Decimal) or not valor.is_finite() or -valor.as_tuple().exponent > escala_digitos(escala):
        raise ValidationError({campo: "Envía una cadena decimal sin coma ni exponentes y con la precisión permitida."})
    if positivo and valor <= 0:
        raise ValidationError({campo: "Debe ser positivo."})
    if no_negativo and valor < 0:
        raise ValidationError({campo: "Debe ser mayor o igual a cero."})
    try:
        validar_decimal(valor.copy_abs(), campo=campo, digitos=18 if escala == _ESCALA_FACTOR else 14,
                        escala=escala_digitos(escala))
    except DjangoValidationError as error:
        raise ValidationError(error.message_dict) from error
    with localcontext() as contexto:
        contexto.prec = 48
        return valor.quantize(escala)


def escala_digitos(escala):
    return -escala.as_tuple().exponent


def _unidad(valor, campo):
    if not isinstance(valor, str) or str(valor) not in CODIGOS_UNIDAD:
        raise ValidationError({campo: "Selecciona una unidad válida."})
    return str(valor)


def _fecha(valor, campo):
    if valor is None or type(valor) is date:
        return valor
    if isinstance(valor, str) and _PATRON_FECHA.fullmatch(valor):
        try:
            return date.fromisoformat(valor)
        except ValueError:
            pass
    raise ValidationError({campo: "Usa una fecha válida AAAA-MM-DD."})


def _normalizar_lotes(tipo, lotes):
    if lotes is None:
        return []
    if not isinstance(lotes, (list, tuple)):
        raise ValidationError({"lotes": "Envía una lista de lotes."})
    if len(lotes) > MAX_LOTES:
        raise ValidationError({"lotes": f"Envía como máximo {MAX_LOTES} lotes."})
    campo_valor = "stock_objetivo" if tipo == "ajuste" else "cantidad"
    resultado, ids, codigos = [], set(), set()
    for indice, fila in enumerate(lotes):
        ruta = f"lotes.{indice}"
        if not isinstance(fila, dict):
            raise ValidationError({ruta: "Envía un objeto por lote."})
        desconocidos = {campo: CAMPO_NO_PERMITIDO for campo in fila if campo not in _CAMPOS_LOTE[tipo]}
        if desconocidos:
            raise ValidationError({f"{ruta}.{campo}": mensaje for campo, mensaje in desconocidos.items()})
        tiene_id, tiene_codigo = fila.get("lote_id") is not None, fila.get("codigo") is not None
        if tipo == "transicion" and not tiene_codigo:
            raise ValidationError({f"{ruta}.codigo": "Indica el código del lote."})
        if tiene_id == tiene_codigo:
            raise ValidationError({f"{ruta}.lote_id": "Indica lote_id o codigo, nunca ambos."})
        if tiene_id and "fecha_vencimiento" in fila and fila["fecha_vencimiento"] is not None:
            raise ValidationError({f"{ruta}.fecha_vencimiento": "La fecha solo acompaña a un lote nuevo por código."})
        if campo_valor not in fila:
            raise ValidationError({f"{ruta}.{campo_valor}": "Este campo es obligatorio."})
        if tiene_id:
            lote_id = _entero(fila["lote_id"], f"{ruta}.lote_id", 1)
            if lote_id in ids:
                raise ValidationError({f"{ruta}.lote_id": "No repitas lotes."})
            ids.add(lote_id)
            codigo, fecha = None, None
        else:
            lote_id = None
            try:
                codigo = texto_limpio(fila["codigo"])
            except DjangoValidationError as error:
                raise ValidationError({f"{ruta}.codigo": error.messages}) from error
            if not isinstance(codigo, str) or not 1 <= len(codigo) <= 100:
                raise ValidationError({f"{ruta}.codigo": "Ingresa un código de 1 a 100 caracteres."})
            if codigo in codigos:
                raise ValidationError({f"{ruta}.codigo": "No repitas lotes."})
            codigos.add(codigo)
            fecha = _fecha(fila.get("fecha_vencimiento"), f"{ruta}.fecha_vencimiento")
        valor = _decimal(fila[campo_valor], f"{ruta}.{campo_valor}", escala=_ESCALA,
                         positivo=tipo != "ajuste", no_negativo=tipo == "ajuste")
        validar_rango_cantidad(valor, f"{ruta}.{campo_valor}")
        resultado.append({"indice": indice, "lote_id": lote_id, "codigo": codigo, "fecha_vencimiento": fecha,
                          "valor": valor})
    return resultado


def normalizar_ampliacion(tipo, *, presentacion_id=None, unidad_operacion=None, configuracion_version_esperada=None,
                          unidad_esperada=None, factor_esperado=None, lotes=None):
    """Valida solo la forma de los campos F4; no consulta la base de datos."""
    amp = Ampliacion()
    if tipo == "ajuste":
        for campo, valor in (("presentacion_id", presentacion_id), ("unidad_operacion", unidad_operacion),
                             ("factor_esperado", factor_esperado)):
            if valor is not None:
                raise ValidationError({campo: "El ajuste siempre usa la unidad base."})
    if presentacion_id is not None:
        amp.presentacion_id = _entero(presentacion_id, "presentacion_id", 1)
    if unidad_operacion is not None:
        amp.unidad_operacion = _unidad(unidad_operacion, "unidad_operacion")
    if amp.presentacion_id is not None and amp.unidad_operacion is not None:
        raise ValidationError({"unidad_operacion": "No combines presentación y unidad de operación."})
    if configuracion_version_esperada is not None:
        amp.configuracion_version = _entero(configuracion_version_esperada, "configuracion_version_esperada", 0)
    if unidad_esperada is not None:
        amp.unidad_esperada = _unidad(unidad_esperada, "unidad_esperada")
    if factor_esperado is not None:
        amp.factor_esperado = _decimal(factor_esperado, "factor_esperado", escala=_ESCALA_FACTOR, positivo=True)
    amp.lotes = _normalizar_lotes(tipo, lotes)
    return amp


def exigir_esperados(amp, producto, *, controlado):
    """Con presentación, unidad de operación o lotes el cliente confirma configuración y unidad base."""
    if not (amp.usa_f4 or controlado):
        return
    faltantes = {}
    if amp.configuracion_version is None:
        faltantes["configuracion_version_esperada"] = "Envía la versión de configuración esperada."
    if amp.unidad_esperada is None:
        faltantes["unidad_esperada"] = "Envía la unidad base esperada."
    if amp.presentacion_id is not None and amp.factor_esperado is None:
        faltantes["factor_esperado"] = "Envía el factor esperado de la presentación."
    if faltantes:
        raise ValidationError(faltantes)


def comprobar_esperados(amp, producto, configuracion, presentacion):
    if amp.configuracion_version is not None and configuracion.version != amp.configuracion_version:
        raise ConflictoInventario("La configuración cambió. Revísala antes de volver a enviar.")
    if amp.unidad_esperada is not None and producto.unidad != amp.unidad_esperada:
        raise ConflictoInventario("La unidad base del producto cambió. Revísala antes de volver a enviar.")
    if presentacion is not None and amp.factor_esperado is not None and presentacion.factor != amp.factor_esperado:
        raise ConflictoInventario("El factor de la presentación cambió. Revísalo antes de volver a enviar.")


def obtener_presentacion(amp, producto, configuracion):
    if amp.presentacion_id is None:
        return None
    if not configuracion.presentaciones:
        raise ValidationError({"presentacion_id": "El negocio no tiene habilitadas las presentaciones."})
    presentacion = Presentacion.objects.select_for_update().filter(
        pk=amp.presentacion_id, negocio_id=producto.negocio_id, producto_id=producto.pk, activo=True,
    ).first()
    if presentacion is None:
        raise ValidationError({"presentacion_id": "Selecciona una presentación activa del producto."})
    return presentacion


def convertir(amp, producto, configuracion, presentacion, cantidad):
    """Devuelve (cantidad_base, snapshots sin signo). Sin conversión, la cantidad ya es base."""
    if not amp.usa_conversion:
        return cantidad, None
    if amp.unidad_operacion is not None and amp.unidad_operacion not in configuracion.unidades_habilitadas:
        raise ValidationError({"unidad_operacion": "La unidad no está habilitada en el negocio."})
    try:
        conversion = convertir_a_base(
            cantidad, unidad_base=producto.unidad, unidad_operacion=amp.unidad_operacion,
            factor_presentacion=presentacion.factor if presentacion else None,
        )
    except DjangoValidationError as error:
        campos = error.message_dict if hasattr(error, "message_dict") else {"cantidad": error.messages}
        raise ValidationError({"cantidad" if campo == "factor" else campo: mensajes
                               for campo, mensajes in campos.items()}) from error
    snapshots = {
        "presentacion": presentacion, "presentacion_nombre": presentacion.nombre if presentacion else None,
        "unidad_operacion": producto.unidad if presentacion else amp.unidad_operacion,
        "cantidad_operacion": cantidad, "factor_conversion": conversion.factor,
    }
    return conversion.cantidad_base, snapshots


def snapshot_base(producto, delta):
    """Operación en unidad base con ampliaciones: factor 1 y cantidad operativa igual al delta."""
    return {"presentacion": None, "presentacion_nombre": None, "unidad_operacion": producto.unidad,
            "cantidad_operacion": delta, "factor_conversion": Decimal("1.000000")}


def firmar(snapshots, delta):
    if snapshots is None:
        return None
    return dict(snapshots, cantidad_operacion=abs(snapshots["cantidad_operacion"]) * (1 if delta > 0 else -1))


def validar_suma(amp, cantidad_base):
    if not amp.lotes:
        raise ValidationError({"lotes": "Indica las cantidades por lote."})
    if sum(fila["valor"] for fila in amp.lotes) != cantidad_base:
        raise ValidationError({"lotes": "La suma de lotes debe coincidir con la cantidad base."})


def _remapear(error, indice):
    detalle = error.detail if isinstance(error.detail, dict) else {"lotes": error.detail}
    return ValidationError({
        (f"lotes.{indice}.{campo}" if campo in ("codigo", "fecha_vencimiento", "lote_id") else campo): mensajes
        for campo, mensajes in detalle.items()
    })


def resolver_lotes(amp, producto):
    """Identifica cada fila: crea los lotes nuevos por código y devuelve [(fila, lote_id)]."""
    resueltos = []
    for fila in amp.lotes:
        if fila["lote_id"] is not None:
            resueltos.append((fila, fila["lote_id"]))
            continue
        try:
            lote = obtener_o_crear_lote(
                producto.negocio_id, producto.pk, codigo=fila["codigo"], fecha_vencimiento=fila["fecha_vencimiento"],
            )
        except ValidationError as error:
            raise _remapear(error, fila["indice"]) from error
        resueltos.append((fila, lote.pk))
    return resueltos


def aplicar_entrada_salida(movimiento, amp, producto, *, signo):
    resueltos = resolver_lotes(amp, producto)
    return aplicar_asignaciones_lote(movimiento, [
        {"lote_id": lote_id, "cantidad": signo * fila["valor"]} for fila, lote_id in resueltos
    ])


def aplicar_ajuste(movimiento, amp, producto):
    resueltos = resolver_lotes(amp, producto)
    saldos = bloquear_saldos_lote(producto.negocio_id, producto.pk, [lote_id for _, lote_id in resueltos])
    asignaciones = []
    for fila, lote_id in resueltos:
        saldo = saldos.get(lote_id)
        if saldo is None:
            raise ValidationError({f"lotes.{fila['indice']}.lote_id": "Selecciona un lote del producto."})
        delta = fila["valor"] - saldo.cantidad
        if delta == 0:
            raise ValidationError({f"lotes.{fila['indice']}.stock_objetivo": "El objetivo debe cambiar el saldo del lote."})
        asignaciones.append({"lote_id": lote_id, "cantidad": delta})
    if sum(a["cantidad"] for a in asignaciones) != movimiento.cantidad:
        raise ValidationError({"stock_objetivo": "Los objetivos por lote no coinciden con el stock objetivo total."})
    return aplicar_asignaciones_lote(movimiento, asignaciones)


def normalizar_lotes_devolucion(lotes):
    """Forma de `{lote_id|codigo+fecha_vencimiento, cantidad}` en unidad base para una devolución histórica.

    Los errores salen como `lotes.N.campo`; el llamador (anulación de venta) antepone su propia ruta,
    por ejemplo `asignaciones_historicas.0.`.
    """
    return normalizar_ampliacion("entrada", lotes=lotes).lotes


def aplicar_devolucion_historica(movimiento, producto, lotes):
    """Desglosa la entrada de una anulación cuyo detalle original no tiene lotes.

    El actor identifica lotes físicos: nunca se crea un lote genérico ni sin fecha cuando el producto la
    exige. Deben sumar exactamente el delta del movimiento. Cada asignación queda marcada como
    `devolucion_historica`. Llamar dentro de la transacción de la anulación, después del movimiento total.
    """
    amp = Ampliacion(lotes=lotes)
    resueltos = resolver_lotes(amp, producto)
    return aplicar_asignaciones_lote(movimiento, [
        {"lote_id": lote_id, "cantidad": fila["valor"], "devolucion_historica": True} for fila, lote_id in resueltos
    ])
