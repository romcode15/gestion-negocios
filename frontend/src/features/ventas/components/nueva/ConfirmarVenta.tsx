import { useEffect, useRef, useState } from 'react'
import { ApiException, isAbortError } from '../../../../api/errors'
import { useSesion } from '../../../../app/providers/SessionContext'
import { ApiFeedback } from '../../../../components/feedback/ApiFeedback'
import { Button } from '../../../../components/ui/Button'
import { subtotalVenta, totalVenta } from '../../../../lib/decimales'
import { obtenerProductoVenta, registrarVenta } from '../../api'
import { crearOperacionVenta, solicitudDesdeDraft } from '../../draft'
import type { ProductoVentaDraft, VentaDraft } from '../../draft'
import type { VentaDetalle } from '../../types'
import type { ConfirmarVentaProps } from '../shared/contracts'
import { erroresLineaVenta } from '../shared/erroresLinea'
import { ResultadoVenta } from './ResultadoVenta'

function aApiException(error: unknown): ApiException {
  if (error instanceof ApiException) return error
  return new ApiException('unexpected_error', 'Ocurrió un error inesperado. Inténtalo de nuevo.', {}, 0)
}
function esConflicto(error: ApiException): boolean {
  return error.status === 409 || error.code === 'conflict'
}
function esIncierto(error: ApiException): boolean {
  return error.code === 'network_error' || error.code === 'csrf_failed' || error.status === 0 || error.status >= 500
}
function calcularTotal(lineas: VentaDraft['lineas']): string | null {
  try {
    return totalVenta(lineas.map((linea) => subtotalVenta(linea.cantidad, linea.precio_unitario_esperado, linea.presentacion ? undefined : linea.producto.unidad)))
  } catch (error) {
    if (error instanceof ApiException) return null
    throw error
  }
}

export function ConfirmarVenta({ draft, busy, onCambiarObservaciones, onIniciarEnvio, onTerminarEnvio, onRevisarProducto }: ConfirmarVentaProps) {
  const { negocioId } = useSesion()
  const [operacion] = useState(crearOperacionVenta)
  const [error, setError] = useState<ApiException | null>(null)
  const [enviado, setEnviado] = useState<VentaDraft | null>(null)
  const [venta, setVenta] = useState<VentaDetalle | null>(null)
  const [conflicto, setConflicto] = useState(false)
  const [revisado, setRevisado] = useState(false)
  const [cambios, setCambios] = useState<ProductoVentaDraft[]>([])
  const [revisando, setRevisando] = useState(false)
  const controlador = useRef<AbortController | null>(null)
  useEffect(() => () => controlador.current?.abort(), [])

  function terminar(exito: boolean) {
    try { onTerminarEnvio(exito) } catch (cause) { if (!isAbortError(cause)) throw cause }
  }

  async function enviar() {
    if (negocioId === null) return
    let snapshot: VentaDraft
    try { snapshot = onIniciarEnvio() } catch (cause) { if (!isAbortError(cause)) setError(aApiException(cause)); return }
    const control = new AbortController()
    controlador.current = control
    setError(null)
    setEnviado(snapshot)
    try {
      const payload = operacion.preparar(solicitudDesdeDraft(snapshot))
      setConflicto(false)
      setRevisado(false)
      setCambios([])
      const porProducto = new Map(snapshot.lineas.map((linea) => [linea.producto.id + ':' + (linea.presentacion?.id ?? 'base'), linea]))
      setEnviado({ ...snapshot, lineas: payload.detalles.map((linea) => {
        const key = linea.producto_id + ':' + (linea.presentacion_id ?? 'base')
        const original = porProducto.get(key) ?? snapshot.lineas.find((l) => l.producto.id === linea.producto_id)!
        return { ...original, cantidad: linea.cantidad, precio_unitario_esperado: linea.precio_unitario_esperado }
      }) })
      const respuesta = await registrarVenta(negocioId, payload, { signal: control.signal })
      if (control.signal.aborted) return
      setVenta(respuesta)
      setConflicto(false)
      terminar(true)
    } catch (cause) {
      if (isAbortError(cause) || control.signal.aborted) return
      const fallo = aApiException(cause)
      if (esConflicto(fallo)) {
        operacion.nueva()
        setConflicto(true); setRevisado(false); setCambios([])
      }
      setError(fallo)
      terminar(false)
    }
  }

  async function revisarPrecios() {
    if (negocioId === null || busy || revisando) return
    const control = new AbortController()
    controlador.current = control
    setRevisando(true)
    try {
      const ids = [...new Set(draft.lineas.map((linea) => linea.producto.id))]
      const actuales = await Promise.all(ids.map((id) => obtenerProductoVenta(negocioId, id, { signal: control.signal })))
      if (control.signal.aborted) return
      const cambiados = actuales.filter((actual) => draft.lineas.some((linea) => {
        if (linea.producto.id !== actual.id) return false
        const pres = linea.presentacion ? (actual.presentaciones ?? []).find((p) => p.id === linea.presentacion?.id) : null
        const precio = pres ? pres.precio_venta : actual.precio_venta
        return precio !== linea.precio_unitario_esperado || (!!linea.presentacion && !pres) || actual.unidad !== linea.producto.unidad || (!!pres && pres.factor !== linea.presentacion?.factor) || (draft.configuracion_version_esperada !== null && actual.configuracion_version !== draft.configuracion_version_esperada)
      }))
      setCambios(cambiados)
      setRevisado(true)
      setError(null)
    } catch (cause) {
      if (isAbortError(cause) || control.signal.aborted) return
      setError(aApiException(cause))
    } finally {
      if (!control.signal.aborted) setRevisando(false)
    }
  }

  function aceptarPrecio(producto: ProductoVentaDraft) {
    try {
      onRevisarProducto(producto)
      setCambios((actuales) => actuales.filter((item) => item.id !== producto.id))
    } catch (cause) {
      if (!isAbortError(cause)) setError(aApiException(cause))
    }
  }

  function observaciones(texto: string) {
    try { onCambiarObservaciones(texto) } catch (cause) { if (!isAbortError(cause)) setError(aApiException(cause)) }
  }

  function nuevaVenta() {
    operacion.nueva()
    setVenta(null); setError(null); setEnviado(null); setConflicto(false); setRevisado(false); setCambios([])
  }

  if (negocioId === null) return null
  if (venta) return <ResultadoVenta venta={venta} onNuevaVenta={nuevaVenta} />

  const cambiosVigentes = cambios.filter((actual) => draft.lineas.some((linea) => {
    if (linea.producto.id !== actual.id) return false
    const pres = linea.presentacion ? (actual.presentaciones ?? []).find((p) => p.id === linea.presentacion?.id) : null
    const precio = pres ? pres.precio_venta : actual.precio_venta
    return precio !== linea.precio_unitario_esperado || (!!linea.presentacion && !pres) || actual.unidad !== linea.producto.unidad || (!!pres && pres.factor !== linea.presentacion?.factor) || (draft.configuracion_version_esperada !== null && actual.configuracion_version !== draft.configuracion_version_esperada)
  }))
  const bloqueado = conflicto && !(revisado && cambiosVigentes.length === 0)
  const total = calcularTotal(draft.lineas)
  const erroresFila = error && enviado
    ? enviado.lineas.map((linea) => ({ linea, errores: erroresLineaVenta(error.errors, enviado, linea.producto.id) }))
        .filter((item) => Object.keys(item.errores).length > 0)
    : []

  return (
    <section aria-label="Confirmación de venta">
      <h2>Confirmación de venta</h2>
      <p>{draft.lineas.length} producto(s). Total estimado: <strong>{total ?? '—'}</strong>. El total final lo calcula el servidor.</p>
      <p>
        <label>Observaciones (opcional){' '}
          <textarea value={draft.observaciones} maxLength={500} rows={2} disabled={busy}
            onChange={(event) => observaciones(event.target.value)} />
        </label>
      </p>
      {error && <ApiFeedback error={error} />}
      {erroresFila.length > 0 && (
        <ul aria-label="Errores por producto">
          {erroresFila.map(({ linea, errores }) => (
            <li key={linea.producto.id + ':' + (linea.presentacion?.id ?? 'base')}>{linea.producto.nombre}{linea.presentacion ? ` (${linea.presentacion.nombre})` : ''}: {Object.values(errores).flat().join(' ')}</li>
          ))}
        </ul>
      )}
      {error && !conflicto && esIncierto(error) && (
        <p role="note">Si no sabes si la venta se registró, reintenta: se usa la misma clave y no se duplica.</p>
      )}
      {conflicto && (
        <div role="group" aria-label="Precio cambiado">
          <p>El precio, presentación, disponibilidad o configuración cambió. Revisa antes de volver a enviar.</p>
          {!revisado && <Button type="button" disabled={busy} pending={revisando} pendingLabel="Revisando…" onClick={() => { void revisarPrecios() }}>Revisar precios</Button>}
          {revisado && cambiosVigentes.length === 0 && <p role="status">Precios revisados. Ya puedes enviar de nuevo.</p>}
          {cambiosVigentes.length > 0 && (
            <ul>
              {cambiosVigentes.map((actual) => {
                const linea = draft.lineas.find((linea) => linea.producto.id === actual.id)
                const precioActual = actual.presentaciones?.find((p) => p.id === linea?.presentacion?.id)?.precio_venta ?? actual.precio_venta
                return (
                <li key={actual.id}>
                  {actual.nombre}: {linea?.precio_unitario_esperado} → {precioActual}. Revisar precio/configuración actual{' '}
                  <span>Unidad {actual.unidad}; versión de configuración {actual.configuracion_version}. Precio base {actual.precio_venta}. </span>
                  {actual.presentaciones?.map((p) => <span key={p.id}>{p.nombre}: precio {p.precio_venta}, factor {p.factor}. </span>)}
                  <Button type="button" disabled={busy} onClick={() => aceptarPrecio(actual)}>Aceptar estado actual</Button>
                </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
      <p>
        <Button type="button" disabled={draft.lineas.length === 0 || bloqueado} pending={busy} pendingLabel="Enviando…"
          onClick={() => { void enviar() }}>
          {error && !conflicto ? 'Reintentar envío' : 'Confirmar venta'}
        </Button>
      </p>
    </section>
  )
}
