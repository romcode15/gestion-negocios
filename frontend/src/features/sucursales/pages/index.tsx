import { useCallback, useState } from 'react'
import { usePermiso, useSesion } from '../../../app/providers/SessionContext'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { navegar } from '../../../app/routes/navigation'
import { useToast } from '../../../components/feedback/ToastContext'
import { Button } from '../../../components/ui/Button'
import { PageHeading } from '../../../components/ui/PageHeading'
import { PaginatedTable } from '../../../components/ui/PaginatedTable'
import { StatusBadge } from '../../../components/ui/StatusBadge'
import { listarSucursales } from '../api'
import { CrearSucursalModal } from '../components/CrearSucursalModal'
import type { Sucursal } from '../types'

export function SucursalesPage() {
  const { negocioId, sesion, store, pending } = useSesion()
  const { notify } = useToast()
  const puedeCrear = usePermiso('crear_sucursal')
  const [page, setPage] = useState(1)
  const [modal, setModal] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const negocio = sesion?.negocios.find((n) => n.id === negocioId)
  const cargar = useCallback(({ negocioId: id, signal }: ContextoConsulta) => {
    if (id === null) throw new Error('Selecciona una sede principal.')
    return listarSucursales(id, { page, signal })
  }, [page])
  const consulta = useConsultaContexto(cargar, refresh)

  async function actualizarAccesos(sucursal?: Sucursal) {
    const actualizada = await store.actualizarSesion()
    if (store.getSnapshot().status !== 'authenticated') return
    notify({ type: actualizada ? 'success' : 'warning', title: sucursal ? 'Sucursal creada' : actualizada ? 'Accesos actualizados' : 'Accesos sin actualizar',
      message: actualizada ? (sucursal ? sucursal.nombre + ' ya está disponible en el selector de local.' : 'Puedes seleccionar tus locales autorizados.')
        : sucursal ? 'El local está guardado. No se pudo actualizar el selector; usa Actualizar accesos para reintentar.'
          : 'No se pudieron actualizar tus accesos. Inténtalo de nuevo.' })
  }
  function ir(local: Sucursal) {
    store.cambiarNegocio(local.id)
    navegar('/')
  }

  return <>
    <PageHeading title="Sucursales" description={'Administra los locales de ' + (negocio?.nombre ?? 'tu negocio') + '. Cada local mantiene sus propios datos.'}
      actions={<><Button variant="secondary" disabled={pending} onClick={() => void actualizarAccesos()}>Actualizar accesos</Button>
        {puedeCrear && <Button onClick={() => setModal(true)}>Crear sucursal</Button>}</>} />
    <PaginatedTable title="Locales del negocio" loadingLabel="Cargando locales…" emptyTitle="Sin locales disponibles"
      page={page} pagina={consulta.data} pending={consulta.pending} error={consulta.error} onPage={setPage} onRetry={consulta.reintentar}
      rowKey={(local) => local.id} columns={[
        { key: 'nombre', header: 'Local', render: (local) => <>{local.nombre}{local.matriz_id === null && <small> · Principal</small>}</> },
        { key: 'direccion', header: 'Dirección', render: (local) => local.direccion || 'Sin dirección registrada' },
        { key: 'estado', header: 'Estado', render: (local) => <StatusBadge active={local.activo} /> },
        { key: 'acciones', header: 'Acciones', render: (local) => <Button variant="secondary" disabled={!local.activo || pending || local.id === negocioId || !sesion?.negocios.some((n) => n.id === local.id)}
          onClick={() => ir(local)}> {local.id === negocioId ? 'Estás aquí' : 'Abrir local'} </Button> },
      ]} />
    {negocioId !== null && modal && <CrearSucursalModal open onClose={() => setModal(false)} matrizId={negocioId}
      onCreado={(sucursal) => { setModal(false); setRefresh((v) => v + 1); void actualizarAccesos(sucursal) }} />}
  </>
}
