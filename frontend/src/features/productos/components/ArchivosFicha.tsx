import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { useSesion } from '../../../app/providers/SessionContext'
import { ApiException, isAbortError } from '../../../api/errors'
import { crearArchivoTemporal } from '../../../api/archivos'
import type { ArchivoTemporal } from '../../../api/archivos'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { EmptyState } from '../../../components/feedback/Feedback'
import { Button } from '../../../components/ui/Button'
import { SelectField } from '../../../components/ui/SelectField'
import { actualizarArchivoProducto, descargarArchivoProducto, listarArchivosProducto, subirArchivoProducto } from '../api'
import type { ArchivoProducto, TipoArchivoProducto } from '../archivos'
import { LIMITES_ARCHIVO, nuevaClaveOperacion, tamanoLegible, validarArchivoLocal } from '../archivosValidacion'
import { leerTodasLasPaginas } from '../../../api/pagination'

export interface ArchivosFichaProps {
  productoId: number
  puedeEditar: boolean
  capacidades: { imagenes: boolean; documentos: boolean }
  onBusyChange?: (busy: boolean) => void
}

export function ArchivosFicha(props: ArchivosFichaProps) {
  const { negocioId } = useSesion()
  // Al cambiar de negocio o de producto el panel se desmonta: sus URLs temporales se liberan.
  return negocioId === null ? null : <Contenido key={`${negocioId}:${props.productoId}`} {...props} />
}

function Contenido({ productoId, puedeEditar, capacidades, onBusyChange }: ArchivosFichaProps) {
  const { negocioId, store } = useSesion()
  const tipos = (['imagen', 'documento'] as TipoArchivoProducto[]).filter((t) => (t === 'imagen' ? capacidades.imagenes : capacidades.documentos))
  const [items, setItems] = useState<ArchivoProducto[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<ApiException | null>(null)
  const [errorLocal, setErrorLocal] = useState<string | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [refresco, setRefresco] = useState(0)
  const [pendiente, setPendiente] = useState<number | 'subir' | null>(null)
  const [tipo, setTipo] = useState<TipoArchivoProducto>(tipos[0] ?? 'imagen')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [clave, setClave] = useState<string | null>(null)
  const [urls, setUrls] = useState<Record<number, string>>({})
  const recursos = useRef(new Map<number, ArchivoTemporal>())
  const enviando = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { onBusyChange?.(pendiente !== null) }, [pendiente, onBusyChange])

  useEffect(() => {
    if (negocioId === null) return
    const controller = new AbortController()
    leerTodasLasPaginas((page) => listarArchivosProducto(negocioId, productoId, { page, signal: controller.signal }), controller.signal)
      .then((items) => { setItems(items) })
      .catch((e) => {
        if (isAbortError(e)) return
        setError(e instanceof ApiException ? e : new ApiException('network_error', 'No se pudieron cargar los archivos.'))
      })
      .finally(() => { if (!controller.signal.aborted) setCargando(false) })
    return () => controller.abort()
  }, [negocioId, productoId, refresco])

  useEffect(() => {
    const guardados = recursos.current
    return () => { for (const temporal of guardados.values()) temporal.liberar(); guardados.clear() }
  }, [])

  function alElegirTipo(nuevo: TipoArchivoProducto) {
    setTipo(nuevo)
    setArchivo(null)
    setClave(null)
    setErrorLocal(null)
    if (inputRef.current) inputRef.current.value = ''
  }

  function alElegirArchivo(evento: ChangeEvent<HTMLInputElement>) {
    setArchivo(evento.target.files?.[0] ?? null)
    setClave(null)
    setErrorLocal(null)
    setMensaje(null)
  }

  async function subir(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (negocioId === null || enviando.current) return
    if (!archivo) { setErrorLocal('Selecciona un archivo.'); return }
    const problema = validarArchivoLocal(archivo, tipo)
    if (problema) { setErrorLocal(problema); return }
    // La misma clave se reutiliza al reintentar la misma carga; cambiar el archivo genera una nueva.
    const claveUsada = clave ?? nuevaClaveOperacion()
    setClave(claveUsada)
    enviando.current = true
    setPendiente('subir'); setError(null); setErrorLocal(null); setMensaje(null)
    try {
      const creado = await store.enContexto(({ signal }) =>
        subirArchivoProducto(negocioId, productoId, { archivo, tipo, clave_operacion: claveUsada }, { signal }))
      setMensaje(`Archivo «${creado.nombre_original}» subido.`)
      setArchivo(null)
      setClave(null)
      if (inputRef.current) inputRef.current.value = ''
      setRefresco((n) => n + 1)
    } catch (e) {
      if (isAbortError(e)) return
      setError(e instanceof ApiException ? e : new ApiException('network_error', 'No se pudo subir el archivo. Puedes reintentar la misma carga.'))
    } finally {
      enviando.current = false
      setPendiente(null)
    }
  }

  async function previsualizar(item: ArchivoProducto) {
    if (negocioId === null) return
    setPendiente(item.id); setError(null)
    try {
      const blob = await store.enContexto(({ signal }) => descargarArchivoProducto(negocioId, productoId, item.id, { signal }))
      recursos.current.get(item.id)?.liberar()
      const temporal = crearArchivoTemporal(blob)
      recursos.current.set(item.id, temporal)
      setUrls((prev) => ({ ...prev, [item.id]: temporal.url }))
    } catch (e) {
      if (!isAbortError(e)) setError(e instanceof ApiException ? e : new ApiException('network_error', 'No se pudo abrir el archivo.'))
    } finally {
      setPendiente(null)
    }
  }

  async function cambiarActivo(item: ArchivoProducto) {
    if (negocioId === null) return
    setPendiente(item.id); setError(null); setMensaje(null)
    try {
      const actualizado = await store.enContexto(({ signal }) =>
        actualizarArchivoProducto(negocioId, productoId, item.id, { activo: !item.activo }, { signal }))
      setMensaje(actualizado.activo ? `Archivo «${actualizado.nombre_original}» reactivado.` : `Archivo «${actualizado.nombre_original}» dado de baja.`)
      setRefresco((n) => n + 1)
    } catch (e) {
      if (!isAbortError(e)) setError(e instanceof ApiException ? e : new ApiException('network_error', 'No se pudo cambiar el estado del archivo.'))
    } finally {
      setPendiente(null)
    }
  }

  return (
    <section aria-label="Archivos privados del producto">
      <h3>Archivos privados</h3>
      {error && <ApiFeedback error={error} />}
      {mensaje && <p role="status">{mensaje}</p>}
      {cargando ? <p>Cargando archivos…</p> : items.length === 0 ? (
        <EmptyState title="Sin archivos">Este producto no tiene archivos privados.</EmptyState>
      ) : (
        <ul aria-label="Lista de archivos">
          {items.map((item) => (
            <li key={item.id}>
              <strong>{item.nombre_original}</strong> · {item.tipo} · {tamanoLegible(item.tamano)} · {item.activo ? 'Activo' : 'Dado de baja'}{' '}
              <Button type="button" variant="secondary" size="sm" disabled={pendiente !== null} onClick={() => { void previsualizar(item) }} aria-label={`Ver ${item.nombre_original}`}>Ver</Button>{' '}
              {puedeEditar && (
                <Button type="button" variant={item.activo ? 'danger' : 'secondary'} size="sm" disabled={pendiente !== null} onClick={() => { void cambiarActivo(item) }}
                  aria-label={`${item.activo ? 'Dar de baja' : 'Reactivar'} ${item.nombre_original}`}>
                  {item.activo ? 'Dar de baja' : 'Reactivar'}
                </Button>
              )}
              {urls[item.id] && <>
                {' '}<a href={urls[item.id]} download={item.nombre_original}>Descargar {item.nombre_original}</a>
                {item.tipo === 'imagen' && <img src={urls[item.id]} alt={item.nombre_original} style={{ display: 'block', maxWidth: '240px' }} />}
              </>}
            </li>
          ))}
        </ul>
      )}
      {puedeEditar && (
        tipos.length === 0 ? (
          <p>Los archivos privados no están habilitados para este negocio.</p>
        ) : (
          <form onSubmit={subir} noValidate aria-label="Subir archivo privado">
            <SelectField label="Tipo de archivo" name="tipo" value={tipo} disabled={pendiente !== null} onChange={(e) => alElegirTipo(e.target.value as TipoArchivoProducto)}>
              {tipos.map((t) => <option key={t} value={t}>{t === 'imagen' ? 'Imagen' : 'Documento PDF'}</option>)}
            </SelectField>
            <p>{LIMITES_ARCHIVO[tipo].texto}</p>
            <label>
              Archivo privado{' '}
              <input ref={inputRef} type="file" name="archivo" disabled={pendiente !== null} accept={LIMITES_ARCHIVO[tipo].accept} onChange={alElegirArchivo} />
            </label>
            {errorLocal && <p role="alert">{errorLocal}</p>}
            <Button type="submit" variant="primary" size="sm" disabled={pendiente !== null}>{pendiente === 'subir' ? 'Subiendo…' : 'Subir archivo'}</Button>
          </form>
        )
      )}
    </section>
  )
}
