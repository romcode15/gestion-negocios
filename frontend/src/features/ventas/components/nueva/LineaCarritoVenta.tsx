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

const SIN_CORTE = { whiteSpace: 'nowrap' } as const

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
  if (linea.presentacion) return false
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
  if (previa !== linea.cantidad) { setPrevia(linea.cantidad); setTexto(linea.cantidad); setAviso(null) }
  const avisoId = 'cantidad-aviso-' + producto.id + '-' + (linea.presentacion?.id ?? 'base')
  const unidadMostrada = linea.presentacion ? `presentación (${linea.presentacion.nombre})` : producto.unidad

  function aplicar() {
    const unidad = (linea.presentacion ? 'unidad' : producto.unidad) as LineaVentaDraft['producto']['unidad']
    const resultado = interpretarCantidad(texto, unidad)
    if ('error' in resultado) {
      setAviso('No se aplicó "' + texto + '": ' + resultado.error + ' Se conserva ' + linea.cantidad + '.')
      setTexto(linea.cantidad)
      return
    }
    setTexto(resultado.valor)
    if (resultado.valor === linea.cantidad) { setAviso(null); return }
    try {
      onCambiarCantidad(producto.id, resultado.valor, linea.presentacion?.id ?? null)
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
      <td style={{ minWidth: '10rem' }}>
        <strong>{producto.nombre}</strong> <span>({producto.sku})</span>
        {linea.presentacion && <div>Presentación: {linea.presentacion.nombre} · factor {linea.presentacion.factor}</div>}
      </td>
      <td style={SIN_CORTE}>{unidadMostrada}</td>
      <td style={SIN_CORTE}>{linea.precio_unitario_esperado}</td>
      <td style={{ minWidth: '9rem' }}>
        <input
          type="text" name={'cantidad-' + producto.id + '-' + (linea.presentacion?.id ?? 'base')} value={texto} disabled={busy}
          inputMode={(linea.presentacion ? 'unidad' : producto.unidad) === 'unidad' ? 'numeric' : 'decimal'} autoComplete="off"
          aria-label={'Cantidad de ' + producto.nombre + (linea.presentacion ? ' (' + linea.presentacion.nombre + ')' : '')}
          aria-invalid={aviso ? true : undefined} aria-describedby={aviso ? avisoId : undefined}
          style={{ minWidth: '6rem' }}
          onChange={(evento) => setTexto(evento.target.value)} onBlur={aplicar} onKeyDown={teclado}
        />
        {aviso && <div role="alert" id={avisoId}>{aviso}</div>}
        {superaDisponible(linea) && <div role="note">Supera la disponibilidad mostrada ({producto.disponible}); es orientativa y el servidor decide al confirmar.</div>}
      </td>
      <td style={SIN_CORTE}>{subtotal ?? '—'}</td>
      <td style={SIN_CORTE}>
        <Button type="button" disabled={busy} aria-label={'Quitar ' + producto.nombre + (linea.presentacion ? ' (' + linea.presentacion.nombre + ')' : '') + ' del carrito'}
          onClick={() => onQuitar(producto.id, linea.presentacion?.id ?? null)}>Quitar</Button>
      </td>
    </tr>
  )
}
