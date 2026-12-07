"""Paso B12 (#131) del dataset: 80 lotes reales, movimientos por lote y ventas con presentaciones.

Requiere la carga v1 y los pasos de catálogos (B5) y productos (B6). Conserva los 200 productos y las
40 ventas v1 sin reescribirlos. Todo pasa por los servicios reales con los usuarios DEMO:

1. Habilita lotes y vencimientos en los negocios que aún no los usan (solo si su configuración sigue como
   la dejó B5; si fue editada se detiene sin sobrescribir decisiones locales).
2. Distribuye el stock previo con la transición auditada (`transicionar_stock_a_lotes`): 66 lotes en
   productos v1 con fechas vencidas, próximas y futuras, y algunos productos solo con código de lote.
3. Marca los productos F4 con la transición (saldo cero) y les da stock con entradas reales por lote en
   una presentación (14 lotes).
4. Registra 9 ventas con presentaciones y varios lotes (FEFO), tres de ellas anuladas.

Las fechas son relativas a la `fecha_base` del primer paso (catálogos) y quedan guardadas en el
manifiesto: repetir el paso no las renueva ni escribe. Si el saldo local no permite el escenario, el paso
se detiene y revierte todo; nunca repone stock en silencio.
"""
from datetime import date, timedelta
from decimal import ROUND_DOWN, Decimal
from uuid import NAMESPACE_URL, uuid5

from django.contrib.auth import get_user_model
from django.core.management.base import CommandError
from rest_framework.exceptions import APIException, ValidationError

from api.catalogo.configuracion.services import actualizar_configuracion
from api.common.access import resolver_contexto_negocio
from api.inventario.services import registrar_movimiento
from api.inventario.transicion import transicionar_stock_a_lotes
from catalogo.models import ConfiguracionProductos, Presentacion, Producto
from desarrollo.models import CargaDesarrollo
from desarrollo.services import CLAVE
from inventario.models import AsignacionMovimientoLote, Existencia
from negocios.models import Negocio
from ventas.models import Venta
from ventas.services.anulacion import anular_venta
from ventas.services.confirmacion import confirmar_venta

from .catalogos import CLAVE_CATALOGOS
from .pasos import aplicar_paso
from .productos import CLAVE_PRODUCTOS

CLAVE_INVENTARIO = "gestion-negocios-demo-f4-inventario-v1"

# Lotes por negocio: total 80 = 20 tienda + 30 ferretería + 30 farmacia.
LOTES = {"tienda": 20, "ferreteria": 30, "farmacia": 30}

# Pesos para repartir el saldo; el lote vencido (primero) concentra la mayor parte, así el stock físico
# difiere del vendible.
PESOS = {1: (1,), 2: (3, 2), 3: (5, 3, 2), 4: (4, 3, 2, 1)}
# Días respecto de la fecha base según el número de lotes del producto: vencido (X), próximo (P), vigente (V).
DESFASES = {
    1: ((120, 240, 365),),
    2: ((6, 12, 20), (150, 200, 260)),
    3: ((-30, -7, -1), (6, 12, 20), (150, 200, 260)),
    4: ((-30, -7, -1), (6, 12, 20), (150, 200, 260), (330, 365, 400)),
}

# Entradas reales por lote en una presentación de los productos F4: (sku, presentación, unidades, lotes).
# Cada lote: (código, días desde la fecha base o None, cantidad base).
ENTRADAS = {
    "tienda": [
        ("F4-001", "Botella 500 ml", "40", True, [("F4-L1", 120, "8.000"), ("F4-L2", 240, "12.000")]),
        ("F4-003", "Saco 25 kg", "2", False, [("F4-L1", None, "30.000"), ("F4-L2", None, "20.000")]),
    ],
    "ferreteria": [
        ("F4-003", "Bolsa 500 g", "60", True, [("F4-L1", 120, "18.000"), ("F4-L2", 240, "12.000")]),
        ("F4-004", "Galón 3.785 L", "10", True, [("F4-L1", 100, "25.000"), ("F4-L2", 200, "12.850")]),
    ],
    "farmacia": [
        ("F4-001", "Frasco 250 ml", "80", True,
         [("F4-L1", 90, "8.000"), ("F4-L2", 150, "7.000"), ("F4-L3", 300, "5.000")]),
        ("F4-002", "Caja x10", "20", False, [("F4-L1", None, "120"), ("F4-L2", None, "80")]),
    ],
}

# Ventas nuevas: líneas (sku, presentación o None, cantidad) y si se anulan. DEMO-001 es un producto v1
# con cuatro lotes: 35 unidades cruzan el lote próximo y el vigente.
VENTAS = {
    "tienda": [
        ([("F4-001", "Botella 500 ml", "24.000"), ("DEMO-001", None, "35.000")], True),
        ([("F4-003", "Funda 500 g", "10.000")], False),
        ([("F4-001", "Paquete 6 botellas", "1.000"), ("F4-003", "Saco 25 kg", "1.000")], False),
    ],
    "ferreteria": [
        ([("F4-004", "Galón 3.785 L", "8.000"), ("F4-003", "Bolsa 500 g", "40.000")], True),
        ([("DEMO-001", None, "35.000")], False),
        ([("F4-004", "Cuarto 0.946 L", "4.000")], False),
    ],
    "farmacia": [
        ([("F4-001", "Frasco 1 L", "12.000"), ("F4-002", "Caja x100", "1.000")], True),
        ([("F4-001", "Frasco 250 ml", "20.000"), ("DEMO-001", None, "35.000")], False),
        ([("F4-002", "Caja x10", "6.000")], False),
    ],
}


def aplicar_inventario():
    """Devuelve (datos del paso, creado). Repetirlo no escribe; requiere v1, catálogos y productos."""
    return aplicar_paso(CLAVE_INVENTARIO, dependencias=[CLAVE, CLAVE_CATALOGOS, CLAVE_PRODUCTOS], ejecutar=_ejecutar)


def _detener(tipo, motivo):
    raise CommandError(
        f"No se aplicó {CLAVE_INVENTARIO} en el negocio DEMO {tipo}: {motivo} "
        "No se modificó ningún dato; revisa la causa o usa una base local nueva.",
    )


def _clave(ruta):
    return uuid5(NAMESPACE_URL, CLAVE_INVENTARIO + "/" + ruta)


def _contexto(base, tipo, usuario):
    negocio = Negocio.objects.filter(pk=base["negocios"][tipo]["id"]).first()
    cuenta = get_user_model().objects.filter(pk=base["usuarios"][usuario]).first()
    try:
        return resolver_contexto_negocio(cuenta, negocio.pk)
    except (APIException, AttributeError):
        _detener(tipo, f"{usuario} ya no tiene acceso al negocio.")


def _habilitar_lotes(contexto, tipo):
    configuracion = ConfiguracionProductos.objects.filter(negocio_id=contexto.negocio.pk).first()
    if configuracion is None:
        _detener(tipo, "falta su configuración de productos.")
    if configuracion.lotes and configuracion.vencimientos:
        return configuracion
    if configuracion.version != 1:
        # Respetar decisiones locales: B5 deja la versión en 1; otra versión indica ediciones propias.
        _detener(tipo, f"su configuración fue modificada localmente (versión {configuracion.version}); "
                       "habilita lotes y vencimientos tú mismo y vuelve a ejecutar.")
    return actualizar_configuracion(contexto, {"version_esperada": 1, "lotes": True, "vencimientos": True})


def _repartir(total, n, unidad):
    escala = Decimal("1") if unidad == "unidad" else Decimal("0.001")
    pesos = PESOS[n]
    partes = [(total * peso / sum(pesos)).quantize(escala, rounding=ROUND_DOWN) for peso in pesos[:-1]]
    partes.append(total - sum(partes))
    return partes if all(parte > 0 for parte in partes) else None


def _planear_distribucion(tipo, base, objetivo):
    """Elige productos v1 y reparte su saldo actual; no crea ni repone stock."""
    plan, restantes = [], objetivo
    activos = Producto.objects.filter(
        pk__in=base["negocios"][tipo]["productos"].values(), activo=True, control_lotes=False,
    ).order_by("sku")
    existencias = {e.producto_id: e for e in Existencia.objects.filter(producto__in=activos)}
    for producto in activos:
        if restantes == 0:
            break
        existencia = existencias[producto.pk]
        n = min(restantes, 4 if len(plan) < 4 else 3)
        partes = None
        while n >= 1 and partes is None:
            partes = _repartir(existencia.cantidad, n, producto.unidad)
            if partes is None:
                n -= 1
        if partes is None:
            continue
        plan.append((producto, existencia, partes))
        restantes -= n
    if restantes:
        _detener(tipo, f"el saldo local solo permite {objetivo - restantes} de {objetivo} lotes; "
                       "no se repone stock automáticamente.")
    return plan


def _filas_transicion(ordinal, producto, partes, base_fecha):
    # Un producto de cada cuatro solo identifica el lote por código, sin fecha.
    con_fecha = ordinal % 4 != 3
    desfases = DESFASES[len(partes)]
    return con_fecha, [
        {"codigo": f"L{j + 1}-{producto.sku}", "cantidad": format(parte, "f"),
         "fecha_vencimiento": (base_fecha + timedelta(days=desfases[j][ordinal % 3])).isoformat() if con_fecha else None}
        for j, parte in enumerate(partes)
    ]


def _transicionar(contexto, producto, existencia, filas, con_fecha, clave, configuracion):
    transicion = transicionar_stock_a_lotes(
        contexto, producto_id=producto.pk, version_esperada=existencia.version,
        configuracion_version_esperada=configuracion.version, unidad_esperada=producto.unidad,
        clave_operacion=clave, motivo="Distribución inicial en lotes DEMO F4",
        control_vencimiento=con_fecha, lotes=filas,
    )
    return transicion, [a.lote_id for a in transicion.asignaciones.all()]


def _linea_venta(producto, presentacion, cantidad):
    precio = presentacion.precio_venta if presentacion else producto.precio_venta
    linea = {"producto_id": producto.pk, "cantidad": cantidad, "precio_unitario_esperado": format(precio, ".2f")}
    if presentacion:
        linea.update({"presentacion_id": presentacion.pk, "unidad_esperada": producto.unidad,
                      "factor_esperado": format(presentacion.factor, "f")})
    return linea


def _ejecutar():
    base = CargaDesarrollo.objects.get(clave=CLAVE).datos
    fecha_base = CargaDesarrollo.objects.get(clave=CLAVE_CATALOGOS).datos["fecha_base"]
    inicio = date.fromisoformat(fecha_base)
    referencias = {key: [] for key in (
        "inventario.Lote", "inventario.TransicionLotes", "inventario.MovimientoInventario",
        "ventas.Venta", "ventas.AnulacionVenta",
    )}
    for tipo in LOTES:
        admin = _contexto(base, tipo, f"seed_admin_{tipo}")
        vendedor = _contexto(base, tipo, f"seed_vendedor_{tipo}")
        anulador = _contexto(base, tipo, "seed_compartido") if tipo == "farmacia" else admin
        negocio_id = admin.negocio.pk
        productos_f4 = {p.sku: p for p in Producto.objects.filter(negocio_id=negocio_id, sku__startswith="F4-")}
        if not productos_f4 or Producto.objects.filter(negocio_id=negocio_id, control_lotes=True).exclude(
                sku__startswith="F4-").exists():
            _detener(tipo, "faltan los productos F4 de B6 o ya hay productos v1 con lotes locales.")
        try:
            configuracion = _habilitar_lotes(admin, tipo)
            lotes_entradas = sum(len(e[4]) for e in ENTRADAS[tipo])
            lotes_negocio = []
            # 2) Productos v1: transición auditada con su saldo actual.
            for ordinal, (producto, existencia, partes) in enumerate(_planear_distribucion(tipo, base, LOTES[tipo] - lotes_entradas)):
                con_fecha, filas = _filas_transicion(ordinal, producto, partes, inicio)
                transicion, lotes = _transicionar(admin, producto, existencia, filas, con_fecha,
                                                  _clave(f"{tipo}/transicion/{producto.sku}"), configuracion)
                referencias["inventario.TransicionLotes"].append(transicion.pk)
                lotes_negocio.extend(lotes)
            # 3) Productos F4: se marcan con saldo cero y reciben stock por entradas reales de presentación.
            for sku, nombre, unidades, con_fecha, lotes in ENTRADAS[tipo]:
                producto = productos_f4[sku]
                existencia = Existencia.objects.get(producto=producto)
                if existencia.cantidad != 0:
                    _detener(tipo, f"{sku} ya tiene stock local; el escenario esperaba saldo cero.")
                if not producto.control_lotes:
                    transicion, _ = _transicionar(admin, producto, existencia, [], con_fecha,
                                                  _clave(f"{tipo}/transicion/{sku}"), configuracion)
                    referencias["inventario.TransicionLotes"].append(transicion.pk)
                    producto.refresh_from_db()
                    configuracion.refresh_from_db()
                presentacion = Presentacion.objects.get(producto=producto, nombre=nombre, activo=True)
                movimiento = registrar_movimiento(
                    admin, producto_id=producto.pk, tipo="entrada", cantidad=Decimal(unidades),
                    motivo="Entrada inicial por lote DEMO F4", clave_operacion=_clave(f"{tipo}/entrada/{sku}"),
                    presentacion_id=presentacion.pk, configuracion_version_esperada=configuracion.version,
                    version_esperada=Existencia.objects.get(producto=producto).version,
                    unidad_esperada=producto.unidad, factor_esperado=presentacion.factor,
                    lotes=[{"codigo": codigo, "cantidad": cantidad,
                            "fecha_vencimiento": (inicio + timedelta(days=dias)).isoformat() if dias is not None else None}
                           for codigo, dias, cantidad in lotes],
                )
                referencias["inventario.MovimientoInventario"].append(movimiento.pk)
                lotes_negocio.extend(AsignacionMovimientoLote.objects.filter(movimiento=movimiento).values_list("lote_id", flat=True))
            if len(set(lotes_negocio)) != LOTES[tipo]:
                _detener(tipo, f"se obtuvieron {len(set(lotes_negocio))} lotes en lugar de {LOTES[tipo]}.")
            referencias["inventario.Lote"].extend(lotes_negocio)
            # 4) Ventas con presentaciones y varios lotes.
            productos = {p.sku: p for p in Producto.objects.filter(
                pk__in=list(base["negocios"][tipo]["productos"].values()) + [p.pk for p in productos_f4.values()])}
            for indice, (lineas, anular) in enumerate(VENTAS[tipo]):
                detalles = []
                for sku, nombre, cantidad in lineas:
                    producto = productos[sku]
                    presentacion = Presentacion.objects.get(producto=producto, nombre=nombre, activo=True) if nombre else None
                    detalles.append(_linea_venta(producto, presentacion, cantidad))
                venta = confirmar_venta(
                    vendedor, clave_operacion=_clave(f"{tipo}/venta/{indice}"),
                    observaciones=f"Venta DEMO F4 {indice + 1:02d}", detalles=detalles,
                    configuracion_version_esperada=configuracion.version,
                )
                referencias["ventas.Venta"].append(venta.pk)
                if anular:
                    venta = anular_venta(anulador, venta.pk, clave_operacion=_clave(f"{tipo}/anulacion/{indice}"),
                                         motivo="Corrección de prueba DEMO F4")
                    referencias["ventas.AnulacionVenta"].append(venta.anulacion.pk)
        except (KeyError, ValidationError, APIException, Presentacion.DoesNotExist) as error:
            detalle = getattr(error, "detail", None) or f"falta el dato {error}"
            _detener(tipo, f"los datos locales no permiten el escenario ({detalle}).")
    return {"fecha_base": fecha_base, "referencias": referencias}
