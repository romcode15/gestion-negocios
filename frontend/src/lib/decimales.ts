import { ApiException } from '../api/errors'
export interface OpcionesDecimal { escala: number; precision: number; campo?: string; permitirNegativo?: boolean; unidad?: import('../features/productos/types').Unidad }
export function aEnteroEscalado(value: unknown, { escala, precision, campo = 'cantidad', permitirNegativo = false, unidad }: OpcionesDecimal): bigint {
  function invalid(message: string): never { throw new ApiException('validation_error', 'Revisa los campos indicados.', { [campo]: [message] }, 400) }
  if (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value)) return invalid('Usa una cadena decimal sin coma ni exponentes.')
  const negative = value.startsWith('-')
  const [integer, fractional = ''] = (negative ? value.slice(1) : value).split('.')
  if (fractional.length > escala) return invalid('Se excedió la precisión decimal permitida.')
  const magnitude = BigInt(integer) * 10n ** BigInt(escala) + BigInt(fractional.padEnd(escala, '0') || '0')
  if (magnitude >= 10n ** BigInt(precision)) return invalid('El valor está fuera de rango.')
  const result = negative ? -magnitude : magnitude
  if (!permitirNegativo && result < 0n) return invalid('El valor no puede ser negativo.')
  if (unidad === 'unidad' && result % 10n ** BigInt(escala) !== 0n) return invalid('Esta unidad requiere cantidades enteras.')
  return result
}
export function formatearDecimal(value: bigint, escala = 3): string {
  const negative = value < 0n
  const digits = (negative ? -value : value).toString().padStart(escala + 1, '0')
  return (negative ? '-' : '') + (escala ? digits.slice(0, -escala) + '.' + digits.slice(-escala) : digits)
}
export function normalizarDecimal(value: unknown, options: OpcionesDecimal): string { return formatearDecimal(aEnteroEscalado(value, options), options.escala) }

// HALF_UP una vez por línea. La suma usa subtotales ya redondeados.
export function subtotalVenta(cantidad: string, precioUnitario: string, unidad?: OpcionesDecimal['unidad']): string {
  const quantity = aEnteroEscalado(cantidad, { escala: 3, precision: 14, campo: 'cantidad', unidad })
  if (quantity <= 0n) throw new ApiException('validation_error', 'La cantidad debe ser positiva.', { cantidad: ['Usa una cantidad positiva.'] }, 400)
  const price = aEnteroEscalado(precioUnitario, { escala: 2, precision: 12, campo: 'precio_unitario_esperado' })
  const result = formatearDecimal((quantity * price + 500n) / 1000n, 2)
  return normalizarDecimal(result, { escala: 2, precision: 14, campo: 'subtotal' })
}
export function totalVenta(subtotales: readonly string[]): string {
  const sum = subtotales.reduce((total, value) => total + aEnteroEscalado(value, { escala: 2, precision: 14, campo: 'total' }), 0n)
  return normalizarDecimal(formatearDecimal(sum, 2), { escala: 2, precision: 14, campo: 'total' })
}

const OPCIONES_CANTIDAD: OpcionesDecimal = { escala: 3, precision: 14, campo: 'cantidad' }
const OPCIONES_FACTOR: OpcionesDecimal = { escala: 6, precision: 18, campo: 'factor' }

// Convierte una cantidad operativa (presentación o unidad) a la unidad base.
// El factor llega del servidor con 6 decimales; el resultado debe ser exacto en 14/3.
export function convertirCantidadBase(cantidad: string, factor: string, options: OpcionesDecimal = OPCIONES_CANTIDAD): string {
  const cantidadEscalada = aEnteroEscalado(cantidad, { ...options, unidad: undefined })
  if (cantidadEscalada <= 0n) {
    throw new ApiException('validation_error', 'Revisa los campos indicados.', { [options.campo ?? 'cantidad']: ['La cantidad debe ser mayor que cero.'] }, 400)
  }
  const factorEscalado = aEnteroEscalado(factor, OPCIONES_FACTOR)
  if (factorEscalado <= 0n) {
    throw new ApiException('validation_error', 'Revisa los campos indicados.', { [options.campo ?? 'cantidad']: ['El factor de conversión debe ser positivo.'] }, 400)
  }
  const numerador = cantidadEscalada * factorEscalado
  const divisor = 10n ** BigInt(OPCIONES_FACTOR.escala)
  if (numerador % divisor !== 0n) {
    throw new ApiException('validation_error', 'Revisa los campos indicados.', { [options.campo ?? 'cantidad']: ['La cantidad convertida no es representable con 3 decimales.'] }, 400)
  }
  const base = numerador / divisor
  if (base >= 10n ** BigInt(options.precision)) {
    throw new ApiException('validation_error', 'Revisa los campos indicados.', { [options.campo ?? 'cantidad']: ['El valor está fuera de rango.'] }, 400)
  }
  if (options.unidad === 'unidad' && base % 10n ** BigInt(options.escala) !== 0n) {
    throw new ApiException('validation_error', 'Revisa los campos indicados.', { [options.campo ?? 'cantidad']: ['La cantidad base debe ser entera para esta unidad.'] }, 400)
  }
  return formatearDecimal(base, options.escala)
}

// Relación exacta entre dos unidades de la misma dimensión, en 6 decimales.
export function factorEntreUnidades(factorOrigen: string, factorBase: string, campo = 'unidad_operacion'): string {
  const origen = aEnteroEscalado(factorOrigen, { ...OPCIONES_FACTOR, campo })
  const base = aEnteroEscalado(factorBase, { ...OPCIONES_FACTOR, campo })
  if (base <= 0n || origen <= 0n) {
    throw new ApiException('validation_error', 'Revisa los campos indicados.', { [campo]: ['Los factores de referencia deben ser positivos.'] }, 400)
  }
  const numerador = origen * 10n ** BigInt(OPCIONES_FACTOR.escala)
  if (numerador % base !== 0n) {
    throw new ApiException('validation_error', 'Revisa los campos indicados.', { [campo]: ['La conversión no es representable con 6 decimales.'] }, 400)
  }
  const factor = numerador / base
  if (factor >= 10n ** BigInt(OPCIONES_FACTOR.precision)) {
    throw new ApiException('validation_error', 'Revisa los campos indicados.', { [campo]: ['El factor está fuera de rango.'] }, 400)
  }
  return formatearDecimal(factor, OPCIONES_FACTOR.escala)
}

export function sumarDecimales(valores: readonly string[], options: OpcionesDecimal): string {
  const total = valores.reduce((suma, valor) => suma + aEnteroEscalado(valor, options), 0n)
  return normalizarDecimal(formatearDecimal(total, options.escala), options)
}

export function compararDecimales(a: string, b: string, options: OpcionesDecimal): number {
  const izquierda = aEnteroEscalado(a, options)
  const derecha = aEnteroEscalado(b, options)
  return izquierda === derecha ? 0 : izquierda < derecha ? -1 : 1
}
