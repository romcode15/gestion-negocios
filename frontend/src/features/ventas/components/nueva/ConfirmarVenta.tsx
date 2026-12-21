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
    return totalVenta(
      lineas.map((l) => subtotalVenta(l.cantidad, l.precio_unitario_esperado, l.presentacion ? undefined : l.producto.unidad)),
    )
  } catch (e) {
    if (e instanceof ApiException) return null
    throw e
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
      setConflicto(false); setRevisado(false); setCambios([])
      const porProducto = new Map(snapshot.lineas.map((l) => [l.producto.id + ':' + (l.presentacion?.id ?? 'base'), l]))
      setEnviado({ ...snapshot, lineas: payload.detalles.map((l) => {
        const key = l.producto_id + ':' + (l.presentacion_id ?? 'base')
        const original = porProducto.get(key) ?? snapshot.lineas.find((x) => x.producto.id === l.producto_id)!
        return { ...original, cantidad: l.cantidad, precio_unitario_esperado: l.precio_unitario_esperado }
      }) })
      const respuesta = await registrarVenta(negocioId, payload, { signal: control.signal })
      if (control.signal.aborted) return
      setVenta(respuesta); setConflicto(false); terminar(true)
    } catch (cause) {
      if (isAbortError(cause) || control.signal.aborted) return
      const fallo = aApiException(cause)
      if (esConflicto(fallo)) { operacion.nueva(); setConflicto(true); setRevisado(false); setCambios([]) }
      setError(fallo); terminar(false)
    }
  }

  async function revisarPrecios() {
    if (negocioId === null || busy || revisando) return
    const control = new AbortController()
    controlador.current = control
    setRevisando(true)
    try {
      const ids = [...new Set(draft.lineas.map((l) => l.producto.id))]
      const actuales = await Promise.all(ids.map((id) => obtenerProductoVenta(negocioId, id, { signal: control.signal })))
      if (control.signal.aborted) return
      const cambiados = actuales.filter((actual) => draft.lineas.some((l) => {
        if (l.producto.id !== actual.id) return false
        const pres = l.presentacion ? (actual.presentaciones ?? []).find((p) => p.id === l.presentacion?.id) : null
        const precio = pres ? pres.precio_venta : actual.precio_venta
        return precio !== l.precio_unitario_esperado || (!!l.presentacion && !pres) || actual.unidad !== l.producto.unidad ||
          (!!pres && pres.factor !== l.presentacion?.factor) ||
          (draft.configuracion_version_esperada !== null && actual.configuracion_version !== draft.configuracion_version_esperada)
      }))
      setCambios(cambiados); setRevisado(true); setError(null)
    } catch (cause) {
      if (isAbortError(cause) || control.signal.aborted) return
      setError(aApiException(cause))
    } finally { if (!control.signal.aborted) setRevisando(false) }
  }

  function aceptarPrecio(producto: ProductoVentaDraft) {
    try {
      onRevisarProducto(producto)
      setCambios((cur) => cur.filter((item) => item.id !== producto.id))
    } catch (cause) { if (!isAbortError(cause)) setError(aApiException(cause)) }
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

  const cambiosVigentes = cambios.filter((actual) => draft.lineas.some((l) => {
    if (l.producto.id !== actual.id) return false
    const pres = l.presentacion ? (actual.presentaciones ?? []).find((p) => p.id === l.presentacion?.id) : null
    const precio = pres ? pres.precio_venta : actual.precio_venta
    return precio !== l.precio_unitario_esperado || (!!l.presentacion && !pres) || actual.unidad !== l.producto.unidad ||
      (!!pres && pres.factor !== l.presentacion?.factor) ||
      (draft.configuracion_version_esperada !== null && actual.configuracion_version !== draft.configuracion_version_esperada)
  }))
  const bloqueado = conflicto && !(revisado && cambiosVigentes.length === 0)
  const total = calcularTotal(draft.lineas)
  const erroresFila = error && enviado
    ? enviado.lineas
        .map((l) => ({ linea: l, errores: erroresLineaVenta(error.errors, enviado, l.producto.id) }))
        .filter((item) => Object.keys(item.errores).length > 0)
    : []

  return (
    <section className="nv-confirm-card" aria-label="Confirmación de venta">
      <div className="nv-confirm-header">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><path d="m9 11 3 3L22 4" />
        </svg>
        <h2>Confirmar venta</h2>
      </div>

      <div className="nv-confirm-body">
        {/* Resumen */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: 'var(--surface-raised)', borderRadius: '8px', border: '1.5px solid var(--border)' }}>
          <div>
            <div style={{ fontSize: '.68rem', color: 'var(--muted)', fontWeight: 600 }}>PRODUCTOS</div>
            <div aria-label="Número de productos" style={{ fontSize: '.95rem', fontWeight: 800, color: 'var(--text)' }}>{draft.lineas.length}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '.68rem', color: 'var(--muted)', fontWeight: 600 }}>TOTAL ESTIMADO</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--primary)' }}>
              {total ? `$${total}` : '—'}
            </div>
          </div>
        </div>

        {/* Observaciones */}
        <div>
          <label className="nv-obs-label" htmlFor="nv-observaciones">
            Observaciones <span style={{ fontWeight: 400, opacity: .7 }}>(opcional)</span>
          </label>
          <textarea
            id="nv-observaciones"
            name="observaciones"
            className="nv-obs-textarea"
            value={draft.observaciones}
            maxLength={500}
            rows={2}
            disabled={busy}
            placeholder="Notas internas, referencia del cliente…"
            onChange={(e) => observaciones(e.target.value)}
          />
        </div>

        {/* Errores */}
        {error && <ApiFeedback error={error} />}

        {erroresFila.length > 0 && (
          <div role="alert" aria-label="Errores por producto" style={{ padding: '10px 12px', background: 'var(--danger-bg)', border: '1.5px solid color-mix(in srgb, var(--danger) 30%, transparent)', borderRadius: '8px', fontSize: '.74rem', color: 'var(--danger)' }}>
            <div style={{ fontWeight: 700, marginBottom: '5px' }}>Errores por producto:</div>
            <ul style={{ margin: 0, paddingLeft: '1.1rem', display: 'flex', flexDirection: 'column', gap: '3px' }}>
              {erroresFila.map(({ linea, errores }) => (
                <li key={linea.producto.id + ':' + (linea.presentacion?.id ?? 'base')}>
                  <strong>{linea.producto.nombre}</strong>
                  {linea.presentacion ? ` (${linea.presentacion.nombre})` : ''}: {Object.values(errores).flat().join(' ')}
                </li>
              ))}
            </ul>
          </div>
        )}

        {error && !conflicto && esIncierto(error) && (
          <div style={{ fontSize: '.72rem', color: 'var(--muted)', padding: '8px 10px', background: 'var(--surface-raised)', borderRadius: '7px', border: '1.5px solid var(--border)', display: 'flex', alignItems: 'flex-start', gap: '7px' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, marginTop: '1px' }}><circle cx="12" cy="12" r="10"/><path d="M12 7v1m0 3v6"/></svg>
            Si no sabes si la venta se registró, reintenta: se usa la misma clave y no se duplica.
          </div>
        )}

        {/* Conflicto de precio */}
        {conflicto && (
          <div className="nv-conflict-box" role="alert" aria-label="Precio cambiado">
            <div className="nv-conflict-title">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
                <path d="M12 9v4m0 4h.01" />
              </svg>
              Precio o disponibilidad cambió
            </div>
            <p>Revisa los precios antes de volver a enviar.</p>
            {!revisado && (
              <Button type="button" variant="secondary" size="sm" disabled={busy} pending={revisando} pendingLabel="Revisando…" onClick={() => void revisarPrecios()}>
                Revisar precios
              </Button>
            )}
            {revisado && cambiosVigentes.length === 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--success, #15803d)', fontWeight: 600 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="m7 12 3 3 7-7" /></svg>
                Precios revisados. Puedes enviar.
              </div>
            )}
            {cambiosVigentes.length > 0 && (
              <ul className="nv-changes-list">
                {cambiosVigentes.map((actual) => {
                  const linea = draft.lineas.find((l) => l.producto.id === actual.id)
                  const precioActual = actual.presentaciones?.find((p) => p.id === linea?.presentacion?.id)?.precio_venta ?? actual.precio_venta
                  return (
                    <li key={actual.id}>
                      <strong>{actual.nombre}</strong>:
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', margin: '0 4px' }}>
                        ${linea?.precio_unitario_esperado}
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                        <span className="sr-only">{' → '}</span>${precioActual}
                      </span>
                      <Button type="button" variant="secondary" size="sm" disabled={busy}
                        style={{ marginLeft: '8px' }}
                        onClick={() => aceptarPrecio(actual)}>
                        Aceptar estado actual
                      </Button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}

        {/* Botón confirmar */}
        <button
          type="button"
          className="nv-confirm-btn"
          disabled={draft.lineas.length === 0 || bloqueado || busy}
          onClick={() => void enviar()}
        >
          {busy ? (
            <>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" style={{ animation: 'feedback-spin .8s linear infinite' }}>
                <path d="M21 12a9 9 0 1 1-6.219-8.56" />
              </svg>
              Enviando…
            </>
          ) : (
            <>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><path d="m9 11 3 3L22 4" />
              </svg>
              {error && !conflicto ? 'Reintentar envío' : 'Confirmar venta'}
            </>
          )}
        </button>

        {draft.lineas.length === 0 && (
          <p style={{ margin: 0, fontSize: '.72rem', color: 'var(--muted)', textAlign: 'center' }}>
            Añade al menos un producto al carrito.
          </p>
        )}
      </div>
    </section>
  )
}
