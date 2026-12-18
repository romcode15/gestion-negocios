import type { CapacidadesProductos } from '../configuracion/types'
import type { Producto } from './types'

export interface EstadoAvanzado {
  marcaId: string
  fabricanteId: string
  codigoBarras: string
  controlLotes: boolean
  controlVencimiento: boolean
  atributos: Record<number, string | boolean>
}

export function valoresAvanzadosIniciales(inicial: Producto | null): EstadoAvanzado {
  return {
    marcaId: inicial?.marca_id != null ? String(inicial.marca_id) : '',
    fabricanteId: inicial?.fabricante_id != null ? String(inicial.fabricante_id) : '',
    codigoBarras: inicial?.codigo_barras ?? '',
    controlLotes: inicial?.control_lotes ?? false,
    controlVencimiento: inicial?.control_vencimiento ?? false,
    atributos: Object.fromEntries((inicial?.atributos ?? []).map((a) => [a.atributo_id, a.valor])) as Record<number, string | boolean>,
  }
}

// Solo incluye los campos de capacidades activas: los ocultos nunca se envían.
export function payloadAvanzado(valor: EstadoAvanzado, caps: CapacidadesProductos | null): Record<string, unknown> {
  const salida: Record<string, unknown> = {}
  if (!caps) return salida
  if (caps.marcas) salida.marca_id = valor.marcaId === '' ? null : Number(valor.marcaId)
  if (caps.fabricantes) salida.fabricante_id = valor.fabricanteId === '' ? null : Number(valor.fabricanteId)
  if (caps.codigos_barras) salida.codigo_barras = valor.codigoBarras.trim() === '' ? null : valor.codigoBarras.trim()
  if (caps.lotes) salida.control_lotes = valor.controlLotes
  if (caps.vencimientos) salida.control_vencimiento = valor.controlLotes && valor.controlVencimiento
  if (caps.atributos) {
    salida.atributos = Object.entries(valor.atributos)
      .filter(([, v]) => v !== '' && v !== undefined)
      .map(([id, v]) => ({ atributo_id: Number(id), valor: v }))
  }
  return salida
}
