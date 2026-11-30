import { useCallback, useEffect, useRef } from 'react'
import { usePermiso } from '../../../../app/providers/SessionContext'
import { useConsultaContexto } from '../../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../../app/providers/useConsultaContexto'
import { ApiFeedback } from '../../../../components/feedback/ApiFeedback'
import { Loading } from '../../../../components/feedback/Feedback'
import { Button } from '../../../../components/ui/Button'
import type { TableColumn } from '../../../../components/ui/DataTable'
import { obtenerVenta } from '../../api'
import type { DetalleVenta, VentaDetalle } from '../../types'
import type { DetalleVentaPanelProps } from '../shared/contracts'
import { MovimientosVenta } from './MovimientosVenta'

type Props = DetalleVentaPanelProps<VentaDetalle> & { onCerrar?: () => void }

function formatearFecha(iso: string): string {
  const fecha = new Date(iso)
  return Number.isNaN(fecha.getTime()) ? iso : fecha.toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
}

// Kelvin/F8. Panel accesible (nunca diálogo): F9 montará el único FormModal
// de anulación fuera de este panel. Los importes se muestran como cadenas
// persistidas; nunca se recalculan ni se mezclan con el producto actual.
export function DetalleVentaPanel({ ventaId, refreshKey, onCargada, onSolicitarAnulacion, onCerrar }: Props) {
  const puedeRegistrar = usePermiso('registrar_venta')
  const puedeListar = usePermiso('listar_ventas')
  const puedeAnular = usePermiso('anular_venta')
  const puedeConsultar = puedeRegistrar || puedeListar || puedeAnular

  const cargar = useCallback(async ({ negocioId, signal }: ContextoConsulta) => {
    if (negocioId === null || ventaId === null || !puedeConsultar) return null
    return obtenerVenta(negocioId, ventaId, { signal })
  }, [ventaId, puedeConsultar])
  const consulta = useConsultaContexto(cargar, refreshKey)

  // F9 recibe el detalle canónico para su modal; al cambiar de selección,
  // contexto o al producirse un error se entrega null sin filtrar datos previos.
  const notificarRef = useRef(onCargada)
  useEffect(() => { notificarRef.current = onCargada }, [onCargada])
  useEffect(() => {
    notificarRef.current(consulta.pending || consulta.error ? null : consulta.data)
  }, [ventaId, consulta.data, consulta.error, consulta.pending])

  if (ventaId === null) return null
  if (!puedeConsultar) return <p role="note">El detalle requiere registrar_venta, listar_ventas o anular_venta.</p>

  const columnas: TableColumn<DetalleVenta>[] = [
    { key: 'sku', header: 'SKU', render: (linea) => linea.sku },
    { key: 'nombre', header: 'Nombre', render: (linea) => linea.nombre },
    { key: 'unidad', header: 'Unidad', render: (linea) => linea.unidad },
    { key: 'cantidad', header: 'Cantidad', render: (linea) => linea.cantidad },
    { key: 'precio', header: 'Precio unitario', render: (linea) => linea.precio_unitario },
    { key: 'subtotal', header: 'Subtotal', render: (linea) => linea.subtotal },
  ]

  const venta = consulta.data
  return <section role="region" aria-label={'Detalle de la venta ' + ventaId} tabIndex={0}>
    <div className="collection-heading">
      <h2>Detalle de la venta #{ventaId}</h2>
      <Button onClick={onCerrar}>Cerrar detalle</Button>
    </div>
    {consulta.pending && <Loading>Cargando detalle de la venta…</Loading>}
    {!consulta.pending && consulta.error && <ApiFeedback error={consulta.error} onRetry={consulta.reintentar} />}
    {!consulta.pending && !consulta.error && venta && <>
      <dl>
        <dt>Estado</dt><dd>{venta.estado}</dd>
        <dt>Total</dt><dd>{venta.total}</dd>
        <dt>Vendedor</dt><dd>{venta.vendedor.username}</dd>
        <dt>Fecha</dt><dd><time dateTime={venta.creado_en}>{formatearFecha(venta.creado_en)}</time></dd>
        <dt>Clave de operación</dt><dd>{venta.clave_operacion}</dd>
        <dt>Observaciones</dt><dd>{venta.observaciones || 'Sin observaciones'}</dd>
      </dl>
      <div className="table-scroll" role="region" aria-label={'Líneas históricas de la venta ' + venta.id} tabIndex={0}>
        <table>
          <caption className="sr-only">Líneas históricas de la venta {venta.id}</caption>
          <thead><tr>{columnas.map((columna) => <th key={columna.key} scope="col">{columna.header}</th>)}</tr></thead>
          <tbody>{venta.detalles.map((linea) => <tr key={linea.id}>
            {columnas.map((columna) => <td key={columna.key}>{columna.render(linea)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      {venta.anulacion && <section role="group" aria-label="Anulación auditada">
        <h3>Anulación auditada</h3>
        <dl>
          <dt>Actor</dt><dd>{venta.anulacion.usuario.username}</dd>
          <dt>Motivo</dt><dd>{venta.anulacion.motivo}</dd>
          <dt>Clave de operación</dt><dd>{venta.anulacion.clave_operacion}</dd>
          <dt>Fecha</dt><dd><time dateTime={venta.anulacion.creado_en}>{formatearFecha(venta.anulacion.creado_en)}</time></dd>
        </dl>
      </section>}
      {puedeAnular && venta.estado === 'confirmada' && <Button onClick={() => onSolicitarAnulacion(venta)}>
        Solicitar anulación
      </Button>}
      <MovimientosVenta key={venta.id} ventaId={venta.id} refreshKey={refreshKey} />
    </>}
  </section>
}
