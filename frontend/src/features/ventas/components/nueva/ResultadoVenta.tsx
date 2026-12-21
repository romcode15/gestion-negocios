import { Button } from '../../../../components/ui/Button'
import { StatusBadge } from '../../../../components/ui/StatusBadge'
import type { VentaDetalle } from '../../types'

export interface ResultadoVentaProps {
  venta: VentaDetalle
  onNuevaVenta: () => void
}

export function ResultadoVenta({ venta, onNuevaVenta }: ResultadoVentaProps) {
  const anulada = venta.estado === 'anulada'

  return (
    <section className="nv-result-card" aria-label="Resultado de la venta">
      <div className="nv-result-banner">
        <div className="nv-result-icon">
          {anulada ? (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#b91c1c" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" /><path d="m9 9 6 6m0-6-6 6" />
            </svg>
          ) : (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#15803d" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <path d="m9 11 3 3L22 4" />
            </svg>
          )}
        </div>
        <h2 className="nv-result-title" role="status">
          {anulada ? 'Venta ya anulada' : 'Venta confirmada'}
        </h2>
        <p className="nv-result-sub">
          {anulada
            ? 'El servidor indica que esta venta ya figura como anulada.'
            : 'La venta quedó confirmada y registrada correctamente.'}
        </p>
      </div>

      <dl className="nv-result-dl">
        <dt>ID de venta</dt>
        <dd>#{venta.id}</dd>
        <dt>Estado</dt>
        <dd>
          <StatusBadge
            label={venta.estado}
            tone={venta.estado === 'confirmada' ? 'success' : 'danger'}
          />
        </dd>
        <dt>Total</dt>
        <dd style={{ fontSize: '1.1rem', color: 'var(--primary)' }}>${venta.total}</dd>
        <dt>Vendedor</dt>
        <dd>{venta.vendedor.username}</dd>
        <dt>Clave</dt>
        <dd style={{ fontFamily: 'monospace', fontSize: '.72rem' }}>{venta.clave_operacion}</dd>
      </dl>

      <div className="nv-result-actions">
        <Button type="button" variant="primary" onClick={onNuevaVenta}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
            <line x1="3" y1="6" x2="21" y2="6" />
            <path d="M12 11v6m-3-3h6" />
          </svg>
          Nueva venta
        </Button>
        <Button type="button" variant="secondary" onClick={() => window.print()}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
            <rect x="6" y="14" width="12" height="8" />
          </svg>
          Imprimir
        </Button>
      </div>
    </section>
  )
}
