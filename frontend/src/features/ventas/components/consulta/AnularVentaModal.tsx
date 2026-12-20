import { useEffect, useMemo, useRef, useState } from 'react'
import { ApiException, isAbortError } from '../../../../api/errors'
import { usePermiso, useSesion } from '../../../../app/providers/SessionContext'
import { ApiFeedback } from '../../../../components/feedback/ApiFeedback'
import { Button } from '../../../../components/ui/Button'
import { FormModal } from '../../../../components/ui/FormModal'
import { SelectField } from '../../../../components/ui/SelectField'
import { TextField } from '../../../../components/ui/TextField'
import { aEnteroEscalado, normalizarDecimal, sumarDecimales } from '../../../../lib/decimales'
import { anularVenta, listarLotesDevolucionOpciones, obtenerVenta } from '../../api'
import { crearOperacionAnulacion } from '../../draft'
import { leerTodasLasPaginas } from '../../../../api/pagination'
import type { AnularVentaSolicitud, AsignacionHistoricaSolicitud, LoteDevolucionOpcion, VentaDetalle } from '../../types'
import type { AnularVentaModalProps } from '../shared/contracts'

type Props = AnularVentaModalProps<VentaDetalle> & { onActualizada?: (venta: VentaDetalle) => void }
type Fila = { key: number; lote_id: string; codigo: string; fecha_vencimiento: string; cantidad: string }
type Errores = Record<string, string[]>

function nuevaFila(): Fila {
  return { key: Math.random(), lote_id: '', codigo: '', fecha_vencimiento: '', cantidad: '' }
}

export function AnularVentaModal({ venta, onClose, onAnulada, onActualizada }: Props) {
  const { negocioId, store } = useSesion()
  const permitido = usePermiso('anular_venta')
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<ApiException | null>(null)
  const [pending, setPending] = useState(false)
  const [operacion] = useState(crearOperacionAnulacion)
  const [opciones, setOpciones] = useState<Record<number, LoteDevolucionOpcion[]>>({})
  const [filasPorDetalle, setFilasPorDetalle] = useState<Record<number, Fila[]>>({})
  const [errores, setErrores] = useState<Errores>({})
  const lock = useRef(false)
  const controller = useRef<AbortController | null>(null)
  const inputId = 'venta-anulacion-motivo'
  const focus = useMemo(() => ({ get current() { return document.getElementById(inputId) } }), [])
  useEffect(() => () => controller.current?.abort(), [])

  const detallesHistoricos = useMemo(() => venta.detalles.filter((d) => (venta.requiere_asignacion_historica ?? []).includes(d.id)), [venta.detalles, venta.requiere_asignacion_historica])
  const historicosKey = useMemo(() => detallesHistoricos.map((d) => d.id).join(','), [detallesHistoricos])

  useEffect(() => {
    if (!detallesHistoricos.length || negocioId === null) return
    const local = new AbortController()
    void (async () => {
      try {
      const entries = await store.enContexto(({ signal }) => Promise.all(detallesHistoricos.map(async (d) => {
        const combinado = AbortSignal.any([signal, local.signal])
        const opciones = await leerTodasLasPaginas((page) => listarLotesDevolucionOpciones(negocioId, venta.id, d.id, { page, signal: combinado }), combinado)
        return [d.id, opciones] as const
      })))
      if (local.signal.aborted) return
      const map = Object.fromEntries(entries)
      setOpciones(map)
      setFilasPorDetalle((cur) => {
        const next = { ...cur }
        for (const d of detallesHistoricos) {
          if (!next[d.id] || next[d.id].length === 0) {
            next[d.id] = [nuevaFila()]
          }
        }
        return next
      })
      } catch (e) { if (!local.signal.aborted && !isAbortError(e)) setError(e instanceof ApiException ? e : new ApiException('network_error', 'No se pudieron cargar los lotes de devolución.')) }
    })()
    return () => local.abort()
  // historicosKey captures detalle ids; detallesHistoricos is derived from venta.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [negocioId, venta.id, historicosKey, store])

  if (!permitido || negocioId !== venta.negocio_id || venta.estado !== 'confirmada') return null
  const conflicto = error?.code === 'conflict'
  const incierto = error && (['network_error', 'csrf_failed'].includes(error.code) || error.status === 0 || error.status >= 500)

  function setFila(detalleId: number, key: number, patch: Partial<Fila>) {
    setFilasPorDetalle((cur) => ({ ...cur, [detalleId]: (cur[detalleId] ?? []).map((f) => f.key === key ? { ...f, ...patch } : f) }))
  }
  function addFila(detalleId: number) { setFilasPorDetalle((cur) => ({ ...cur, [detalleId]: [...(cur[detalleId] ?? []), nuevaFila()] })) }
  function removeFila(detalleId: number, key: number) { setFilasPorDetalle((cur) => ({ ...cur, [detalleId]: (cur[detalleId] ?? []).filter((f) => f.key !== key) })) }

  function construirAsignaciones(): { asignaciones?: AsignacionHistoricaSolicitud[]; errores: Errores } {
    const errs: Errores = {}
    if (!detallesHistoricos.length) return { errores: errs }
    const asignaciones: AsignacionHistoricaSolicitud[] = []
    for (const det of detallesHistoricos) {
      const filas = filasPorDetalle[det.id] ?? []
      if (!filas.length) { errs[`hist_${det.id}`] = ['Identifica al menos un lote para devolver.']; continue }
      const lotes = [] as AsignacionHistoricaSolicitud['lotes']
      const vistos = new Set<string>()
      for (let i = 0; i < filas.length; i++) {
        const f = filas[i]
        const pref = `hist_${det.id}_${i}`
        try {
          const cantidad = normalizarDecimal(f.cantidad.trim(), { escala: 3, precision: 14, campo: 'cantidad' })
          if (aEnteroEscalado(cantidad, { escala: 3, precision: 14 }) <= 0n) { errs[`${pref}_cantidad`] = ['Debe ser mayor que cero.']; continue }
          if (f.lote_id) {
            const id = Number(f.lote_id)
            if (vistos.has(`id:${id}`)) { errs[`${pref}_lote`] = ['No repitas el lote.']; continue }
            vistos.add(`id:${id}`)
            lotes.push({ lote_id: id, cantidad })
          } else {
            const codigo = f.codigo.trim()
            if (!codigo) { errs[`${pref}_codigo`] = ['Selecciona un lote o indica código.']; continue }
            const key = `c:${codigo.toLowerCase()}|${f.fecha_vencimiento || ''}`
            if (vistos.has(key)) { errs[`${pref}_codigo`] = ['No repitas el lote.']; continue }
            vistos.add(key)
            lotes.push({ codigo, fecha_vencimiento: f.fecha_vencimiento || null, cantidad })
          }
        } catch (e) { errs[`${pref}_cantidad`] = [e instanceof ApiException ? e.detail : 'Cantidad inválida.'] }
      }
      try {
        const suma = sumarDecimales(lotes.map((l) => l.cantidad), { escala: 3, precision: 14 })
        if (suma !== normalizarDecimal(det.cantidad_base, { escala: 3, precision: 14, campo: 'cantidad' })) {
          errs[`hist_${det.id}`] = [`La suma (${suma}) debe coincidir con la cantidad base a devolver (${det.cantidad_base}).`]
        }
      } catch { /* errores por campo */ }
      asignaciones.push({ detalle_id: det.id, lotes })
    }
    return { asignaciones, errores: errs }
  }

  async function ejecutar(actualizar = false) {
    if (lock.current || negocioId === null || (!actualizar && conflicto)) return
    let payload: Readonly<AnularVentaSolicitud> | undefined
    try {
      if (!actualizar) {
        const { asignaciones, errores: e } = construirAsignaciones()
        setErrores(e)
        if (Object.keys(e).length > 0) { setError(new ApiException('validation_error', 'Revisa la devolución por lotes.', e, 400)); return }
        const base: Omit<AnularVentaSolicitud, 'clave_operacion'> = { motivo }
        if (asignaciones && asignaciones.length > 0) (base as AnularVentaSolicitud).asignaciones_historicas = asignaciones
        payload = operacion.preparar(base)
      }
    } catch (cause) {
      if (cause instanceof ApiException) setError(cause)
      document.getElementById(inputId)?.focus()
      return
    }
    lock.current = true
    setPending(true)
    const control = new AbortController()
    controller.current = control
    try {
      const respuesta = await store.enContexto(({ signal }) => {
        const combined = AbortSignal.any([signal, control.signal])
        return actualizar ? obtenerVenta(negocioId, venta.id, { signal: combined })
          : anularVenta(negocioId, venta.id, payload!, { signal: combined })
      })
      if (control.signal.aborted) return
      if (actualizar) {
        if (onActualizada) onActualizada(respuesta)
        else onClose()
      } else onAnulada(respuesta)
    } catch (cause) {
      if (isAbortError(cause) || control.signal.aborted) return
      setError(cause instanceof ApiException ? cause : new ApiException('unexpected_error', 'No se pudo completar la anulación.'))
      requestAnimationFrame(() => document.getElementById(inputId)?.focus())
    } finally {
      lock.current = false
      if (!control.signal.aborted) setPending(false)
    }
  }

  return <FormModal open title={'Anular venta #' + venta.id}
    description="La anulación es total y devuelve todas las cantidades al inventario. No se puede repetir ni hacer una devolución parcial."
    pending={pending} actionText="Confirmar anulación" pendingText="Procesando…"
    initialFocusRef={focus} onClose={() => { if (!lock.current) onClose() }} onSubmit={() => void ejecutar()}>
    <p>Venta #{venta.id}. Total confirmado: <strong>{venta.total}</strong>.</p>
    {detallesHistoricos.length > 0 && (
      <section aria-label="Devolución por lotes">
        <h3>Asignación histórica de lotes</h3>
        <p role="note">Esta venta tiene líneas históricas sin asignación de lotes y el producto ahora controla lotes. Debes identificar explícitamente a qué lotes físicos vuelve cada cantidad (la suma debe coincidir con la cantidad base).</p>
        {detallesHistoricos.map((det) => (
          <fieldset key={det.id}>
            <legend>{det.nombre} (detalle #{det.id}) — devolver {det.cantidad_base} {det.unidad}</legend>
            {(filasPorDetalle[det.id] ?? []).map((fila, idx) => (
              <div key={fila.key}>
                <SelectField label={`Lote ${idx + 1}`} name={`hist_${det.id}_${idx}_lote`} value={fila.lote_id}
                  onChange={(e) => {
                    const opt = (opciones[det.id] ?? []).find((o) => String(o.id) === e.target.value)
                    setFila(det.id, fila.key, { lote_id: e.target.value, codigo: opt?.codigo ?? fila.codigo, fecha_vencimiento: opt?.fecha_vencimiento ?? fila.fecha_vencimiento })
                  }} errors={errores[`hist_${det.id}_${idx}_lote`]}>
                  <option value="">Selecciona lote (o usa código manual)</option>
                  {(opciones[det.id] ?? []).map((o) => <option key={o.id} value={o.id}>{o.codigo} {o.fecha_vencimiento ? `(vence ${o.fecha_vencimiento})` : '(sin fecha)'}</option>)}
                </SelectField>
                {!fila.lote_id && <TextField label="Código lote (manual)" name={`hist_${det.id}_${idx}_codigo`} value={fila.codigo} onChange={(e) => setFila(det.id, fila.key, { codigo: e.target.value })} errors={errores[`hist_${det.id}_${idx}_codigo`]} />}
                {!fila.lote_id && <TextField label="Fecha vencimiento (manual)" name={`hist_${det.id}_${idx}_fecha`} type="date" value={fila.fecha_vencimiento} onChange={(e) => setFila(det.id, fila.key, { fecha_vencimiento: e.target.value })} />}
                <TextField label="Cantidad a devolver (base)" name={`hist_${det.id}_${idx}_cantidad`} value={fila.cantidad} onChange={(e) => setFila(det.id, fila.key, { cantidad: e.target.value })} inputMode="decimal" errors={errores[`hist_${det.id}_${idx}_cantidad`]} />
                <Button type="button" disabled={pending} onClick={() => removeFila(det.id, fila.key)}>Quitar</Button>
              </div>
            ))}
            <Button type="button" disabled={pending} onClick={() => addFila(det.id)}>Agregar lote</Button>
            {errores[`hist_${det.id}`] && <p role="alert">{errores[`hist_${det.id}`].join(' ')}</p>}
          </fieldset>
        ))}
      </section>
    )}
    <TextField id={inputId} name="motivo" label="Motivo de anulación" value={motivo}
      onChange={(event) => setMotivo(event.target.value)} errors={error?.errors.motivo}
      hint="Obligatorio, entre 1 y 255 caracteres." autoComplete="off" />
    {error && <ApiFeedback error={error} />}
    {incierto && <p role="note">El resultado puede haberse confirmado. Reintenta manualmente con el mismo motivo: se conserva la clave y no se duplica la devolución.</p>}
    {conflicto && <>
      <p role="note">Revisa el estado actual de la venta. No se volverá a enviar la anulación automáticamente.</p>
      <Button type="button" disabled={pending} onClick={() => void ejecutar(true)}>Actualizar detalle</Button>
    </>}
  </FormModal>
}
