import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiException, isAbortError } from '../../../api/errors'
import type { Pagina } from '../../../api/types'
import { usePermiso, useSesion } from '../../../app/providers/SessionContext'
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
import { actualizarCliente, crearCliente, listarClientes } from '../api'
import type { ActualizarClienteSolicitud, Cliente, DatosCliente } from '../types'

type EstadoFiltro = '' | 'true' | 'false'
type Modo = { modo: 'crear' } | { modo: 'editar'; cliente: Cliente }
const DESCRIPCION = 'Registra y administra los clientes del negocio activo.'

export function ClientesPage() {
  const { negocioId } = useSesion()
  return (
    <section>
      {negocioId === null
        ? <>
            <PageHeading title="Clientes" description={DESCRIPCION} eyebrow="VENTAS" />
            <EmptyState title="Sin negocio activo">Selecciona un negocio para ver sus clientes.</EmptyState>
          </>
        : <ClientesNegocio key={negocioId} />}
    </section>
  )
}

function ClientesNegocio() {
  const { negocioId } = useSesion()
  const puedeListar = usePermiso('listar_clientes')
  const puedeCrear = usePermiso('crear_cliente')
  const puedeEditar = usePermiso('editar_cliente')
  const [modal, setModal] = useState<Modo | null>(null)
  const [refresco, setRefresco] = useState(0)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [errorEstado, setErrorEstado] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<number | null>(null)

  if (!puedeListar && !puedeCrear && !puedeEditar) return <AccessDenied />

  function limpiar() { setMensaje(null); setErrorEstado(null) }

  async function cambiarEstado(cliente: Cliente) {
    if (negocioId === null || ocupado !== null) return
    limpiar()
    setOcupado(cliente.id)
    try {
      const actualizado = await actualizarCliente(negocioId, cliente.id, { activo: !cliente.activo })
      setMensaje(`Cliente «${actualizado.nombre}» ${actualizado.activo ? 'activado' : 'desactivado'}.`)
      setRefresco((n) => n + 1)
    } catch (error) {
      setErrorEstado(error instanceof ApiException ? error.detail : 'No se pudo cambiar el estado del cliente.')
    } finally {
      setOcupado(null)
    }
  }

  return (
    <>
      <PageHeading
        title="Clientes"
        description={DESCRIPCION}
        eyebrow="VENTAS"
        actions={puedeCrear ? (
          <Button type="button" variant="primary" onClick={() => { limpiar(); setModal({ modo: 'crear' }) }}>Crear cliente</Button>
        ) : undefined}
      />
      {mensaje && <p role="status">{mensaje}</p>}
      {errorEstado && <ErrorMessage>{errorEstado}</ErrorMessage>}

      {puedeListar
        ? <ListaClientes refresco={refresco} puedeEditar={puedeEditar} ocupado={ocupado}
            onEditar={(cliente) => { limpiar(); setModal({ modo: 'editar', cliente }) }}
            onCambiarEstado={cambiarEstado} />
        : <p>No tienes permiso para listar clientes.</p>}

      {modal && (
        <FormularioCliente
          inicial={modal.modo === 'editar' ? modal.cliente : null}
          onClose={() => setModal(null)}
          onGuardado={(cliente) => {
            setModal(null)
            setMensaje(`Cliente «${cliente.nombre}» guardado correctamente.`)
            setRefresco((n) => n + 1)
          }}
        />
      )}
    </>
  )
}

function ListaClientes({ refresco, puedeEditar, ocupado, onEditar, onCambiarEstado }: {
  refresco: number
  puedeEditar: boolean
  ocupado: number | null
  onEditar: (cliente: Cliente) => void
  onCambiarEstado: (cliente: Cliente) => void
}) {
  const [page, setPage] = useState(1)
  const [busqueda, setBusqueda] = useState('')
  const [estado, setEstado] = useState<EstadoFiltro>('')
  const [filtros, setFiltros] = useState<{ search: string; activo: EstadoFiltro }>({ search: '', activo: '' })

  const cargar = useCallback(
    async ({ negocioId, signal }: ContextoConsulta): Promise<Pagina<Cliente> | null> => {
      if (negocioId === null) return null
      try {
        return await listarClientes(negocioId, {
          page, signal,
          ...(filtros.search ? { search: filtros.search } : {}),
          ...(filtros.activo ? { activo: filtros.activo === 'true' } : {}),
        })
      } catch (error) {
        // Un cambio puede sacar la última fila de esta página.
        if (!signal.aborted && error instanceof ApiException && error.status === 404 && page > 1) setPage(1)
        throw error
      }
    },
    [page, filtros],
  )
  const { data, error, pending, reintentar } = useConsultaContexto(cargar, refresco)

  function aplicar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    setFiltros({ search: busqueda.trim(), activo: estado })
    setPage(1)
  }

  return (
    <>
      <FilterBar ariaLabel="Filtrar clientes" onSubmit={aplicar}>
        <TextField label="Buscar por nombre, documento, teléfono o email" name="search" value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)} maxLength={150} autoComplete="off" />
        <SelectField label="Estado" name="activo" value={estado} onChange={(e) => setEstado(e.target.value as EstadoFiltro)}>
          <option value="">Todos</option>
          <option value="true">Activos</option>
          <option value="false">Inactivos</option>
        </SelectField>
      </FilterBar>

      <PaginatedTable
        title="Clientes del negocio activo"
        loadingLabel="Cargando clientes…"
        emptyTitle="No hay clientes"
        page={page}
        pagina={data}
        pending={pending}
        error={error}
        onPage={setPage}
        onRetry={reintentar}
        rowKey={(c) => c.id}
        columns={[
          { key: 'nombre', header: 'Nombre', render: (c: Cliente) => c.nombre },
          { key: 'documento', header: 'Documento', render: (c: Cliente) => c.documento || '—' },
          { key: 'telefono', header: 'Teléfono', render: (c: Cliente) => c.telefono || '—' },
          { key: 'email', header: 'Email', render: (c: Cliente) => c.email || '—' },
          { key: 'estado', header: 'Estado', render: (c: Cliente) => <StatusBadge active={c.activo} label={c.activo ? 'Activo' : 'Inactivo'} /> },
          ...(puedeEditar
            ? [{
                key: 'acciones',
                header: 'Acciones',
                render: (c: Cliente) => (
                  <div className="table-actions">
                    <button type="button" className="btn-icon" onClick={() => onEditar(c)} disabled={ocupado !== null}
                      aria-label={`Editar ${c.nombre}`} title="Editar">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5Z" />
                      </svg>
                    </button>
                    <button type="button" className={`btn-icon ${c.activo ? 'btn-icon-danger' : 'btn-icon-success'}`}
                      onClick={() => onCambiarEstado(c)} disabled={ocupado !== null}
                      aria-label={`${c.activo ? 'Desactivar' : 'Activar'} ${c.nombre}`} title={c.activo ? 'Desactivar' : 'Activar'}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="10" />
                        <path d={c.activo ? 'm9 9 6 6m0-6-6 6' : 'm7 12 3 3 7-7'} />
                      </svg>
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

const VACIO: DatosCliente = { nombre: '', documento: '', telefono: '', email: '', direccion: '' }
const CAMPOS: { campo: keyof DatosCliente; label: string; max: number; type?: string }[] = [
  { campo: 'nombre', label: 'Nombre', max: 150 },
  { campo: 'documento', label: 'Documento (cédula o RUC)', max: 20 },
  { campo: 'telefono', label: 'Teléfono', max: 30, type: 'tel' },
  { campo: 'email', label: 'Email', max: 150, type: 'email' },
  { campo: 'direccion', label: 'Dirección', max: 250 },
]

function FormularioCliente({ inicial, onClose, onGuardado }: {
  inicial: Cliente | null
  onClose: () => void
  onGuardado: (cliente: Cliente) => void
}) {
  const { negocioId } = useSesion()
  const [datos, setDatos] = useState<DatosCliente>(inicial
    ? { nombre: inicial.nombre, documento: inicial.documento, telefono: inicial.telefono, email: inicial.email, direccion: inicial.direccion }
    : VACIO)
  const [activo, setActivo] = useState(inicial?.activo ?? true)
  const [errores, setErrores] = useState<Record<string, string[]>>({})
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const enviando = useRef(false) // bloqueo síncrono contra doble envío
  const controller = useRef<AbortController | null>(null)

  useEffect(() => () => controller.current?.abort(), [])

  async function enviar() {
    if (enviando.current || negocioId === null) return
    setErrorGeneral(null)
    const limpios = Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, v.trim()])) as unknown as DatosCliente
    if (limpios.nombre === '') {
      setErrores({ nombre: ['El nombre es obligatorio.'] })
      return
    }
    setErrores({})

    let cambios: ActualizarClienteSolicitud | null = null
    if (inicial) {
      cambios = {}
      for (const { campo } of CAMPOS) if (limpios[campo] !== inicial[campo]) cambios[campo] = limpios[campo]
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
        ? await actualizarCliente(negocioId, inicial.id, cambios, { signal: actual.signal })
        : await crearCliente(negocioId, limpios, { signal: actual.signal })
      if (actual.signal.aborted) return
      onGuardado(guardado)
    } catch (error) {
      if (actual.signal.aborted || isAbortError(error)) return
      if (error instanceof ApiException) {
        setErrores(error.errors ?? {})
        setErrorGeneral(error.detail)
      } else {
        setErrorGeneral('No se pudo guardar el cliente.')
      }
    } finally {
      enviando.current = false
      if (!actual.signal.aborted) setPending(false)
    }
  }

  return (
    <FormModal
      open
      title={inicial ? 'Editar cliente' : 'Crear cliente'}
      onClose={onClose}
      onSubmit={() => void enviar()}
      pending={pending}
      actionText={inicial ? 'Guardar cambios' : 'Crear cliente'}
    >
      {CAMPOS.map(({ campo, label, max, type }) => (
        <TextField key={campo} label={label} name={campo} type={type} value={datos[campo]}
          onChange={(e) => setDatos((d) => ({ ...d, [campo]: e.target.value }))}
          errors={errores[campo] ?? []} required={campo === 'nombre'} maxLength={max} autoComplete="off" />
      ))}
      {inicial && (
        <div className="field">
          <label>
            <input type="checkbox" name="activo" checked={activo} onChange={(e) => setActivo(e.target.checked)}
              aria-invalid={(errores.activo ?? []).length > 0} />{' '}
            Cliente activo
          </label>
          {(errores.activo ?? []).map((m) => <p key={m} role="alert">{m}</p>)}
        </div>
      )}
      {errorGeneral && <ErrorMessage>{errorGeneral}</ErrorMessage>}
      {(errores.non_field_errors ?? []).map((m) => <ErrorMessage key={m}>{m}</ErrorMessage>)}
    </FormModal>
  )
}
