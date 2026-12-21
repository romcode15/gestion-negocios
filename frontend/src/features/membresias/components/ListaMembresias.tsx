import type { ApiException } from '../../../api/errors'
import type { Pagina } from '../../../api/types'
import { PaginatedTable } from '../../../components/ui/PaginatedTable'
import type { TableColumn } from '../../../components/ui/DataTable'
import type { Rol } from '../../roles/types'
import type { EstadoRoles } from '../seleccion'
import { nombreRol } from '../seleccion'
import type { Membresia } from '../types'
import { CambiarRolForm } from './CambiarRolForm'
import { StatusBadge } from '../../../components/ui/StatusBadge'

type Props = {
  page: number
  pagina: Pagina<Membresia> | null
  pendiente: boolean
  error: ApiException | null
  rolesPorId: Record<number, Rol>
  estadoRoles: EstadoRoles
  negocioId: number | null
  puedeAsignar: boolean
  onPagina: (page: number) => void
  onReintentar: () => void
  onActualizado: (membresia: Membresia) => void
  onCambiarRol?: (membresia: Membresia) => void
}

export function ListaMembresias({
  page,
  pagina,
  pendiente,
  error,
  rolesPorId,
  estadoRoles,
  negocioId,
  puedeAsignar,
  onPagina,
  onReintentar,
  onActualizado,
  onCambiarRol,
}: Props) {
  const columns: TableColumn<Membresia>[] = [
    { key: 'usuario', header: 'Usuario', render: (row) => row.usuario.username },
    { key: 'rol', header: 'Rol', render: (row) => nombreRol(rolesPorId, row.rol_id) },
    { key: 'activo', header: 'Estado', render: (row) => <StatusBadge active={row.activo} /> },
  ]
  if (puedeAsignar) {
    columns.push({
      key: 'cambiar',
      header: 'Acciones',
      render: (row) => onCambiarRol
        ? (
          <button
            type="button"
            className="btn-icon"
            onClick={() => onCambiarRol(row)}
            aria-label={'Cambiar rol de ' + row.usuario.username}
            title="Cambiar rol"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </button>
        )
        : <CambiarRolForm key={row.id + ':' + row.rol_id} membresia={row} negocioId={negocioId} estadoRoles={estadoRoles} onActualizado={onActualizado} />,
    })
  }
  return <PaginatedTable title="Miembros del negocio" loadingLabel="Cargando membresías…" emptyTitle="No hay membresías"
    page={page} pagina={pagina} pending={pendiente} error={error} onPage={onPagina} onRetry={onReintentar} columns={columns} rowKey={(row) => row.id} />
}
