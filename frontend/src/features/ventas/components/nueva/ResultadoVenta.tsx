import { Button } from '../../../../components/ui/Button'
import type { VentaDetalle } from '../../types'

export interface ResultadoVentaProps {
  venta: VentaDetalle
  onNuevaVenta: () => void
}

// Muestra solo lo que devolvió Django: ID, estado y total canónicos.
export function ResultadoVenta({ venta, onNuevaVenta }: ResultadoVentaProps) {
  const anulada = venta.estado === 'anulada'
  return (
    <section aria-label="Resultado de la venta">
      <h2>{anulada ? 'Venta ya anulada' : 'Venta confirmada'}</h2>
      <div role="status">
        {anulada
          ? <p>El servidor indica que esta venta ya figura como anulada. No se registró una nueva confirmación.</p>
          : <p>La venta quedó registrada.</p>}
        <dl>
          <dt>ID de venta</dt><dd>{venta.id}</dd>
          <dt>Estado</dt><dd>{venta.estado}</dd>
          <dt>Total</dt><dd>{venta.total}</dd>
        </dl>
      </div>
      <p><Button type="button" onClick={onNuevaVenta}>Nueva venta</Button></p>
    </section>
  )
}