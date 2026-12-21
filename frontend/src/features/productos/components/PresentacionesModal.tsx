import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { leerTodasLasPaginas } from '../../../api/pagination'
import { useSesion } from '../../../app/providers/SessionContext'
import { ApiException, isAbortError } from '../../../api/errors'
import { ErrorMessage } from '../../../components/feedback/Feedback'
import { Button } from '../../../components/ui/Button'
import { Modal } from '../../../components/ui/Modal'
import { TextField } from '../../../components/ui/TextField'
import { useConfiguracionProductos } from '../../configuracion/useConfiguracionProductos'
import { actualizarPresentacion, crearPresentacion, listarPresentaciones } from '../api'
import type { ActualizarPresentacionSolicitud, CrearPresentacionSolicitud, Presentacion } from '../presentaciones'
import { cambiosPresentacion, solicitudPresentacion, textoEquivalencia, validarPresentacion } from '../presentacionesValidacion'
import type { FormPresentacion } from '../presentacionesValidacion'
import type { Producto } from '../types'

interface Props {
  producto: Pick<Producto, 'id' | 'nombre' | 'unidad'>
  onClose: () => void
}

const VACIO: FormPresentacion = { nombre: '', factor: '', precio_venta: '', codigo_barras: '' }

export function PresentacionesModal({ producto, onClose }: Props) {
  const { negocioId } = useSesion()
  const configuracion = useConfiguracionProductos()
  const capacidadActiva = configuracion.data?.presentaciones === true
  const [items, setItems] = useState<Presentacion[]>([])
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [refresco, setRefresco] = useState(0)
  const [edicion, setEdicion] = useState<{ presentacion: Presentacion | null } | null>(null)
  const [form, setForm] = useState<FormPresentacion>(VACIO)
  const [activa, setActiva] = useState(true)
  const [errores, setErrores] = useState<Record<string, string[]>>({})
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const enviando = useRef(false)

  useEffect(() => {
    if (negocioId === null || !capacidadActiva) return
    const controller = new AbortController()
    leerTodasLasPaginas((page) => listarPresentaciones(negocioId, producto.id, { page, signal: controller.signal }), controller.signal)
      .then((items) => { setItems(items); setCargando(false); setErrorCarga(null) })
      .catch((e) => {
        if (isAbortError(e)) return
        setErrorCarga(e instanceof ApiException ? e.detail : 'No se pudieron cargar las presentaciones.')
        setCargando(false)
      })
    return () => controller.abort()
  }, [negocioId, producto.id, capacidadActiva, refresco])

  if (negocioId === null) {
    return <Modal open title="Presentaciones" onClose={onClose}><p>Selecciona un negocio para ver sus presentaciones.</p></Modal>
  }
  if (configuracion.pending) {
    return <Modal open title="Presentaciones" onClose={onClose}><p>Cargando configuración…</p></Modal>
  }
  if (!capacidadActiva) {
    return (
      <Modal open title="Presentaciones" onClose={onClose}>
        <p>Las presentaciones no están disponibles: la capacidad está apagada o no tienes permiso para leer la configuración.</p>
        <Button type="button" onClick={onClose}>Cerrar</Button>
      </Modal>
    )
  }

  function abrirCrear() {
    setEdicion({ presentacion: null })
    setForm(VACIO)
    setActiva(true)
    setErrores({})
    setErrorGeneral(null)
    setMensaje(null)
  }

  function abrirEditar(p: Presentacion) {
    setEdicion({ presentacion: p })
    setForm({ nombre: p.nombre, factor: p.factor, precio_venta: p.precio_venta, codigo_barras: p.codigo_barras ?? '' })
    setActiva(p.activo)
    setErrores({})
    setErrorGeneral(null)
    setMensaje(null)
  }

  function cerrarForm() {
    setEdicion(null)
    setErrores({})
    setErrorGeneral(null)
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (enviando.current || edicion === null || negocioId === null) return
    const locales = validarPresentacion(form)
    if (Object.keys(locales).length > 0) {
      setErrores(locales)
      setErrorGeneral(null)
      return
    }
    const datos: CrearPresentacionSolicitud = solicitudPresentacion(form)
    const original = edicion.presentacion
    const cambios: ActualizarPresentacionSolicitud = original ? cambiosPresentacion(original, datos) : {}
    if (original && activa !== original.activo) cambios.activo = activa
    if (original && Object.keys(cambios).length === 0) {
      setEdicion(null)
      setMensaje('No hay cambios que guardar.')
      return
    }
    enviando.current = true
    setGuardando(true)
    setErrores({})
    setErrorGeneral(null)
    try {
      if (original) {
        await actualizarPresentacion(negocioId, producto.id, original.id, cambios)
        setMensaje(`Presentación «${datos.nombre}» actualizada.`)
      } else {
        await crearPresentacion(negocioId, producto.id, datos)
        setMensaje(`Presentación «${datos.nombre}» creada.`)
      }
      setEdicion(null)
      setRefresco((n) => n + 1)
    } catch (error) {
      if (error instanceof ApiException) {
        setErrores(error.errors ?? {})
        setErrorGeneral(error.detail)
      } else {
        setErrorGeneral('No se pudo guardar la presentación.')
      }
    } finally {
      enviando.current = false
      setGuardando(false)
    }
  }

  const campo = (clave: keyof FormPresentacion) => (evento: { target: { value: string } }) =>
    setForm((actual) => ({ ...actual, [clave]: evento.target.value }))

  return (
    <Modal open title={`Presentaciones de ${producto.nombre}`} busy={guardando} onClose={() => { if (!enviando.current) onClose() }}>
      {mensaje && <p role="status">{mensaje}</p>}
      {cargando ? <p>Cargando presentaciones…</p> : errorCarga ? <ErrorMessage>{errorCarga}</ErrorMessage> : (
        <ul aria-label="Presentaciones">
          {items.length === 0 && <li>Este producto no tiene presentaciones.</li>}
          {items.map((p) => (
            <li key={p.id}>
              <strong>{p.nombre}</strong>: {textoEquivalencia(p.nombre, p.factor, producto.unidad)} · precio {p.precio_venta}
              {p.codigo_barras ? ` · código ${p.codigo_barras}` : ''}
              {p.activo ? '' : ' · inactiva'}{' '}
              <Button type="button" variant="secondary" size="sm" onClick={() => abrirEditar(p)} aria-label={`Editar presentación ${p.nombre}`}>Editar</Button>
            </li>
          ))}
        </ul>
      )}
      {edicion === null && <div className="inline-note-actions"><Button type="button" variant="primary" size="sm" onClick={abrirCrear}>Nueva presentación</Button></div>}
      {edicion !== null && (
        <form onSubmit={guardar} noValidate><fieldset disabled={guardando}>
          <TextField label="Nombre" name="nombre" value={form.nombre} errors={errores.nombre ?? []} autoComplete="off" onChange={campo('nombre')} />
          <TextField label="Factor" name="factor" value={form.factor} errors={errores.factor ?? []} inputMode="decimal" autoComplete="off"
            hint={textoEquivalencia(form.nombre, form.factor, producto.unidad) || 'Cuántas unidades base equivale una unidad de esta presentación.'}
            onChange={campo('factor')} />
          <TextField label="Precio de venta" name="precio_venta" value={form.precio_venta} errors={errores.precio_venta ?? []} inputMode="decimal" autoComplete="off"
            onChange={campo('precio_venta')} />
          <TextField label="Código de barras" name="codigo_barras" value={form.codigo_barras} errors={errores.codigo_barras ?? []} autoComplete="off"
            hint="Conserva los ceros iniciales. Vacío = sin código." onChange={campo('codigo_barras')} />
          {edicion.presentacion && (
            <label>
              <input type="checkbox" name="activa" checked={activa} onChange={(e) => setActiva(e.target.checked)} /> Activa
            </label>
          )}
          {errorGeneral && <ErrorMessage>{errorGeneral}</ErrorMessage>}
          <div className="inline-note-actions">
            <Button type="submit" variant="primary" size="sm" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar presentación'}</Button>
            <Button type="button" variant="secondary" size="sm" onClick={cerrarForm} disabled={guardando}>Cancelar</Button>
          </div>
        </fieldset></form>
      )}
      <div className="inline-note-actions"><Button type="button" variant="secondary" size="sm" disabled={guardando} onClick={onClose}>Cerrar</Button></div>
    </Modal>
  )
}
