import { ApiException } from '../../../api/errors'
import { aEnteroEscalado, formatearDecimal, normalizarDecimal } from '../../../lib/decimales'
import type { PresentacionVentaOpcion, ProductoVentaDraft, VentaDraft, LineaVentaDraft } from './types'

export const MAX_LINEAS_VENTA = 100
export function draftVacio(): VentaDraft { return { lineas: [], observaciones: '', configuracion_version_esperada: null } }
function invalid(campo: string, mensaje: string): never {
  throw new ApiException('validation_error', 'Revisa el borrador de venta.', { [campo]: [mensaje] }, 400)
}
function presentacionValida(producto: ProductoVentaDraft, presentacion?: PresentacionVentaOpcion | null): PresentacionVentaOpcion | null {
  if (!presentacion) return null
  const real = (producto.presentaciones ?? []).find((item) => item.id === presentacion.id)
  if (!real) return invalid('presentacion_id', 'Selecciona una presentación activa del producto.')
  return {
    ...real,
    precio_venta: normalizarDecimal(real.precio_venta, { escala: 2, precision: 12, campo: 'precio_unitario_esperado' }),
    factor: normalizarDecimal(real.factor, { escala: 6, precision: 18, campo: 'factor_conversion' }),
  }
}
function precioLinea(producto: ProductoVentaDraft, presentacion: PresentacionVentaOpcion | null): string {
  return presentacion ? presentacion.precio_venta : producto.precio_venta
}
function productoValido(producto: ProductoVentaDraft, negocioId: number): ProductoVentaDraft {
  if (!Number.isSafeInteger(producto.id) || producto.id <= 0 || producto.negocio_id !== negocioId) {
    return invalid('producto_id', 'Selecciona un producto del negocio activo.')
  }
  if (!['unidad', 'kg', 'g', 'litro', 'ml', 'm', 'cm', 'mm', 'm2', 'm3'].includes(producto.unidad)) return invalid('unidad', 'Unidad inválida.')
  const presentaciones = (producto.presentaciones ?? []).map((item) => ({
    ...item,
    precio_venta: normalizarDecimal(item.precio_venta, { escala: 2, precision: 12, campo: 'precio_unitario_esperado' }),
    factor: normalizarDecimal(item.factor, { escala: 6, precision: 18, campo: 'factor_conversion' }),
  }))
  return { ...producto, id: producto.id, negocio_id: negocioId, sku: producto.sku, nombre: producto.nombre, unidad: producto.unidad,
    precio_venta: normalizarDecimal(producto.precio_venta, { escala: 2, precision: 12, campo: 'precio_unitario_esperado' }),
    disponible: normalizarDecimal(producto.disponible, { escala: 3, precision: 14, campo: 'disponible', unidad: producto.unidad }),
    control_lotes: !!producto.control_lotes, control_vencimiento: !!producto.control_vencimiento,
    codigo_barras: producto.codigo_barras ?? null, configuracion_version: Number(producto.configuracion_version ?? 0), presentaciones }
}
function cantidadValida(cantidad: string, producto: ProductoVentaDraft, presentacion: PresentacionVentaOpcion | null): string {
  const options = { escala: 3, precision: 14, campo: 'cantidad', unidad: presentacion ? undefined : producto.unidad }
  const scaled = aEnteroEscalado(cantidad, options)
  if (scaled <= 0n) return invalid('cantidad', 'La cantidad debe ser positiva.')
  if (presentacion) {
    const base = scaled * aEnteroEscalado(presentacion.factor, { escala: 6, precision: 18 })
    if (base % 1000000n !== 0n) return invalid('cantidad', 'La conversión no es representable en la unidad base.')
    normalizarDecimal(formatearDecimal(base / 1000000n), { escala: 3, precision: 14, unidad: producto.unidad, campo: 'cantidad' })
  }
  return formatearDecimal(scaled)
}
function mismaLinea(linea: LineaVentaDraft, productoId: number, presentacionId?: number | null) {
  return linea.producto.id === productoId && (linea.presentacion?.id ?? null) === (presentacionId ?? null)
}
function conVersion(draft: VentaDraft, producto: ProductoVentaDraft, presentacion: PresentacionVentaOpcion | null): number | null {
  const f4 = presentacion || producto.control_lotes || producto.control_vencimiento || (producto.presentaciones ?? []).length > 0
  const version = Number(producto.configuracion_version ?? 0)
  if (!f4 && draft.configuracion_version_esperada === null) return null
  return draft.configuracion_version_esperada ?? version
}
export function agregarLinea(draft: VentaDraft, negocioId: number, producto: ProductoVentaDraft, cantidad = '1', presentacion: PresentacionVentaOpcion | null = null): VentaDraft {
  const valid = productoValido(producto, negocioId)
  const pres = presentacionValida(valid, presentacion)
  const existing = draft.lineas.find((linea) => linea.producto.id === valid.id)
  const mismaPresentacion = existing && mismaLinea(existing, valid.id, pres?.id ?? null)
  if (!existing && draft.lineas.length >= MAX_LINEAS_VENTA) return invalid('detalles', 'El máximo es 100 productos distintos.')
  const appliedProduct = mismaPresentacion ? existing.producto : valid
  const appliedPres = mismaPresentacion ? existing.presentacion : pres
  let next = cantidadValida(cantidad, appliedProduct, appliedPres)
  if (mismaPresentacion) {
    next = cantidadValida(formatearDecimal(aEnteroEscalado(existing.cantidad, { escala: 3, precision: 14 }) +
      aEnteroEscalado(next, { escala: 3, precision: 14 })), appliedProduct, appliedPres)
  }
  const line = { producto: appliedProduct, cantidad: next, precio_unitario_esperado: mismaPresentacion ? existing.precio_unitario_esperado : precioLinea(appliedProduct, appliedPres), presentacion: appliedPres }
  return { ...draft, configuracion_version_esperada: conVersion(draft, valid, appliedPres), lineas: existing ? draft.lineas.map((item) => item === existing ? line : item) : [...draft.lineas, line] }
}
export function cambiarCantidadLinea(draft: VentaDraft, productoId: number, cantidad: string, presentacionId: number | null = null): VentaDraft {
  const line = draft.lineas.find((item) => mismaLinea(item, productoId, presentacionId))
  if (!line) return invalid('producto_id', 'El producto no está en este borrador.')
  const valid = cantidadValida(cantidad, line.producto, line.presentacion)
  return { ...draft, lineas: draft.lineas.map((item) => item === line ? { ...item, cantidad: valid } : item) }
}
export function revisarProductoLinea(draft: VentaDraft, negocioId: number, producto: ProductoVentaDraft): VentaDraft {
  const valid = productoValido(producto, negocioId)
  if (!draft.lineas.some((item) => item.producto.id === valid.id)) return invalid('producto_id', 'El producto no está en este borrador.')
  const lineas = draft.lineas.map((item) => {
    if (item.producto.id !== valid.id) return item
    const pres = item.presentacion ? (valid.presentaciones ?? []).find((p) => p.id === item.presentacion?.id) ?? null : null
    if (item.presentacion && !pres) {
      // Presentación ya no existe: conservar línea pero marcar precio base para revisión explícita del usuario.
      return { ...item, producto: valid, presentacion: null, precio_unitario_esperado: valid.precio_venta }
    }
    cantidadValida(item.cantidad, valid, pres)
    return { ...item, producto: valid, presentacion: pres, precio_unitario_esperado: precioLinea(valid, pres) }
  })
  return { ...draft, configuracion_version_esperada: conVersion(draft, valid, null) === null ? null : Number(valid.configuracion_version ?? 0), lineas }
}
export function cambiarObservacionesDraft(draft: VentaDraft, observaciones: string): VentaDraft {
  if (typeof observaciones !== 'string' || observaciones.length > 500) return invalid('observaciones', 'Usa texto de hasta 500 caracteres.')
  return { ...draft, observaciones }
}
