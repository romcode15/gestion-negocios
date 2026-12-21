import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import { ApiException } from '../../../../api/errors'
import { aEnteroEscalado } from '../../../../lib/decimales'
import { mostrarCantidadCarrito, validarCantidadCarrito } from './cantidadCarrito'
import type { LineaVentaDraft } from '../../draft'
import type { CarritoVentaProps } from '../shared/contracts'

interface Props {
  linea: LineaVentaDraft
  subtotal: string | null
  busy: boolean
  onCambiarCantidad: CarritoVentaProps['onCambiarCantidad']
  onQuitar: CarritoVentaProps['onQuitar']
}

function superaDisponible(linea: LineaVentaDraft): boolean {
  if (linea.presentacion) return false
  try {
    const opciones = { escala: 3, precision: 14 }
    return aEnteroEscalado(linea.cantidad, opciones) > aEnteroEscalado(linea.producto.disponible, opciones)
  } catch { return false }
}

export function LineaCarritoVenta({ linea, subtotal, busy, onCambiarCantidad, onQuitar }: Props) {
  const { producto } = linea
  const [texto, setTexto] = useState(mostrarCantidadCarrito(linea.cantidad))
  const [previa, setPrevia] = useState(linea.cantidad)
  const [aviso, setAviso] = useState<string | null>(null)
  if (previa !== linea.cantidad) { setPrevia(linea.cantidad); setTexto(mostrarCantidadCarrito(linea.cantidad)); setAviso(null) }

  const avisoId = 'nv-qty-aviso-' + producto.id

  function aplicar() {
    let cantidad: string
    try { cantidad = validarCantidadCarrito(texto) }
    catch (error) {
      if (!(error instanceof ApiException)) throw error
      setAviso(error.detail); setTexto(mostrarCantidadCarrito(linea.cantidad)); return
    }
    setTexto(mostrarCantidadCarrito(cantidad))
    if (cantidad === linea.cantidad) { setAviso(null); return }
    try {
      onCambiarCantidad(producto.id, cantidad, linea.presentacion?.id ?? null)
      setAviso(null)
    } catch (error) {
      setTexto(mostrarCantidadCarrito(linea.cantidad))
      if (error instanceof ApiException) setAviso(error.message)
      else if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
    }
  }

  function teclado(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.key === 'Enter') { evento.preventDefault(); aplicar() }
  }

  return (
    <tr>
      <td style={{ minWidth: '8rem' }}>
        <div style={{ fontWeight: 700, color: 'var(--text)', fontSize: '.8rem', lineHeight: 1.3 }}>
          {producto.nombre}
        </div>
        <div style={{ fontSize: '.66rem', color: 'var(--muted)', fontFamily: 'monospace' }}>
          {producto.sku}
        </div>
        {linea.presentacion && (
          <div style={{ fontSize: '.66rem', color: 'var(--primary)', marginTop: '1px' }}>
            {linea.presentacion.nombre} ×{linea.presentacion.factor}
          </div>
        )}
      </td>
      <td style={{ whiteSpace: 'nowrap', fontWeight: 700, color: 'var(--text)' }}>
        ${linea.precio_unitario_esperado}
      </td>
      <td>
        <input
          type="text"
          className="nv-qty-input"
          name={'cantidad-' + producto.id}
          value={texto}
          disabled={busy}
          inputMode="numeric" pattern="[0-9]*"
          autoComplete="off"
          aria-label={`Cantidad de ${producto.nombre}${linea.presentacion ? ` (${linea.presentacion.nombre})` : ''}`}
          aria-invalid={aviso ? true : undefined}
          aria-describedby={aviso ? avisoId : undefined}
          onChange={(e) => setTexto(e.target.value)}
          onBlur={aplicar}
          onKeyDown={teclado}
        />
        {aviso && <span role="alert" id={avisoId} className="nv-qty-error">{aviso}</span>}
        {!aviso && superaDisponible(linea) && (
          <span className="nv-qty-warn" style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4m0 4h.01"/></svg>
            Supera disp. ({producto.disponible})
          </span>
        )}
      </td>
      <td style={{ whiteSpace: 'nowrap', fontWeight: 700, color: 'var(--text)' }}>
        {subtotal ? `$${subtotal}` : '—'}
      </td>
      <td>
        <button
          type="button"
          className="nv-remove-btn"
          disabled={busy}
          aria-label={`Quitar ${producto.nombre}${linea.presentacion ? ` (${linea.presentacion.nombre})` : ''} del carrito`}
          title="Quitar del carrito"
          onClick={() => onQuitar(producto.id, linea.presentacion?.id ?? null)}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 6h18m-2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
          </svg>
        </button>
      </td>
    </tr>
  )
}
