import { useCallback, useMemo, useState } from 'react'
import type { Pagina } from '../../../api/types'
import { usePermiso, useSesion } from '../../../app/providers/SessionContext'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import { AccessDenied } from '../../../components/feedback/Feedback'
import { Button } from '../../../components/ui/Button'
import { cargarPaginasRoles, cargarPaginasRolesAsignables } from '../catalogo'
import type { Rol } from '../../roles/types'
import { listarMembresias } from '../api'
import { CambiarRolModal } from '../components/CambiarRolForm'
import { CrearMembresiaModal } from '../components/CrearMembresiaForm'
import { ListaMembresias } from '../components/ListaMembresias'
import { conRoles, opcionesDeRoles } from '../seleccion'
import type { EstadoRoles } from '../seleccion'
import type { Membresia } from '../types'
import { PageHeading } from '../../../components/ui/PageHeading'

const paginaVaciaMembresias: Pagina<Membresia> = { count: 0, next: null, previous: null, results: [] }
const paginaVaciaRoles: Pagina<Rol> = { count: 0, next: null, previous: null, results: [] }

export function MembresiasPage() {
  const { sesion, negocioId, store } = useSesion()
  const puedeListar = usePermiso('listar_membresias')
  const puedeCrear = usePermiso('crear_membresia')
  const puedeAsignar = usePermiso('asignar_rol')
  const puedeListarRoles = usePermiso('listar_roles')
  const [page, setPage] = useState(1)
  const [mensaje, setMensaje] = useState('')
  const [modalCrear, setModalCrear] = useState(false)
  const [editandoRol, setEditandoRol] = useState<Membresia | null>(null)

  // Sin permiso o sin negocio activo no se lanza ninguna consulta de contexto.
  const cargarMembresias = useCallback(({ signal }: ContextoConsulta) => {
    if (!puedeListar || negocioId === null) return Promise.resolve(paginaVaciaMembresias)
    return listarMembresias(negocioId, { page, signal })
  }, [puedeListar, negocioId, page])

  const cargarRoles = useCallback(({ signal }: ContextoConsulta) => {
    if (!puedeListarRoles || negocioId === null) return Promise.resolve([paginaVaciaRoles])
    return cargarPaginasRoles(negocioId, signal)
  }, [puedeListarRoles, negocioId])

  const consultaMembresias = useConsultaContexto(cargarMembresias)
  const consultaRoles = useConsultaContexto(cargarRoles)
  const puedeConsultarAsignables = puedeCrear || puedeAsignar
  const cargarAsignables = useCallback(({ signal }: ContextoConsulta) => {
    if (!puedeConsultarAsignables || negocioId === null) return Promise.resolve([paginaVaciaRoles])
    return cargarPaginasRolesAsignables(negocioId, signal)
  }, [puedeConsultarAsignables, negocioId])
  const consultaAsignables = useConsultaContexto(cargarAsignables)

  const rolesPorId = useMemo(
    () => conRoles({}, [...(consultaRoles.data?.flatMap((pagina) => pagina.results) ?? []),
      ...(consultaAsignables.data?.flatMap((pagina) => pagina.results) ?? [])]),
    [consultaRoles.data, consultaAsignables.data],
  )
  const catalogoAsignable = useMemo(() => consultaAsignables.data?.flatMap((pagina) => pagina.results) ?? [], [consultaAsignables.data])
  const opcionesRoles = useMemo(
    () => opcionesDeRoles({}, catalogoAsignable, negocioId),
    [catalogoAsignable, negocioId],
  )

  const estadoRoles: EstadoRoles = {
    catalogo: catalogoAsignable,
    opciones: opcionesRoles,
    pagina: consultaAsignables.data?.[0] ?? null,
    pendiente: consultaAsignables.pending,
    error: consultaAsignables.error,
    puedeListar: puedeConsultarAsignables,
    onReintentar: consultaAsignables.reintentar,
  }

  function refrescar() {
    setPage(1)
    consultaMembresias.reintentar()
  }

  async function recargarSesion() {
    await store.restaurar()
    if (negocioId !== null) {
      try { store.cambiarNegocio(negocioId) } catch { /* El contexto ya no está autorizado. */ }
    }
  }

  function trasCrear(membresia: Membresia) {
    setMensaje('Miembro ' + membresia.usuario.username + ' incorporado.')
    refrescar()
  }

  function trasCambiarRol(actualizada: Membresia) {
    setMensaje('Rol de ' + actualizada.usuario.username + ' actualizado.')
    setEditandoRol(null)
    refrescar()
    if (actualizada.usuario.id === sesion?.usuario.id) void recargarSesion()
  }

  return <>
    <PageHeading
      title="Membresías del negocio"
      description="Administra las cuentas de tu equipo y asigna los roles de este negocio."
      actions={negocioId !== null && puedeCrear ? (
        <Button variant="primary" onClick={() => { setMensaje(''); setModalCrear(true) }}>
          Incorporar miembro
        </Button>
      ) : undefined}
    />
    {mensaje && <p role="status">{mensaje}</p>}
    {negocioId === null && <p className="feedback" role="note">Selecciona un negocio activo para ver sus membresías.</p>}
    {!puedeListar && <AccessDenied />}
    {puedeListar && <ListaMembresias
      page={page} pagina={consultaMembresias.data} pendiente={consultaMembresias.pending}
      error={consultaMembresias.error} rolesPorId={rolesPorId} estadoRoles={estadoRoles}
      negocioId={negocioId} puedeAsignar={puedeAsignar}
      onPagina={setPage} onReintentar={consultaMembresias.reintentar}
      onActualizado={trasCambiarRol}
      onCambiarRol={puedeAsignar ? (m) => { setMensaje(''); setEditandoRol(m) } : undefined}
    />}
    {!puedeCrear && <p className="feedback" role="note">No tienes permiso para incorporar miembros.</p>}
    {!puedeAsignar && <p className="feedback" role="note">No tienes permiso para cambiar roles.</p>}
    {puedeCrear && (
      <CrearMembresiaModal
        open={modalCrear}
        onClose={() => setModalCrear(false)}
        negocioId={negocioId}
        estadoRoles={estadoRoles}
        onCreado={trasCrear}
      />
    )}
    {puedeAsignar && editandoRol && (
      <CambiarRolModal
        key={editandoRol.id + ':' + editandoRol.rol_id}
        membresia={editandoRol}
        negocioId={negocioId}
        estadoRoles={estadoRoles}
        onClose={() => setEditandoRol(null)}
        onActualizado={trasCambiarRol}
      />
    )}
  </>
}
