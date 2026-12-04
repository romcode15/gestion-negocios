import { useEffect, useMemo, useRef, useState } from 'react'
import { ApiException, isAbortError } from '../../../../api/errors'
import { usePermiso, useSesion } from '../../../../app/providers/SessionContext'
import { ApiFeedback } from '../../../../components/feedback/ApiFeedback'
import { Button } from '../../../../components/ui/Button'
import { FormModal } from '../../../../components/ui/FormModal'
import { TextField } from '../../../../components/ui/TextField'
import { anularVenta, obtenerVenta } from '../../api'
import { crearOperacionAnulacion } from '../../draft'
import type { AnularVentaSolicitud, VentaDetalle } from '../../types'
import type { AnularVentaModalProps } from '../shared/contracts'

type Props = AnularVentaModalProps<VentaDetalle> & { onActualizada?: (venta: VentaDetalle) => void }
export function AnularVentaModal({ venta, onClose, onAnulada, onActualizada }: Props) {
  const { negocioId, store } = useSesion()
  const permitido = usePermiso('anular_venta')
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<ApiException | null>(null)
  const [pending, setPending] = useState(false)
  const [operacion] = useState(crearOperacionAnulacion)
  const lock = useRef(false)
  const controller = useRef<AbortController | null>(null)
  const inputId = 'venta-anulacion-motivo'
  const focus = useMemo(() => ({ get current() { return document.getElementById(inputId) } }), [])
  useEffect(() => () => controller.current?.abort(), [])

  if (!permitido || negocioId !== venta.negocio_id || venta.estado !== 'confirmada') return null
  const conflicto = error?.code === 'conflict'
  const incierto = error && (['network_error', 'csrf_failed'].includes(error.code) || error.status === 0 || error.status >= 500)

  async function ejecutar(actualizar = false) {
    if (lock.current || negocioId === null || (!actualizar && conflicto)) return
    let payload: Readonly<AnularVentaSolicitud> | undefined
    try { if (!actualizar) payload = operacion.preparar({ motivo }) } catch (cause) {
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
