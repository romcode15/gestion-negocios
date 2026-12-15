import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useSesion } from '../../app/providers/SessionContext'
import { ApiException, isAbortError } from '../../api/errors'
import { FormModal } from '../ui/FormModal'
import type { FormModalProps } from '../ui/FormModal'

export interface ContextoFormulario { negocioId: number; signal: AbortSignal }
export interface EstadoFormulario<T> {
  valores: T
  cambiar: (valores: T) => void
  errores: Record<string, string[]>
  pending: boolean
}
export interface FormularioConfigurableProps<T, R> extends Omit<FormModalProps, 'children' | 'onSubmit' | 'pending' | 'error'> {
  identidad?: string | number
  permitido?: boolean
  crearValores: () => T
  validar?: (valores: T) => Record<string, string[]>
  guardar: (valores: T, contexto: ContextoFormulario) => Promise<R>
  onGuardado: (resultado: R) => void
  children: (estado: EstadoFormulario<T>) => ReactNode
}
function Contenido<T, R>({ crearValores, validar, guardar, onGuardado, children, ...modal }: FormularioConfigurableProps<T, R>) {
  const { negocioId, store } = useSesion()
  const [valores, cambiar] = useState(crearValores)
  const [error, setError] = useState<ApiException | null>(null)
  const [pending, setPending] = useState(false)
  const bloqueo = useRef(false)
  const local = useRef<AbortController | null>(null)
  useEffect(() => () => local.current?.abort(), [])
  async function enviar() {
    if (bloqueo.current || negocioId === null) return
    bloqueo.current = true
    const controller = new AbortController()
    local.current = controller
    try {
      const errores = validar?.(valores) ?? {}
      if (Object.keys(errores).length) throw new ApiException('validation_error', 'Revisa los campos indicados.', errores, 400)
      setError(null); setPending(true)
      const resultado = await store.enContexto(({ signal }) => guardar(valores, { negocioId, signal: AbortSignal.any([signal, controller.signal]) }))
      if (!controller.signal.aborted) onGuardado(resultado)
    } catch (e) {
      if (!controller.signal.aborted && !isAbortError(e)) setError(e instanceof ApiException ? e : new ApiException('unknown_error', 'No se pudo guardar.'))
    } finally {
      bloqueo.current = false
      if (!controller.signal.aborted) setPending(false)
    }
  }
  return <FormModal {...modal} pending={pending} error={error} onClose={() => { if (!bloqueo.current) modal.onClose() }} onSubmit={() => { void enviar() }}>
    {children({ valores, cambiar: (next) => { cambiar(next); setError(null) }, errores: error?.errors ?? {}, pending })}
  </FormModal>
}
export function FormularioConfigurable<T, R>({ identidad = '', permitido = true, ...props }: FormularioConfigurableProps<T, R>) {
  const { revision, negocioId } = useSesion()
  if (!props.open || !permitido || negocioId === null) return null
  return <Contenido key={revision + ':' + identidad} {...props} />
}
