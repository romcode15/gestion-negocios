import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiException, isAbortError } from '../../../api/errors'
import { useSesion, usePermiso } from '../../../app/providers/SessionContext'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import { AccessDenied, EmptyState, ErrorMessage } from '../../../components/feedback/Feedback'
import { Button } from '../../../components/ui/Button'
import { FilterBar } from '../../../components/ui/FilterBar'
import { FormModal } from '../../../components/ui/FormModal'
import { PageHeading } from '../../../components/ui/PageHeading'
import { PaginatedTable } from '../../../components/ui/PaginatedTable'
import { SelectField } from '../../../components/ui/SelectField'
import { StatusBadge } from '../../../components/ui/StatusBadge'
import { TextField } from '../../../components/ui/TextField'
import type { Pagina } from '../../../api/types'
import type { ConfigCatalogoNombrado, FiltrosNombrados, NombradoBase } from '../tipos'

type EstadoFiltro = '' | 'true' | 'false'
type Modo = { modo: 'crear' } | { modo: 'editar'; item: NombradoBase }

export function CatalogoNombradoPage<T extends NombradoBase>({ config }: { config: ConfigCatalogoNombrado<T> }) {
  const { negocioId } = useSesion()
  return (
    <section>
      {negocioId === null
        ? <>
            <PageHeading title={config.titulo} description={`Administra el catálogo de ${config.titulo.toLowerCase()} del negocio activo.`} eyebrow="CATÁLOGO" />
            <EmptyState title="Sin negocio activo">Selecciona un negocio para ver sus {config.titulo.toLowerCase()}.</EmptyState>
          </>
        : <CatalogoNegocio key={negocioId} config={config} />}
    </section>
  )
}

function CatalogoNegocio<T extends NombradoBase>({ config }: { config: ConfigCatalogoNombrado<T> }) {
  const { negocioId } = useSesion()
  const puedeListar = usePermiso(config.permisos.listar)
  const puedeCrear = usePermiso(config.permisos.crear)
  const puedeEditar = usePermiso(config.permisos.editar)
  const [modal, setModal] = useState<Modo | null>(null)
  const [refresco, setRefresco] = useState(0)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [errorEstado, setErrorEstado] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<number | null>(null)

  if (!puedeListar && !puedeCrear && !puedeEditar) return <AccessDenied />

  // Activa o desactiva con PATCH; no borra datos.
  async function cambiarEstado(item: T) {
    if (negocioId === null || ocupado !== null) return
    setMensaje(null)
    setErrorEstado(null)
    setOcupado(item.id)
    try {
      const actualizado = await config.api.actualizar(negocioId, item.id, { activo: !item.activo })
      setMensaje(`${config.singular[0].toUpperCase()}${config.singular.slice(1)} «${actualizado.nombre}» ${actualizado.activo ? 'activada' : 'desactivada'}.`)
      setRefresco((n) => n + 1)
    } catch (error) {
      setErrorEstado(error instanceof ApiException ? error.detail : `No se pudo cambiar el estado de la ${config.singular}.`)
    } finally {
      setOcupado(null)
    }
  }

  return (
    <>
      <PageHeading
        title={config.titulo}
        description={`Administra el catálogo de ${config.titulo.toLowerCase()} del negocio activo.`}
        eyebrow="CATÁLOGO"
        actions={puedeCrear ? (
          <Button type="button" variant="primary" onClick={() => { setMensaje(null); setErrorEstado(null); setModal({ modo: 'crear' }) }}>
            Crear {config.singular}
          </Button>
        ) : undefined}
      />
      {mensaje && <p role="status">{mensaje}</p>}
      {errorEstado && <ErrorMessage>{errorEstado}</ErrorMessage>}

      {puedeListar
        ? <ListaNombrados<T>
            config={config}
            refresco={refresco}
            puedeEditar={puedeEditar}
            ocupado={ocupado}
            onEditar={(item) => { setMensaje(null); setErrorEstado(null); setModal({ modo: 'editar', item }) }}
            onCambiarEstado={cambiarEstado} />
        : <p>No tienes permiso para listar {config.titulo.toLowerCase()}.</p>}

      {modal && (
        <FormularioNombrado<T>
          config={config}
          inicial={modal.modo === 'editar' ? (modal.item as T) : null}
          onClose={() => setModal(null)}
          onGuardado={(item) => {
            setModal(null)
            setMensaje(`${config.singular[0].toUpperCase()}${config.singular.slice(1)} «${item.nombre}» guardada correctamente.`)
            setRefresco((n) => n + 1) // vuelve a pedir la lista al servidor
          }}
        />
      )}
    </>
  )
}

function ListaNombrados<T extends NombradoBase>({ config, refresco, puedeEditar, ocupado, onEditar, onCambiarEstado }: {
  config: ConfigCatalogoNombrado<T>
  refresco: number
  puedeEditar: boolean
  ocupado: number | null
  onEditar: (item: T) => void
  onCambiarEstado: (item: T) => void
}) {
  const [page, setPage] = useState(1)
  const [busqueda, setBusqueda] = useState('')
  const [estado, setEstado] = useState<EstadoFiltro>('')
  const [filtros, setFiltros] = useState<{ search: string; activo: EstadoFiltro }>({ search: '', activo: '' })

  const cargar = useCallback(
    async ({ negocioId, signal }: ContextoConsulta): Promise<Pagina<T> | null> => {
      if (negocioId === null) return null
      const f: FiltrosNombrados = {}
      if (filtros.search) f.search = filtros.search
      if (filtros.activo) f.activo = filtros.activo === 'true'
      try {
        return await config.api.listar(negocioId, { page, signal, ...f }) as Pagina<T>
      } catch (error) {
        // Un cambio puede sacar la última fila de esta página.
        if (!signal.aborted && error instanceof ApiException && error.status === 404 && page > 1) setPage(1)
        throw error
      }
    },
    [config, page, filtros],
  )
  const { data, error, pending, reintentar } = useConsultaContexto(cargar, refresco)

  function aplicar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    setFiltros({ search: busqueda.trim(), activo: estado })
    setPage(1)
  }

  return (
    <>
      <FilterBar ariaLabel={`Filtrar ${config.titulo.toLowerCase()}`} onSubmit={aplicar}>
        <TextField label="Buscar por nombre" name="search" value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)} maxLength={150} autoComplete="off" />
        <SelectField label="Estado" name="activo" value={estado}
          onChange={(e) => setEstado(e.target.value as EstadoFiltro)}>
          <option value="">Todas</option>
          <option value="true">Activas</option>
          <option value="false">Inactivas</option>
        </SelectField>
      </FilterBar>

      <PaginatedTable
        title={`${config.titulo} del negocio activo`}
        loadingLabel={`Cargando ${config.titulo.toLowerCase()}…`}
        emptyTitle={`No hay ${config.titulo.toLowerCase()}`}
        page={page}
        pagina={data}
        pending={pending}
        error={error}
        onPage={setPage}
        onRetry={reintentar}
        rowKey={(item) => item.id}
        columns={[
          { key: 'nombre', header: 'Nombre', render: (item: T) => item.nombre },
          { key: 'estado', header: 'Estado', render: (item: T) => <StatusBadge active={item.activo} label={item.activo ? 'Activa' : 'Inactiva'} /> },
          ...(puedeEditar
            ? [{
                key: 'acciones',
                header: 'Acciones',
                render: (item: T) => (
                  <div className="table-actions">
                    <button
                      type="button"
                      className="btn-icon"
                      onClick={() => onEditar(item)}
                      disabled={ocupado !== null}
                      aria-label={`Editar ${item.nombre}`}
                      title="Editar"
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5Z" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className={`btn-icon ${item.activo ? 'btn-icon-danger' : 'btn-icon-success'}`}
                      onClick={() => onCambiarEstado(item)}
                      disabled={ocupado !== null}
                      aria-label={`${item.activo ? 'Desactivar' : 'Activar'} ${item.nombre}`}
                      title={item.activo ? 'Desactivar' : 'Activar'}
                    >
                      {ocupado === item.id
                        ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" style={{ animation: 'feedback-spin .8s linear infinite' }}><path d="M21 12a9 9 0 1 1-6.219-8.56" /></svg>
                        : item.activo
                          ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m9 9 6 6m0-6-6 6" /></svg>
                          : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m7 12 3 3 7-7" /></svg>
                      }
                    </button>
                  </div>
                ),
              }]
            : []),
        ]}
      />
    </>
  )
}

function validarNombre(nombre: string): Record<string, string[]> {
  if (nombre === '') return { nombre: ['El nombre es obligatorio.'] }
  if (nombre.length > 150) return { nombre: ['El nombre no puede superar 150 caracteres.'] }
  return {}
}

function FormularioNombrado<T extends NombradoBase>({ config, inicial, onClose, onGuardado }: {
  config: ConfigCatalogoNombrado<T>
  inicial: T | null
  onClose: () => void
  onGuardado: (item: T) => void
}) {
  const { negocioId } = useSesion()
  const [nombre, setNombre] = useState(inicial?.nombre ?? '')
  const [activo, setActivo] = useState(inicial?.activo ?? true)
  const [errores, setErrores] = useState<Record<string, string[]>>({})
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const enviando = useRef(false) // bloqueo síncrono contra doble envío
  const controller = useRef<AbortController | null>(null)

  // Si el modal se cierra o cambia el negocio, se cancela lo pendiente.
  useEffect(() => () => controller.current?.abort(), [])

  async function enviar() {
    if (enviando.current || negocioId === null) return
    setErrorGeneral(null)
    const n = nombre.trim()
    const invalidos = validarNombre(n)
    if (Object.keys(invalidos).length > 0) {
      setErrores(invalidos)
      return
    }
    setErrores({})

    let cambios: { nombre?: string; activo?: boolean } | null = null
    if (inicial) {
      cambios = {}
      if (n !== inicial.nombre) cambios.nombre = n
      if (activo !== inicial.activo) cambios.activo = activo
      if (Object.keys(cambios).length === 0) {
        onClose() // el contrato rechaza un PATCH vacío
        return
      }
    }

    enviando.current = true
    controller.current?.abort()
    const actual = new AbortController()
    controller.current = actual
    setPending(true)
    try {
      const guardado = inicial && cambios
        ? await config.api.actualizar(negocioId, inicial.id, cambios, { signal: actual.signal })
        : await config.api.crear(negocioId, { nombre: n }, { signal: actual.signal })
      if (actual.signal.aborted) return
      onGuardado(guardado)
    } catch (error) {
      if (actual.signal.aborted || isAbortError(error)) return
      if (error instanceof ApiException) {
        setErrores(error.errors ?? {}) // se conservan los datos escritos
        setErrorGeneral(error.detail)
      } else {
        setErrorGeneral(`No se pudo guardar la ${config.singular}.`)
      }
    } finally {
      enviando.current = false
      if (!actual.signal.aborted) setPending(false)
    }
  }

  const titulo = inicial ? `Editar ${config.singular}` : `Crear ${config.singular}`
  return (
    <FormModal
      open
      title={titulo}
      onClose={onClose}
      onSubmit={() => void enviar()}
      pending={pending}
      actionText={inicial ? 'Guardar cambios' : `Crear ${config.singular}`}
    >
      <TextField
        label="Nombre"
        name="nombre"
        value={nombre}
        onChange={(e) => setNombre(e.target.value)}
        errors={errores.nombre ?? []}
        required
        maxLength={150}
        autoComplete="off"
      />
      {inicial && (
        <div className="field">
          <label>
            <input
              type="checkbox"
              name="activo"
              checked={activo}
              onChange={(e) => setActivo(e.target.checked)}
              aria-invalid={(errores.activo ?? []).length > 0}
            />{' '}
            {config.singular[0].toUpperCase()}{config.singular.slice(1)} activa
          </label>
          {(errores.activo ?? []).map((m) => <p key={m} role="alert">{m}</p>)}
        </div>
      )}
      {errorGeneral && <ErrorMessage>{errorGeneral}</ErrorMessage>}
      {(errores.non_field_errors ?? []).map((m) => <ErrorMessage key={m}>{m}</ErrorMessage>)}
    </FormModal>
  )
}
