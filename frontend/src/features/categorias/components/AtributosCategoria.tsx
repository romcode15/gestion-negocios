import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiException, isAbortError } from '../../../api/errors'
import type { Pagina } from '../../../api/types'
import { useSesion } from '../../../app/providers/SessionContext'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import { ErrorMessage } from '../../../components/feedback/Feedback'
import { Button } from '../../../components/ui/Button'
import { Modal } from '../../../components/ui/Modal'
import { PaginatedTable } from '../../../components/ui/PaginatedTable'
import { SelectField } from '../../../components/ui/SelectField'
import { StatusBadge } from '../../../components/ui/StatusBadge'
import { TextField } from '../../../components/ui/TextField'
import { actualizarAtributo, crearAtributo, listarAtributos } from '../api'
import type { ActualizarAtributoSolicitud, CrearAtributoSolicitud, DefinicionAtributo, OpcionAtributo, TipoAtributo } from '../atributos'
import type { Categoria } from '../types'

const TIPOS: { valor: TipoAtributo; etiqueta: string }[] = [
  { valor: 'texto', etiqueta: 'Texto' },
  { valor: 'decimal', etiqueta: 'Decimal' },
  { valor: 'booleano', etiqueta: 'Sí / no' },
  { valor: 'seleccion', etiqueta: 'Selección de opciones' },
]

interface Props {
  categoria: Categoria
  puedeEditar: boolean
  onClose: () => void
}

type Formulario = { modo: 'crear' } | { modo: 'editar'; atributo: DefinicionAtributo } | null

export function AtributosCategoria({ categoria, puedeEditar, onClose }: Props) {
  const { negocioId } = useSesion()
  const [page, setPage] = useState(1)
  const [formulario, setFormulario] = useState<Formulario>(null)
  const [refresco, setRefresco] = useState(0)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [errorEstado, setErrorEstado] = useState<string | null>(null)

  const cargar = useCallback(
    ({ negocioId: id, signal }: ContextoConsulta): Promise<Pagina<DefinicionAtributo> | null> =>
      id === null ? Promise.resolve(null) : listarAtributos(id, categoria.id, { page, signal }),
    [categoria.id, page],
  )
  const { data, error, pending, reintentar } = useConsultaContexto(cargar, refresco)

  async function cambiarEstado(atributo: DefinicionAtributo) {
    if (negocioId === null) return
    setMensaje(null)
    setErrorEstado(null)
    try {
      // Desactivar conserva los valores ya capturados en los productos.
      const actualizado = await actualizarAtributo(negocioId, categoria.id, atributo.id, { activo: !atributo.activo })
      setMensaje(`Atributo «${actualizado.etiqueta}» ${actualizado.activo ? 'activado' : 'desactivado'}.`)
      setRefresco((n) => n + 1)
    } catch (e) {
      setErrorEstado(e instanceof ApiException ? e.detail : 'No se pudo cambiar el estado del atributo.')
    }
  }

  return (
    <Modal open title={`Atributos de «${categoria.nombre}»`} onClose={onClose}>
      {!categoria.activo && <p role="note">La categoría está inactiva; sus atributos se conservan.</p>}
      {mensaje && <p role="status">{mensaje}</p>}
      {errorEstado && <ErrorMessage>{errorEstado}</ErrorMessage>}

      {puedeEditar && (
        <p>
          <Button type="button" onClick={() => { setMensaje(null); setErrorEstado(null); setFormulario({ modo: 'crear' }) }}>
            Agregar atributo
          </Button>
        </p>
      )}

      <PaginatedTable
        title="Atributos de la categoría"
        loadingLabel="Cargando atributos…"
        emptyTitle="No hay atributos"
        page={page}
        pagina={data}
        pending={pending}
        error={error}
        onPage={setPage}
        onRetry={reintentar}
        rowKey={(a) => a.id}
        columns={[
          { key: 'codigo', header: 'Código', render: (a: DefinicionAtributo) => a.codigo },
          { key: 'etiqueta', header: 'Etiqueta', render: (a: DefinicionAtributo) => a.etiqueta },
          { key: 'tipo', header: 'Tipo', render: (a: DefinicionAtributo) => TIPOS.find((t) => t.valor === a.tipo)?.etiqueta ?? a.tipo },
          { key: 'obligatorio', header: 'Obligatorio', render: (a: DefinicionAtributo) => (a.obligatorio ? 'Sí' : 'No') },
          { key: 'estado', header: 'Estado', render: (a: DefinicionAtributo) => <StatusBadge active={a.activo} /> },
          ...(puedeEditar
            ? [{
                key: 'acciones',
                header: 'Acciones',
                render: (a: DefinicionAtributo) => (
                  <div className="table-actions">
                    <Button type="button" variant="secondary" size="sm" onClick={() => { setMensaje(null); setErrorEstado(null); setFormulario({ modo: 'editar', atributo: a }) }}
                      aria-label={`Editar ${a.etiqueta}`}>Editar</Button>
                    <Button type="button" variant={a.activo ? 'danger' : 'secondary'} size="sm" onClick={() => void cambiarEstado(a)} aria-label={`${a.activo ? 'Desactivar' : 'Activar'} ${a.etiqueta}`}>
                      {a.activo ? 'Desactivar' : 'Activar'}
                    </Button>
                  </div>
                ),
              }]
            : []),
        ]}
      />

      {formulario && puedeEditar && (
        <FormularioAtributo
          key={formulario.modo === 'editar' ? formulario.atributo.id : 'nuevo'}
          categoria={categoria}
          inicial={formulario.modo === 'editar' ? formulario.atributo : null}
          onCancelar={() => setFormulario(null)}
          onGuardado={(a) => {
            setFormulario(null)
            setMensaje(`Atributo «${a.etiqueta}» guardado correctamente.`)
            setRefresco((n) => n + 1)
          }}
        />
      )}
    </Modal>
  )
}

// Formato de opciones: una por línea como "codigo: etiqueta".
function opcionesATexto(opciones: OpcionAtributo[]): string {
  return opciones.filter((o) => o.activo).map((o) => `${o.codigo}: ${o.etiqueta}`).join('\n')
}

function textoAOpciones(texto: string, previas: OpcionAtributo[]): { opciones?: OpcionAtributo[]; error?: string } {
  const lineas = texto.split('\n').map((l) => l.trim()).filter(Boolean)
  const opciones: OpcionAtributo[] = []
  for (const linea of lineas) {
    const separador = linea.indexOf(':')
    if (separador <= 0 || separador === linea.length - 1) return { error: 'Cada opción debe tener el formato código: etiqueta.' }
    const codigo = linea.slice(0, separador).trim()
    const etiqueta = linea.slice(separador + 1).trim()
    if (!codigo || !etiqueta) return { error: 'Cada opción debe tener código y etiqueta.' }
    opciones.push({ codigo, etiqueta, activo: true })
  }
  // Las opciones que se quitan del texto quedan inactivas, no se borran.
  for (const previa of previas) {
    if (previa.activo && !opciones.some((o) => o.codigo === previa.codigo)) opciones.push({ ...previa, activo: false })
  }
  return { opciones }
}

function FormularioAtributo({ categoria, inicial, onCancelar, onGuardado }: {
  categoria: Categoria
  inicial: DefinicionAtributo | null
  onCancelar: () => void
  onGuardado: (atributo: DefinicionAtributo) => void
}) {
  const { negocioId } = useSesion()
  const [codigo, setCodigo] = useState(inicial?.codigo ?? '')
  const [etiqueta, setEtiqueta] = useState(inicial?.etiqueta ?? '')
  const [tipo, setTipo] = useState<TipoAtributo>(inicial?.tipo ?? 'texto')
  const [obligatorio, setObligatorio] = useState(inicial?.obligatorio ?? false)
  const [opcionesTexto, setOpcionesTexto] = useState(inicial ? opcionesATexto(inicial.opciones) : '')
  const [errores, setErrores] = useState<Record<string, string[]>>({})
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const enviando = useRef(false)
  const controller = useRef<AbortController | null>(null)

  useEffect(() => () => controller.current?.abort(), [])

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (enviando.current || negocioId === null) return
    setErrorGeneral(null)
    const c = codigo.trim()
    const e = etiqueta.trim()
    const nuevos: Record<string, string[]> = {}
    if (c === '') nuevos.codigo = ['El código es obligatorio.']
    if (e === '') nuevos.etiqueta = ['La etiqueta es obligatoria.']
    let opciones: OpcionAtributo[] | undefined
    if (tipo === 'seleccion') {
      const r = textoAOpciones(opcionesTexto, inicial?.opciones ?? [])
      if (r.error) nuevos.opciones = [r.error]
      else if (!r.opciones?.some((o) => o.activo)) nuevos.opciones = ['Agrega al menos una opción.']
      else opciones = r.opciones
    }
    if (Object.keys(nuevos).length > 0) { setErrores(nuevos); return }
    setErrores({})

    let entrada: CrearAtributoSolicitud | null = null
    let cambios: ActualizarAtributoSolicitud | null = null
    if (inicial) {
      cambios = {}
      if (c !== inicial.codigo) cambios.codigo = c
      if (e !== inicial.etiqueta) cambios.etiqueta = e
      if (tipo !== inicial.tipo) cambios.tipo = tipo
      if (obligatorio !== inicial.obligatorio) cambios.obligatorio = obligatorio
      if (opciones && JSON.stringify(opciones) !== JSON.stringify(inicial.opciones)) cambios.opciones = opciones
      if (Object.keys(cambios).length === 0) { onCancelar(); return }
    } else {
      entrada = { codigo: c, etiqueta: e, tipo, obligatorio, ...(opciones ? { opciones } : {}) }
    }

    enviando.current = true
    controller.current?.abort()
    const actual = new AbortController()
    controller.current = actual
    setPending(true)
    try {
      const guardado = inicial && cambios
        ? await actualizarAtributo(negocioId, categoria.id, inicial.id, cambios, { signal: actual.signal })
        : await crearAtributo(negocioId, categoria.id, entrada as CrearAtributoSolicitud, { signal: actual.signal })
      if (actual.signal.aborted) return
      onGuardado(guardado)
    } catch (error) {
      if (actual.signal.aborted || isAbortError(error)) return
      if (error instanceof ApiException) {
        setErrores(error.errors ?? {})
        setErrorGeneral(error.detail)
      } else {
        setErrorGeneral('No se pudo guardar el atributo.')
      }
    } finally {
      enviando.current = false
      if (!actual.signal.aborted) setPending(false)
    }
  }

  return (
    <form onSubmit={(e) => void guardar(e)} noValidate aria-busy={pending} aria-label={inicial ? 'Editar atributo' : 'Nuevo atributo'}>
      <h3>{inicial ? 'Editar atributo' : 'Nuevo atributo'}</h3>
      <fieldset disabled={pending}>
        <TextField label="Código" name="codigo" value={codigo} onChange={(e) => setCodigo(e.target.value)}
          errors={errores.codigo ?? []} maxLength={50} autoComplete="off" required />
        <TextField label="Etiqueta" name="etiqueta" value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)}
          errors={errores.etiqueta ?? []} maxLength={150} autoComplete="off" required />
        <SelectField label="Tipo" name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoAtributo)}
          errors={errores.tipo ?? []}>
          {TIPOS.map((t) => <option key={t.valor} value={t.valor}>{t.etiqueta}</option>)}
        </SelectField>
        <div className="field">
          <label>
            <input type="checkbox" name="obligatorio" checked={obligatorio}
              onChange={(e) => setObligatorio(e.target.checked)} />{' '}
            Obligatorio en los productos
          </label>
        </div>
        {tipo === 'seleccion' && (
          <div className="field">
            <label htmlFor="atributo-opciones">Opciones (una por línea: código: etiqueta)</label>
            <textarea id="atributo-opciones" name="opciones" rows={4} value={opcionesTexto}
              onChange={(e) => setOpcionesTexto(e.target.value)}
              aria-invalid={(errores.opciones ?? []).length > 0} />
            {(errores.opciones ?? []).map((m) => <p key={m} role="alert">{m}</p>)}
          </div>
        )}
        {errorGeneral && <ErrorMessage>{errorGeneral}</ErrorMessage>}
        {(errores.non_field_errors ?? []).map((m) => <ErrorMessage key={m}>{m}</ErrorMessage>)}
        <div className="inline-note-actions">
          <Button type="submit" variant="primary" size="sm" pending={pending} pendingLabel="Guardando…">{inicial ? 'Guardar atributo' : 'Crear atributo'}</Button>
          <Button type="button" variant="secondary" size="sm" onClick={onCancelar} disabled={pending}>Cancelar</Button>
        </div>
      </fieldset>
    </form>
  )
}
