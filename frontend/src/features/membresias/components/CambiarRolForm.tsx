import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiException, isAbortError } from '../../../api/errors'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import { cambiarRolMembresia } from '../api'
import type { Membresia } from '../types'
import { aSolicitudCambioRol, validarRol } from '../validacion'
import type { EstadoRoles } from '../seleccion'
import { SelectorRoles } from './SelectorRoles'
import { useSesion } from '../../../app/providers/SessionContext'

type Props = {
  membresia: Membresia
  negocioId: number | null
  estadoRoles: EstadoRoles
  onActualizado: (membresia: Membresia) => void
}

function useCambiarRol({ membresia, negocioId, estadoRoles, onActualizado }: Props) {
  const { store } = useSesion()
  const [rolId, setRolId] = useState<number | null>(membresia.rol_id)
  const [errors, setErrors] = useState<string[]>([])
  const [error, setError] = useState<ApiException | null>(null)
  const [pending, setPending] = useState(false)
  const [mensaje, setMensaje] = useState('')
  const enviando = useRef(false)
  const form = useRef<HTMLFormElement>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (enviando.current || negocioId === null) return
    const locales = !estadoRoles.puedeListar || !(estadoRoles.catalogo ?? estadoRoles.opciones).some((rol) => rol.id === rolId && rol.negocio_id === negocioId)
      ? ['Selecciona un rol autorizado del negocio activo.'] : validarRol(rolId)
    setErrors(locales)
    setError(null)
    setMensaje('')
    if (locales.length) {
      const container = form.current ?? document
      container.querySelector<HTMLElement>('[role="dialog"] [name="rol_id"], [name="rol_id"]')?.focus()
      return
    }
    enviando.current = true
    setPending(true)
    try {
      const actualizada = await store.enContexto(({ signal }) => cambiarRolMembresia(negocioId, membresia.id, aSolicitudCambioRol(rolId), { signal }))
      setRolId(actualizada.rol_id)
      setMensaje('Rol actualizado.')
      onActualizado(actualizada)
    } catch (cause) {
      if (isAbortError(cause)) return
      const apiError = cause instanceof ApiException ? cause : new ApiException('unknown_error', 'No se pudo cambiar el rol.')
      setError(apiError)
      setErrors(apiError.errors.rol_id ?? apiError.errors.membresia_id ?? [])
      if (apiError.errors.rol_id || apiError.errors.membresia_id) {
        requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[name="rol_id"]')?.focus())
      }
    } finally {
      enviando.current = false
      setPending(false)
    }
  }

  const sinRoles = !estadoRoles.puedeListar || !(estadoRoles.catalogo ?? estadoRoles.opciones).length
  return { rolId, setRolId, errors, error, pending, mensaje, form, submit, sinRoles }
}

export function CambiarRolForm(props: Props) {
  const { rolId, setRolId, errors, error, pending, mensaje, form, submit, sinRoles } = useCambiarRol(props)
  return <form ref={form} onSubmit={submit} noValidate aria-busy={pending} aria-label={'Cambiar rol de ' + props.membresia.usuario.username}>
    {error && <ApiFeedback error={error} />}
    {mensaje && <p role="status">{mensaje}</p>}
    <fieldset disabled={pending}>
      <SelectorRoles estado={props.estadoRoles} value={rolId}
        onSeleccionar={(rol) => setRolId(rol?.id ?? null)} errors={errors} disabled={pending} />
      <Button type="submit" pending={pending} disabled={sinRoles} pendingLabel="Guardando…">Guardar rol</Button>
    </fieldset>
  </form>
}

export function CambiarRolModal({ membresia, negocioId, estadoRoles, onClose, onActualizado }: Props & { onClose: () => void }) {
  const { rolId, setRolId, errors, error, pending, submit, sinRoles } = useCambiarRol({ membresia, negocioId, estadoRoles, onActualizado: (m) => { onActualizado(m); onClose() } })
  return (
    <FormModal
      open
      title={'Cambiar rol de ' + membresia.usuario.username}
      description="Selecciona el nuevo rol autorizado para este miembro dentro del negocio activo."
      actionText="Guardar rol"
      pendingText="Guardando…"
      pending={pending}
      error={error}
      submitDisabled={sinRoles}
      onSubmit={submit}
      onClose={() => { if (!pending) onClose() }}
    >
      <SelectorRoles estado={estadoRoles} value={rolId}
        onSeleccionar={(rol) => setRolId(rol?.id ?? null)} errors={errors} disabled={pending} />
    </FormModal>
  )
}
