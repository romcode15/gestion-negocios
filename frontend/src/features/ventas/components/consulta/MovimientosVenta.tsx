import { useCallback, useState } from 'react'
import { ApiException } from '../../../../api/errors'
import { usePermiso } from '../../../../app/providers/SessionContext'
import { useConsultaContexto } from '../../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../../app/providers/useConsultaContexto'
import type { TableColumn } from '../../../../components/ui/DataTable'
import { PaginatedTable } from '../../../../components/ui/PaginatedTable'
import { listarMovimientosVenta } from '../../api'
import type { MovimientoVenta } from '../../types'

function formatearFecha(iso: string): string {
  const fecha = new Date(iso)
  return Number.isNaN(fecha.getTime()) ? iso : fecha.toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
}

// Kelvin/F8. La trazabilidad tiene paginación propia y admite solo `page`.
// No exige listar_movimientos ni consultar_existencias y no muestra el producto
// actual: el detalle canónico conserva su snapshot por separado.
export function MovimientosVenta({ ventaId, refreshKey }: { ventaId: number; refreshKey: number }) {
  const puedeRegistrar = usePermiso('registrar_venta')
  const puedeListar = usePermiso('listar_ventas')
  const puedeAnular = usePermiso('anular_venta')
  const puedeConsultar = puedeRegistrar || puedeListar || puedeAnular
  const [page, setPage] = useState(1)

  const cargar = useCallback(async ({ negocioId, signal }: ContextoConsulta) => {
    if (negocioId === null || !puedeConsultar) return null
    try {
      return await listarMovimientosVenta(negocioId, ventaId, { page, signal })
    } catch (error) {
      // Una anulación puede cambiar el número de vínculos: recuperar la primera
      // página sin descartar la selección ni lanzar una consulta prohibida.
      if (!signal.aborted && error instanceof ApiException && error.status === 404 && page > 1) setPage(1)
      throw error
    }
  }, [ventaId, page, puedeConsultar])
  const consulta = useConsultaContexto(cargar, refreshKey)

  if (!puedeConsultar) return <p role="note">La trazabilidad requiere uno de los permisos de ventas.</p>

  const columnas: TableColumn<MovimientoVenta>[] = [
    { key: 'detalle', header: 'Línea', render: (vinculo) => 'Detalle #' + vinculo.detalle_id },
    { key: 'operacion', header: 'Operación', render: (vinculo) => vinculo.operacion === 'venta'
      ? 'Salida por venta · ' + vinculo.movimiento.tipo
      : 'Reposición por anulación · ' + vinculo.movimiento.tipo },
    { key: 'movimiento', header: 'Movimiento', render: (vinculo) => '#' + vinculo.movimiento.id + ' · ' + vinculo.movimiento.clave_operacion },
    { key: 'actor', header: 'Actor', render: (vinculo) => vinculo.movimiento.usuario.username },
    { key: 'fecha', header: 'Fecha', render: (vinculo) => (
      <time dateTime={vinculo.movimiento.creado_en}>{formatearFecha(vinculo.movimiento.creado_en)}</time>
    ) },
    { key: 'anterior', header: 'Saldo anterior', render: (vinculo) => vinculo.movimiento.saldo_anterior },
    { key: 'delta', header: 'Delta', render: (vinculo) => vinculo.movimiento.cantidad },
    { key: 'posterior', header: 'Saldo posterior', render: (vinculo) => vinculo.movimiento.saldo_posterior },
  ]

  return <PaginatedTable
    title="Trazabilidad de movimientos"
    loadingLabel="Cargando movimientos vinculados…"
    emptyTitle="No hay movimientos vinculados"
    page={page}
    pagina={consulta.data}
    pending={consulta.pending}
    error={consulta.error}
    onPage={setPage}
    onRetry={consulta.reintentar}
    columns={columnas}
    rowKey={(vinculo) => vinculo.detalle_id + ':' + vinculo.operacion + ':' + vinculo.movimiento.id}
  />
}
