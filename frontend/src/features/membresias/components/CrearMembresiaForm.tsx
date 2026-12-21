import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiException, isAbortError } from '../../../api/errors'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import { TextField } from '../../../components/ui/TextField'
import { crearMembresia } from '../api'
import type { EstadoRoles } from '../seleccion'
import type { Membresia } from '../types'
import { aSolicitudMembresia, validarMembresia } from '../validacion'
import type { ErroresMembresia, ModoCuenta } from '../validacion'
import { SelectorRoles } from './SelectorRoles'
import { useSesion } from '../../../app/providers/SessionContext'

type Props = {
  negocioId: number | null
  estadoRoles: EstadoRoles
  onCreado: (membresia: Membresia) => void
}

function useCrearMembresia({ negocioId, estadoRoles, onCreado }: Props) {
  const { store } = useSesion()
  const [modo, setModo] = useState<ModoCuenta>('nueva')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [rolId, setRolId] = useState<number | null>(null)
  const [errors, setErrors] = useState<ErroresMembresia>({})
  const [error, setError] = useState<ApiException | null>(null)
  const [pending, setPending] = useState(false)
  const [mensaje, setMensaje] = useState('')
  const enviando = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  const firstField = useRef<HTMLInputElement>(null)

  function reiniciar() {
    setModo('nueva')
    setUsername('')
    setPassword('')
    setRolId(null)
    setErrors({})
    setError(null)
    setMensaje('')
  }

  function cambiarModo(nuevo: ModoCuenta) {
    setModo(nuevo)
    setPassword('')
    setErrors({})
    setError(null)
    setMensaje('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (enviando.current || negocioId === null) return
    const valores = { username, password, rol_id: rolId, modo }
    const locales = validarMembresia(valores)
    if (!estadoRoles.puedeListar || !(estadoRoles.catalogo ?? estadoRoles.opciones).some((rol) => rol.id === rolId && rol.negocio_id === negocioId)) {
      locales.rol_id = ['Selecciona un rol autorizado del negocio activo.']
    }
    setErrors(locales)
    setError(null)
    setMensaje('')
    const primerCampo = ['username', 'password', 'rol_id'].find((campo) => locales[campo as keyof ErroresMembresia]?.length)
    if (primerCampo) {
      const container = form.current ?? document
      container.querySelector<HTMLElement>('[role="dialog"] [name="' + primerCampo + '"], [name="' + primerCampo + '"]')?.focus()
      return
    }
    enviando.current = true
    setPending(true)
    try {
      const membresia = await store.enContexto(({ signal }) => crearMembresia(negocioId, aSolicitudMembresia(valores), { signal }))
      reiniciar()
      setMensaje('Miembro ' + membresia.usuario.username + ' incorporado.')
      onCreado(membresia)
    } catch (cause) {
      if (isAbortError(cause)) return
      const apiError = cause instanceof ApiException ? cause : new ApiException('unknown_error', 'No se pudo incorporar el miembro.')
      setError(apiError)
      setErrors(apiError.errors)
      const campo = ['username', 'password', 'rol_id'].find((clave) => apiError.errors[clave]?.length)
      if (campo) requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[name="' + campo + '"]')?.focus())
    } finally {
      enviando.current = false
      setPending(false)
    }
  }

  const sinRoles = !estadoRoles.puedeListar || !(estadoRoles.catalogo ?? estadoRoles.opciones).length
  return { modo, cambiarModo, username, setUsername, password, setPassword, rolId, setRolId, errors, error, pending, mensaje, form, firstField, submit, reiniciar, sinRoles }
}

export function CrearMembresiaForm(props: Props) {
  const { modo, cambiarModo, username, setUsername, password, setPassword, rolId, setRolId, errors, error, pending, mensaje, form, firstField, submit, sinRoles } = useCrearMembresia(props)
  return <form ref={form} onSubmit={submit} noValidate aria-busy={pending}>
    <h2>Incorporar miembro</h2>
    {error && <ApiFeedback error={error} />}
    {mensaje && <p role="status">{mensaje}</p>}
    <fieldset disabled={pending}>
      <fieldset>
        <legend>Cuenta del miembro</legend>
        <label>
          <input type="radio" name="modo" value="nueva" checked={modo === 'nueva'}
            onChange={() => cambiarModo('nueva')} /> Crear cuenta nueva
        </label>
        <label>
          <input type="radio" name="modo" value="existente" checked={modo === 'existente'}
            onChange={() => cambiarModo('existente')} /> Usar cuenta existente
        </label>
      </fieldset>
      <TextField ref={firstField} name="username" label="Nombre de usuario" autoComplete="username" required
        value={username} errors={errors.username} onChange={(event) => setUsername(event.target.value)} />
      {modo === 'nueva' && <TextField name="password" label="Contraseña" type="password" autoComplete="new-password" required
        value={password} errors={errors.password} onChange={(event) => setPassword(event.target.value)} />}
      <SelectorRoles estado={props.estadoRoles} value={rolId}
        onSeleccionar={(rol) => setRolId(rol?.id ?? null)} errors={errors.rol_id} disabled={pending} />
      <Button type="submit" pending={pending} disabled={sinRoles} pendingLabel="Incorporando…">Incorporar miembro</Button>
    </fieldset>
  </form>
}

export function CrearMembresiaModal({ open, onClose, negocioId, estadoRoles, onCreado }: Props & { open: boolean; onClose: () => void }) {
  const { modo, cambiarModo, username, setUsername, password, setPassword, rolId, setRolId, errors, error, pending, firstField, submit, reiniciar, sinRoles } = useCrearMembresia({ negocioId, estadoRoles, onCreado: (m) => { onCreado(m); onClose() } })
  return (
    <FormModal
      open={open}
      title="Incorporar miembro"
      description="Agrega una cuenta nueva o existente al negocio activo y asígnale un rol autorizado."
      actionText="Incorporar miembro"
      pendingText="Incorporando…"
      pending={pending}
      error={error}
      submitDisabled={sinRoles}
      initialFocusRef={firstField}
      onSubmit={submit}
      onClose={() => { if (!pending) { reiniciar(); onClose() } }}
    >
      <fieldset>
        <legend>Cuenta del miembro</legend>
        <label>
          <input type="radio" name="modo" value="nueva" checked={modo === 'nueva'}
            onChange={() => cambiarModo('nueva')} /> Crear cuenta nueva
        </label>
        <label>
          <input type="radio" name="modo" value="existente" checked={modo === 'existente'}
            onChange={() => cambiarModo('existente')} /> Usar cuenta existente
        </label>
      </fieldset>
      <TextField ref={firstField} name="username" label="Nombre de usuario" autoComplete="username" required
        value={username} errors={errors.username} onChange={(event) => setUsername(event.target.value)} />
      {modo === 'nueva' && <TextField name="password" label="Contraseña" type="password" autoComplete="new-password" required
        value={password} errors={errors.password} onChange={(event) => setPassword(event.target.value)} />}
      <SelectorRoles estado={estadoRoles} value={rolId}
        onSeleccionar={(rol) => setRolId(rol?.id ?? null)} errors={errors.rol_id} disabled={pending} />
    </FormModal>
  )
}
