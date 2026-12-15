import { useEffect, useRef, useState } from 'react'
import type { ArchivoProducto as Archivo, TipoArchivoProducto } from '../../features/productos/archivos'
import type { ContextoFormulario } from './FormularioConfigurable'
import { useSesion } from '../../app/providers/SessionContext'
import { ApiException, isAbortError } from '../../api/errors'
import { crearArchivoTemporal } from '../../api/archivos'
import type { ArchivoTemporal } from '../../api/archivos'
import { TextField } from '../ui/TextField'
import { SelectField } from '../ui/SelectField'
import { Button } from '../ui/Button'
import { ApiFeedback } from '../feedback/ApiFeedback'
import { EmptyState } from '../feedback/Feedback'

export interface ArchivosProductoProps {
  productoId: number
  archivos: Archivo[]
  archivo: File | null; onArchivo: (archivo: File | null) => void
  tipo: TipoArchivoProducto; onTipo: (tipo: TipoArchivoProducto) => void
  tiposHabilitados: TipoArchivoProducto[]; puedeSubir: boolean
  descargar?: (archivo: Archivo, contexto: ContextoFormulario) => Promise<Blob>
  errors?: Record<string, string[]>; disabled?: boolean
}
function Contenido({ productoId, archivos, archivo, onArchivo, tipo, onTipo, tiposHabilitados, puedeSubir, descargar, errors = {}, disabled }: ArchivosProductoProps) {
  const { negocioId, store } = useSesion()
  const input = useRef<HTMLInputElement>(null)
  const recursos = useRef(new Map<number, ArchivoTemporal>())
  const local = useRef<AbortController | null>(null)
  const bloqueo = useRef(false)
  const tipoAnterior = useRef(tipo)
  const [urls, setUrls] = useState<Record<number, string>>({})
  const [pending, setPending] = useState<number | null>(null)
  const [error, setError] = useState<ApiException | null>(null)
  useEffect(() => { if (!archivo && input.current) input.current.value = '' }, [archivo])
  useEffect(() => {
    const cambio = tipoAnterior.current !== tipo
    tipoAnterior.current = tipo
    if (archivo && (cambio || !puedeSubir || !tiposHabilitados.includes(tipo))) onArchivo(null)
  }, [tipo, puedeSubir, tiposHabilitados, archivo, onArchivo])
  useEffect(() => {
    const guardados = recursos.current
    return () => { local.current?.abort(); for (const temporal of guardados.values()) temporal.liberar(); guardados.clear() }
  }, [])
  async function preparar(item: Archivo) {
    if (!descargar || bloqueo.current || negocioId === null) return
    bloqueo.current = true
    const controller = new AbortController(); local.current = controller
    setPending(item.id); setError(null)
    try {
      const blob = await store.enContexto(({ signal }) => descargar(item, { negocioId, signal: AbortSignal.any([signal, controller.signal]) }))
      controller.signal.throwIfAborted()
      const temporal = crearArchivoTemporal(blob, { signal: controller.signal })
      recursos.current.get(item.id)?.liberar(); recursos.current.set(item.id, temporal)
      setUrls((prev) => ({ ...prev, [item.id]: temporal.url }))
    } catch (e) {
      if (!controller.signal.aborted && !isAbortError(e)) setError(e instanceof ApiException ? e : new ApiException('network_error', 'No se pudo descargar.'))
    } finally { bloqueo.current = false; if (!controller.signal.aborted) setPending(null) }
  }
  const visibles = archivos.filter((item) => item.negocio_id === negocioId && item.producto_id === productoId)
  return <section className="configurable-section" aria-label="Archivos del producto">
    <h3>Archivos del producto</h3>
    {puedeSubir && tiposHabilitados.length > 0 && <fieldset disabled={disabled}><legend>Nuevo archivo</legend>
      <SelectField label="Tipo de archivo" value={tiposHabilitados.includes(tipo) ? tipo : ''} errors={errors.tipo} onChange={(e) => onTipo(e.target.value as TipoArchivoProducto)}>
        {!tiposHabilitados.includes(tipo) && <option value="" disabled>Selecciona un tipo habilitado</option>}
        {tiposHabilitados.map((t) => <option key={t} value={t}>{t === 'imagen' ? 'Imagen (máximo 5 MiB)' : 'Documento PDF (máximo 10 MiB)'}</option>)}
      </SelectField>
      {tiposHabilitados.includes(tipo) && <TextField ref={input} label="Archivo privado" name="archivo" type="file" errors={errors.archivo}
        accept={tipo === 'imagen' ? 'image/jpeg,image/png,image/webp' : 'application/pdf'}
        onChange={(e) => onArchivo(e.target.files?.[0] ?? null)} />}
      {archivo && tiposHabilitados.includes(tipo) && <p>{archivo.name}</p>}
      <p>La validación definitiva del contenido y los límites la realiza Django.</p>
    </fieldset>}
    {error && <ApiFeedback error={error} />}
    {!visibles.length && <EmptyState title="Sin archivos disponibles" />}
    <ul>{visibles.map((item) => <li key={item.id}>
      <span>{item.nombre_original}{item.activo ? '' : ' (archivado)'}</span>
      {descargar && <Button disabled={disabled || pending !== null} pending={pending === item.id} pendingLabel="Preparando…" onClick={() => { void preparar(item) }}>Preparar {item.nombre_original}</Button>}
      {urls[item.id] && <><a href={urls[item.id]} download={item.nombre_original}>Descargar {item.nombre_original}</a>
        {item.tipo === 'imagen' && <img className="configurable-preview" src={urls[item.id]} alt={item.nombre_original} />}</>}
    </li>)}</ul>
  </section>
}
export function ArchivosProducto(props: ArchivosProductoProps) {
  const { revision, negocioId } = useSesion()
  return negocioId === null ? null : <Contenido key={revision + ':' + props.productoId} {...props} />
}
