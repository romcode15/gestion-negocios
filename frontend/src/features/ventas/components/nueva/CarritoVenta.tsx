import { useState } from 'react'
import { ApiException } from '../../../../api/errors'
import { ApiFeedback } from '../../../../components/feedback/ApiFeedback'
import { EmptyState } from '../../../../components/feedback/Feedback'
import { Button } from '../../../../components/ui/Button'
import { subtotalVenta, totalVenta } from '../../../../lib/decimales'
import { MAX_LINEAS_VENTA } from '../../draft'
import type { VentaDraft } from '../../draft'
import type { CarritoVentaProps } from '../shared/contracts'
import { LineaCarritoVenta } from './LineaCarritoVenta'

function calcular(lineas: VentaDraft['lineas']): { subtotales: string[]; total: string } | null {
  try {
    const subtotales = lineas.map((linea) => subtotalVenta(linea.cantidad, linea.precio_unitario_esperado, linea.presentacion ? undefined : linea.producto.unidad))
    return { subtotales, total: totalVenta(subtotales) }
  } catch (error) {
    if (error instanceof ApiException) return null
    throw error
  }
}

export function CarritoVenta({ draft, onCambiarCantidad, onQuitar, onVaciar, busy = false, error = null, snapshotEnviado }: CarritoVentaProps) {
  const [confirmandoVaciar, setConfirmandoVaciar] = useState(false)
  // Durante el envío se muestra el snapshot enviado, que no cambia aunque el borrador se toque.
  const mostrado = busy && snapshotEnviado ? snapshotEnviado : draft
  const lineas = mostrado.lineas
  const calculo = calcular(lineas)
  const pideConfirmar = confirmandoVaciar && lineas.length > 0

  return (
    <section aria-label="Carrito de venta">
      <h2>Carrito de venta</h2>
      {error && <ApiFeedback error={error} />}
      {lineas.length === 0
        ? <EmptyState title="El carrito está vacío">Busca un producto y pulsa Añadir.</EmptyState>
        : <>
            <p>{lineas.length} de {MAX_LINEAS_VENTA} productos distintos.</p>
            {lineas.length >= MAX_LINEAS_VENTA && <p role="note">Llegaste al máximo de {MAX_LINEAS_VENTA} productos distintos.</p>}
            <div role="region" aria-label="Líneas del carrito" tabIndex={0} style={{ overflowX: 'auto' }}>
              <table style={{ minWidth: '40rem' }}>
                <thead>
                  <tr>
                    <th scope="col">Producto</th><th scope="col">Unidad</th><th scope="col">Precio</th>
                    <th scope="col">Cantidad</th><th scope="col">Subtotal</th><th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {lineas.map((linea, indice) => (
                    <LineaCarritoVenta key={linea.producto.id} linea={linea} subtotal={calculo ? calculo.subtotales[indice] : null}
                      busy={busy} onCambiarCantidad={onCambiarCantidad} onQuitar={onQuitar} />
                  ))}
                </tbody>
              </table>
            </div>
            <p aria-live="polite"><strong>Total: {calculo ? calculo.total : '—'}</strong></p>
            {!calculo && <p role="alert">No se pudo calcular el total. Revisa las cantidades.</p>}
            {pideConfirmar
              ? <p role="group" aria-label="Confirmar vaciado">
                  ¿Quitar los {lineas.length} productos del carrito?{' '}
                  <Button type="button" onClick={() => { onVaciar(); setConfirmandoVaciar(false) }}>Sí, vaciar</Button>{' '}
                  <Button type="button" onClick={() => setConfirmandoVaciar(false)}>Cancelar</Button>
                </p>
              : <p><Button type="button" disabled={busy} onClick={() => setConfirmandoVaciar(true)}>Vaciar carrito</Button></p>}
          </>}
    </section>
  )
}
