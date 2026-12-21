import { useState } from 'react'
import { ApiException } from '../../../../api/errors'
import { ApiFeedback } from '../../../../components/feedback/ApiFeedback'
import { Button } from '../../../../components/ui/Button'
import { subtotalVenta, totalVenta } from '../../../../lib/decimales'
import { MAX_LINEAS_VENTA } from '../../draft'
import type { VentaDraft } from '../../draft'
import type { CarritoVentaProps } from '../shared/contracts'
import { LineaCarritoVenta } from './LineaCarritoVenta'

function calcular(lineas: VentaDraft['lineas']): { subtotales: string[]; total: string } | null {
  try {
    const subtotales = lineas.map((linea) =>
      subtotalVenta(linea.cantidad, linea.precio_unitario_esperado, linea.presentacion ? undefined : linea.producto.unidad),
    )
    return { subtotales, total: totalVenta(subtotales) }
  } catch (error) {
    if (error instanceof ApiException) return null
    throw error
  }
}

export function CarritoVenta({ draft, onCambiarCantidad, onQuitar, onVaciar, busy = false, error = null, snapshotEnviado }: CarritoVentaProps) {
  const [confirmandoVaciar, setConfirmandoVaciar] = useState(false)
  const mostrado = busy && snapshotEnviado ? snapshotEnviado : draft
  const lineas = mostrado.lineas
  const calculo = calcular(lineas)

  return (
    <section className="nv-cart-card" aria-label="Carrito de venta">
      <div className="nv-cart-header">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
          <line x1="3" y1="6" x2="21" y2="6" />
          <path d="M16 10a4 4 0 0 1-8 0" />
        </svg>
        <h2>Carrito de venta</h2>
        {lineas.length > 0 && (
          <span className="nv-cart-count">{lineas.length}/{MAX_LINEAS_VENTA}</span>
        )}
      </div>

      {error && (
        <div style={{ padding: '10px 16px' }}>
          <ApiFeedback error={error} />
        </div>
      )}

      {lineas.length === 0 ? (
        <div className="nv-cart-empty">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
            <line x1="3" y1="6" x2="21" y2="6" />
          </svg>
          <p><strong>Carrito vacío</strong></p>
          <p style={{ marginTop: '4px', fontSize: '.72rem' }}>Busca un producto y pulsa <em>Añadir al carrito</em>.</p>
        </div>
      ) : (
        <>
          {lineas.length >= MAX_LINEAS_VENTA && (
            <div style={{ padding: '8px 16px', background: '#fffbeb', borderBottom: '1px solid #fde68a', fontSize: '.72rem', color: '#78350f', display: 'flex', alignItems: 'center', gap: '7px' }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4m0 4h.01"/></svg>
              Límite de {MAX_LINEAS_VENTA} productos distintos alcanzado.
            </div>
          )}

          <div style={{ overflowX: 'auto' }} role="region" aria-label="Líneas del carrito" tabIndex={0}>
            <table className="nv-cart-table">
              <caption className="sr-only">Líneas del carrito</caption>
              <thead>
                <tr>
                  <th>Producto</th>
                  <th>Precio</th>
                  <th>Cantidad</th>
                  <th>Subtotal</th>
                  <th aria-label="Acciones"></th>
                </tr>
              </thead>
              <tbody>
                {lineas.map((linea, indice) => (
                  <LineaCarritoVenta
                    key={linea.producto.id}
                    linea={linea}
                    subtotal={calculo ? calculo.subtotales[indice] : null}
                    busy={busy}
                    onCambiarCantidad={onCambiarCantidad}
                    onQuitar={onQuitar}
                  />
                ))}
              </tbody>
            </table>
          </div>

          <div className="nv-cart-footer">
            <div className="nv-cart-total" aria-live="polite">
              <span>Total estimado </span>
              <strong>{calculo ? `$${calculo.total}` : '—'}</strong>
            </div>

            {confirmandoVaciar ? (
              <div className="nv-confirm-clear">
                <span>¿Vaciar {lineas.length} producto{lineas.length !== 1 ? 's' : ''}?</span>
                <Button type="button" variant="danger" size="sm" disabled={busy}
                  onClick={() => { onVaciar(); setConfirmandoVaciar(false) }}>
                  Sí, vaciar
                </Button>
                <Button type="button" variant="secondary" size="sm" disabled={busy}
                  onClick={() => setConfirmandoVaciar(false)}>
                  Cancelar
                </Button>
              </div>
            ) : (
              <button
                type="button"
                className="nv-clear-btn"
                aria-label="Vaciar carrito"
                disabled={busy}
                onClick={() => setConfirmandoVaciar(true)}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6h18m-2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                </svg>
                Vaciar
              </button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
