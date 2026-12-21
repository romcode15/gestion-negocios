import { useCallback, useMemo, useState } from 'react'
import { useSesion, usePermiso } from '../../../app/providers/SessionContext'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import type { Pagina } from '../../../api/types'
import { AccessDenied, EmptyState } from '../../../components/feedback/Feedback'
import { Button } from '../../../components/ui/Button'
import { PaginatedTable } from '../../../components/ui/PaginatedTable'
import { usePermisosDelegables } from '../components/usePermisosDelegables'
import { CrearRolModal } from '../components/CrearRolForm'
import { listarRoles } from '../api'
import type { Rol } from '../types'
import { PageHeading } from '../../../components/ui/PageHeading'

export function RolesPage() {
  const { negocioId } = useSesion()
  const puedeListar = usePermiso('listar_roles')
  const puedeCrear = usePermiso('crear_rol')
  const [refresco, setRefresco] = useState(0)
  const [modalAbierto, setModalAbierto] = useState(false)
  const [mensaje, setMensaje] = useState('')

  return (
    <section>
      <PageHeading
        title="Roles del negocio"
        description="Consulta los roles y configura los permisos delegables de tu equipo."
        actions={negocioId !== null && puedeCrear ? (
          <Button variant="primary" onClick={() => { setMensaje(''); setModalAbierto(true) }}>
            Crear rol
          </Button>
        ) : undefined}
      />
      {negocioId === null ? (
        <EmptyState title="Sin negocio activo">Selecciona un negocio para ver sus roles.</EmptyState>
      ) : !puedeListar && !puedeCrear ? (
        <AccessDenied />
      ) : (
        <div key={negocioId}>
          {mensaje && <p role="status">{mensaje}</p>}
          {puedeListar && (puedeCrear ? (
            <RolesConNombres key={refresco} />
          ) : (
            <TablaRoles key={refresco} nombres={null} />
          ))}
          {puedeCrear && (
            <CrearRolModal
              open={modalAbierto}
              onClose={() => setModalAbierto(false)}
              onCreado={(rol) => {
                setMensaje(`Rol «${rol.nombre}» creado correctamente.`)
                setRefresco((n) => n + 1)
              }}
            />
          )}
        </div>
      )}
    </section>
  )
}

// Solo se usa si el usuario tiene crear_rol: ahí sí puede consultar el catálogo.
function RolesConNombres() {
  const { data } = usePermisosDelegables()
  const nombres = useMemo(
    () => (data ? new Map(data.map((permiso) => [permiso.id, permiso.codigo])) : null),
    [data],
  )
  return <TablaRoles nombres={nombres} />
}

function descripcionPermisos(rol: Rol, nombres: Map<number, string> | null): string {
  if (rol.permiso_ids.length === 0) return 'Sin permisos'
  if (nombres === null) return `${rol.permiso_ids.length} permisos (IDs: ${rol.permiso_ids.join(', ')})`
  return rol.permiso_ids.map((id) => nombres.get(id) ?? `Permiso #${id}`).join(', ')
}

function TablaRoles({ nombres }: { nombres: Map<number, string> | null }) {
  const [page, setPage] = useState(1)

  const cargar = useCallback(
    ({ negocioId, signal }: ContextoConsulta): Promise<Pagina<Rol> | null> => {
      if (negocioId === null) return Promise.resolve(null)
      return listarRoles(negocioId, { page, signal })
    },
    [page],
  )

  const { data, error, pending, reintentar } = useConsultaContexto(cargar)

  return <PaginatedTable title="Roles del negocio activo" loadingLabel="Cargando roles…" emptyTitle="No hay roles"
    page={page} pagina={data} pending={pending} error={error} onPage={setPage} onRetry={reintentar}
    rowKey={(rol) => rol.id} columns={[
      { key: 'nombre', header: 'Nombre', render: (rol) => rol.nombre },
      { key: 'tipo', header: 'Tipo', render: (rol) => rol.predefinido ? 'Predefinido' : 'Propio del negocio' },
      { key: 'permisos', header: 'Permisos', render: (rol) => descripcionPermisos(rol, nombres) },
    ]} />
}
