import { ApiException } from '../../../api/errors'
import { generarClaveOperacion } from '../../../api/operacionInventario'
import { normalizarDecimal } from '../../../lib/decimales'
import type { AnularVentaSolicitud, RegistrarVentaSolicitud } from '../types'
import type { VentaDraft } from './types'

function invalid(field: string, message: string): never { throw new ApiException('validation_error', 'Revisa los campos.', { [field]: [message] }, 400) }
function texto(value: unknown, max: number, field: string, required = true): string {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) return invalid(field, 'Texto requerido o fuera de rango.')
  return value.trim()
}
export function normalizarRegistroVenta(input: Omit<RegistrarVentaSolicitud, 'clave_operacion'>): Omit<RegistrarVentaSolicitud, 'clave_operacion'> {
  if (!Array.isArray(input.detalles) || input.detalles.length < 1 || input.detalles.length > 100) return invalid('detalles', 'Usa entre 1 y 100 productos distintos.')
  const ids = new Set<string>()
  const detalles = input.detalles.map((line, index) => {
    const field = `detalles.${index}`
    const pres = line.presentacion_id ?? null
    const key = String(line.producto_id)
    if (!line || typeof line !== 'object' || !Number.isSafeInteger(line.producto_id) || line.producto_id <= 0 || ids.has(key)) return invalid(field + '.producto_id', 'ID inválido o repetido.')
    ids.add(key)
    const cantidad = normalizarDecimal(line.cantidad, { escala: 3, precision: 14, campo: field + '.cantidad' })
    if (cantidad === '0.000') return invalid(field + '.cantidad', 'La cantidad debe ser positiva.')
    const precio_unitario_esperado = normalizarDecimal(line.precio_unitario_esperado, { escala: 2, precision: 12, campo: field + '.precio_unitario_esperado' })
    const out: RegistrarVentaSolicitud['detalles'][number] = { producto_id: line.producto_id, cantidad, precio_unitario_esperado }
    if (pres !== null) {
      if (!Number.isSafeInteger(pres) || pres <= 0) return invalid(field + '.presentacion_id', 'Presentación inválida.')
      out.presentacion_id = pres
      if (typeof line.unidad_esperada === 'string') out.unidad_esperada = line.unidad_esperada
      if (typeof line.factor_esperado === 'string') out.factor_esperado = normalizarDecimal(line.factor_esperado, { escala: 6, precision: 18, campo: field + '.factor_esperado' })
    }
    return out
  })
  const payload: Omit<RegistrarVentaSolicitud, 'clave_operacion'> = { observaciones: texto(input.observaciones === undefined ? '' : input.observaciones, 500, 'observaciones', false), detalles }
  if (input.configuracion_version_esperada !== undefined) {
    if (!Number.isSafeInteger(input.configuracion_version_esperada) || (input.configuracion_version_esperada as number) < 0) return invalid('configuracion_version_esperada', 'Versión inválida.')
    payload.configuracion_version_esperada = input.configuracion_version_esperada
  }
  return payload
}
function congelar<T extends object>(value: T): Readonly<T> {
  for (const item of Object.values(value)) if (item && typeof item === 'object') congelar(item)
  return Object.freeze(value)
}
function operacion<T extends object>(normalizar: (input: T) => T, huella: (input: T) => string) {
  let fingerprint = '', payload: Readonly<T & { clave_operacion: string }> | null = null
  return {
    preparar(input: T) {
      const normalized = normalizar(input), next = huella(normalized)
      if (!payload || next !== fingerprint) {
        const candidate = congelar({ ...structuredClone(normalized), clave_operacion: generarClaveOperacion() })
        fingerprint = next; payload = candidate
      }
      return payload
    },
    nueva() { fingerprint = ''; payload = null },
  }
}
export function crearOperacionVenta() {
  return operacion<Omit<RegistrarVentaSolicitud, 'clave_operacion'>>(normalizarRegistroVenta,
    (input) => JSON.stringify({
      observaciones: input.observaciones,
      configuracion_version_esperada: input.configuracion_version_esperada ?? null,
      detalles: [...input.detalles].sort((a, b) => (a.producto_id - b.producto_id) || ((a.presentacion_id ?? 0) - (b.presentacion_id ?? 0))),
    }))
}
export function crearOperacionAnulacion() {
  return operacion<Omit<AnularVentaSolicitud, 'clave_operacion'>>((input) => ({
    motivo: texto(input.motivo, 255, 'motivo'),
    ...(input.asignaciones_historicas ? { asignaciones_historicas: input.asignaciones_historicas.map((a) => ({
      detalle_id: a.detalle_id,
      lotes: a.lotes.map((l) => ({
        ...(l.lote_id !== undefined ? { lote_id: l.lote_id } : { codigo: l.codigo?.trim(), fecha_vencimiento: l.fecha_vencimiento ?? null }),
        cantidad: normalizarDecimal(l.cantidad, { escala: 3, precision: 14, campo: 'asignaciones_historicas' }),
      })),
    })) } : {}),
  }), JSON.stringify)
}
export function solicitudDesdeDraft(draft: VentaDraft): Omit<RegistrarVentaSolicitud, 'clave_operacion'> {
  return normalizarRegistroVenta({
    observaciones: draft.observaciones,
    configuracion_version_esperada: draft.configuracion_version_esperada ?? undefined,
    detalles: draft.lineas.map((line) => ({
      producto_id: line.producto.id,
      cantidad: line.cantidad,
      precio_unitario_esperado: line.precio_unitario_esperado,
      ...(line.presentacion ? { presentacion_id: line.presentacion.id, unidad_esperada: line.producto.unidad, factor_esperado: line.presentacion.factor } : {}),
    })),
  })
}
