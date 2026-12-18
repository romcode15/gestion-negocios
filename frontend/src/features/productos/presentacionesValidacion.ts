import { ApiException } from '../../api/errors'
import { aEnteroEscalado, normalizarDecimal } from '../../lib/decimales'
import type { CrearPresentacionSolicitud, Presentacion } from './presentaciones'
import type { Unidad } from './types'

export type FormPresentacion = { nombre: string; factor: string; precio_venta: string; codigo_barras: string }

const FACTOR = { escala: 6, precision: 18, campo: 'factor' }
const PRECIO = { escala: 2, precision: 12, campo: 'precio_venta' }

function mensajeDecimal(error: unknown): string {
  if (error instanceof ApiException) return Object.values(error.errors)[0]?.[0] ?? 'Valor inválido.'
  return 'Valor inválido.'
}

export function validarPresentacion(f: FormPresentacion): Record<string, string[]> {
  const errores: Record<string, string[]> = {}
  const nombre = f.nombre.trim()
  if (!nombre) errores.nombre = ['El nombre es obligatorio.']
  else if (nombre.length > 100) errores.nombre = ['Máximo 100 caracteres.']
  const factor = f.factor.trim()
  if (!factor) errores.factor = ['El factor es obligatorio.']
  else {
    try {
      if (aEnteroEscalado(factor, FACTOR) <= 0n) errores.factor = ['El factor debe ser mayor que cero.']
    } catch (error) {
      errores.factor = [mensajeDecimal(error)]
    }
  }
  const precio = f.precio_venta.trim()
  if (!precio) errores.precio_venta = ['El precio es obligatorio.']
  else {
    try {
      aEnteroEscalado(precio, PRECIO)
    } catch (error) {
      errores.precio_venta = [mensajeDecimal(error)]
    }
  }
  if (f.codigo_barras.trim().length > 100) errores.codigo_barras = ['Máximo 100 caracteres.']
  return errores
}

// El código se envía como texto tal cual; vacío equivale a sin código.
export function solicitudPresentacion(f: FormPresentacion): CrearPresentacionSolicitud {
  const codigo = f.codigo_barras.trim()
  return {
    nombre: f.nombre.trim(),
    factor: f.factor.trim(),
    precio_venta: f.precio_venta.trim(),
    codigo_barras: codigo === '' ? null : codigo,
  }
}

// En edición solo viajan los campos que cambian (un factor usado no se reenvía si no cambia).
export function cambiosPresentacion(original: Presentacion, nueva: CrearPresentacionSolicitud): Partial<CrearPresentacionSolicitud> {
  const cambios: Partial<CrearPresentacionSolicitud> = {}
  if (nueva.nombre !== original.nombre) cambios.nombre = nueva.nombre
  if (normalizarDecimal(nueva.factor, FACTOR) !== normalizarDecimal(original.factor, FACTOR)) cambios.factor = nueva.factor
  if (normalizarDecimal(nueva.precio_venta, PRECIO) !== normalizarDecimal(original.precio_venta, PRECIO)) cambios.precio_venta = nueva.precio_venta
  if ((nueva.codigo_barras ?? null) !== (original.codigo_barras ?? null)) cambios.codigo_barras = nueva.codigo_barras
  return cambios
}

// Equivalencia visible: cuántas unidades base representa una unidad de la presentación.
export function textoEquivalencia(nombre: string, factor: string, unidad: Unidad): string {
  const n = nombre.trim()
  const f = factor.trim()
  if (!n || !f) return ''
  try {
    if (aEnteroEscalado(f, FACTOR) <= 0n) return ''
  } catch {
    return ''
  }
  return `1 ${n} = ${f} ${unidad}`
}
