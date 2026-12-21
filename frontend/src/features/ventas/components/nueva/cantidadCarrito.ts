import { ApiException } from '../../../../api/errors'
import { aEnteroEscalado, formatearDecimal } from '../../../../lib/decimales'

export function mostrarCantidadCarrito(cantidad: string): string {
  return cantidad.replace(/\.0+$/, '')
}
export function validarCantidadCarrito(texto: string): string {
  const value = texto.trim()
  if (!/^[0-9]+$/.test(value)) throw new ApiException('validation_error', 'Usa una cantidad entera, sin decimales.', { cantidad: ['Usa una cantidad entera, sin decimales.'] }, 400)
  const scaled = aEnteroEscalado(value, { escala: 3, precision: 14, campo: 'cantidad' })
  if (scaled <= 0n) throw new ApiException('validation_error', 'La cantidad debe ser mayor que cero.', { cantidad: ['La cantidad debe ser mayor que cero.'] }, 400)
  return formatearDecimal(scaled)
}
