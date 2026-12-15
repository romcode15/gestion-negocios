import { useCallback, useState } from 'react'
import type { Pagina } from '../../api/types'
import { ApiException } from '../../api/errors'
import { useConsultaContexto } from '../../app/providers/useConsultaContexto'
import { useSesion } from '../../app/providers/SessionContext'
import { SelectField } from '../ui/SelectField'
import { TextField } from '../ui/TextField'
import { ApiFeedback } from '../feedback/ApiFeedback'
import { EmptyState, Loading } from '../feedback/Feedback'

export interface ConsultaOpciones { negocioId: number; page: number; search: string; signal: AbortSignal }
export interface SelectorOpcionesProps<T extends { id: number }> {
  label: string; name: string; value: number | null; onChange: (value: number | null, opcion?: T) => void
  cargar: (opciones: ConsultaOpciones) => Promise<Pagina<T>>
  texto: (opcion: T) => string; errors?: string[]; disabled?: boolean; permitido: boolean
  seleccionActual?: T; dependencia?: string | number; required?: boolean
}
function Contenido<T extends { id: number }>({ label, name, value, onChange, cargar, texto, errors, disabled, permitido, seleccionActual, required }: SelectorOpcionesProps<T>) {
  const [search, setSearch] = useState('')
  const consulta = useCallback(async ({ negocioId, signal }: { negocioId: number | null; signal: AbortSignal }) => {
    if (!permitido || negocioId === null) return [] as T[]
    const opciones = new Map<number, T>(), paginas = new Set<string>()
    for (let page = 1; ; page++) {
      signal.throwIfAborted()
      const result = await cargar({ negocioId, page, search, signal })
      signal.throwIfAborted()
      const anteriores = opciones.size
      for (const item of result.results) opciones.set(item.id, item)
      if (!result.next) return [...opciones.values()]
      if (opciones.size === anteriores || opciones.size >= result.count || paginas.has(result.next)) throw new ApiException('invalid_response', 'La paginación de opciones no avanza.')
      paginas.add(result.next)
    }
  }, [cargar, search, permitido])
  const { data, error, pending, reintentar } = useConsultaContexto(consulta)
  if (!permitido) return null
  const opciones = data ?? []
  // La selección actual puede ser archivada; no se inventa una opción/ID.
  const visibles = seleccionActual?.id === value && !opciones.some((o) => o.id === value) ? [seleccionActual, ...opciones] : opciones
  return <div className="configurable-selector">
    <TextField label={'Buscar ' + label.toLowerCase()} maxLength={150} value={search} disabled={disabled} onChange={(e) => setSearch(e.target.value)} />
    <SelectField label={label} name={name} value={value ?? ''} disabled={disabled || pending || !!error} required={required} errors={errors}
      onChange={(e) => { const id = e.target.value ? Number(e.target.value) : null; onChange(id, visibles.find((o) => o.id === id)) }}>
      <option value="">Selecciona una opción</option>
      {visibles.map((item) => <option key={item.id} value={item.id}>{texto(item)}</option>)}
    </SelectField>
    {pending && <Loading>Cargando opciones…</Loading>}
    {error && <ApiFeedback error={error} onRetry={reintentar} />}
    {!pending && !error && !opciones.length && <EmptyState title="Sin opciones disponibles" />}
  </div>
}
export function SelectorOpciones<T extends { id: number }>(props: SelectorOpcionesProps<T>) {
  const { revision, negocioId } = useSesion()
  return negocioId === null ? null : <Contenido key={revision + ':' + (props.dependencia ?? '')} {...props} />
}
