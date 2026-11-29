import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import { ApiException } from '../../../../api/errors'
import { Button } from '../../../../components/ui/Button'
import { aEnteroEscalado, formatearDecimal } from '../../../../lib/decimales'
import type { LineaVentaDraft } from '../../draft'
import type { CarritoVentaProps } from '../shared/contracts'

interface Props {
  linea: LineaVentaDraft
  subtotal: string | null
  busy: boolean
  onCambiarCantidad: CarritoVentaProps['onCambiarCantidad']
  onQuitar: CarritoVentaProps['onQuitar']
}

// Los datos cortos (unidad, precios, botón) no se parten en dos líneas; la tabla se desplaza en su contenedor.
const SIN_CORTE = { whiteSpace: 'nowrap' } as const

// La validación real es la de decimales.ts; aquí solo se redacta el motivo para la persona.
function interpretarCantidad(texto: string, unidad: LineaVentaDraft['producto']['unidad']): { valor: string } | { error: string } {
  const limpio = texto.trim()
  if (!limpio) return { error: 'Escribe una cantidad.' }
  try {
    const escalado = aEnteroEscalado(limpio, { escala: 3, precision: 14, campo: 'cantidad', unidad })
    if (escalado <= 0n) return { error: 'La cantidad debe ser mayor que cero.' }
    return { valor: formatearDecimal(escalado) }
  } catch (error) {
    if (!(error instanceof ApiException)) throw error
    if (!/^\d+(?:\.\d+)?$/.test(limpio)) return { error: 'Usa un número con punto decimal, sin comas, signos ni exponentes.' }
    if (unidad === 'unidad' && limpio.includes('.')) return { error: 'Esta unidad requiere cantidades enteras.' }
    if ((limpio.split('.')[1] ?? '').length > 3) return { error: 'Máximo 3 decimales.' }
    return { error: 'La cantidad está fuera de rango.' }
  }
}

function superaDisponible(linea: LineaVentaDraft): boolean {
  try {
    const opciones = { escala: 3, precision: 14 }
    return aEnteroEscalado(linea.cantidad, opciones) > aEnteroEscalado(linea.producto.disponible, opciones)
  } catch {
    return false
  }
}

export function LineaCarritoVenta({ linea, subtotal, busy, onCambiarCantidad, onQuitar }: Props) {
  const { producto } = linea
  const [texto, setTexto] = useState(linea.cantidad)
  const [previa, setPrevia] = useState(linea.cantidad)
  const [aviso, setAviso] = useState<string | null>(null)
  // Si la cantidad cambia desde fuera (por ejemplo, el selector suma un duplicado), se refleja aquí.
  if (previa !== linea.cantidad) { setPrevia(linea.cantidad); setTexto(linea.cantidad); setAviso(null) }
  const avisoId = 'cantidad-aviso-' + producto.id

  function aplicar() {
    const resultado = interpretarCantidad(texto, producto.unidad)
    if ('error' in resultado) {
      // La cantidad válida anterior se conserva: lo mostrado siempre coincide con el borrador.
      setAviso('No se aplicó "' + texto + '": ' + resultado.error + ' Se conserva ' + linea.cantidad + '.')
      setTexto(linea.cantidad)
      return
    }
    setTexto(resultado.valor)
    if (resultado.valor === linea.cantidad) { setAviso(null); return }
    try {
      onCambiarCantidad(producto.id, resultado.valor)
      setAviso(null)
    } catch (error) {
      setTexto(linea.cantidad)
      if (error instanceof ApiException) setAviso(error.message)
      else if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
    }
  }

  function teclado(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.key === 'Enter') { evento.preventDefault(); aplicar() }
  }

  return (
    <tr>
      <td style={{ minWidth: '10rem' }}><strong>{producto.nombre}</strong> <span>({producto.sku})</span></td>
      <td style={SIN_CORTE}>{producto.unidad}</td>
      <td style={SIN_CORTE}>{linea.precio_unitario_esperado}</td>
      <td style={{ minWidth: '9rem' }}>
        <input
          type="text" name={'cantidad-' + producto.id} value={texto} disabled={busy}
          inputMode={producto.unidad === 'unidad' ? 'numeric' : 'decimal'} autoComplete="off"
          aria-label={'Cantidad de ' + producto.nombre}
          aria-invalid={aviso ? true : undefined} aria-describedby={aviso ? avisoId : undefined}
          style={{ minWidth: '6rem' }}
          onChange={(evento) => setTexto(evento.target.value)} onBlur={aplicar} onKeyDown={teclado}
        />
        {aviso && <div role="alert" id={avisoId}>{aviso}</div>}
        {superaDisponible(linea) && <div role="note">Supera la disponibilidad mostrada ({producto.disponible}); es orientativa y el servidor decide al confirmar.</div>}
      </td>
      <td style={SIN_CORTE}>{subtotal ?? '—'}</td>
      <td style={SIN_CORTE}>
        <Button type="button" disabled={busy} aria-label={'Quitar ' + producto.nombre + ' del carrito'}
          onClick={() => onQuitar(producto.id)}>Quitar</Button>
      </td>
    </tr>
  )
}