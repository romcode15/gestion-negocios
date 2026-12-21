import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiException, isAbortError } from '../../../api/errors'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import { TextField } from '../../../components/ui/TextField'
import { crearUsuario } from '../api'
import { useSesion } from '../../../app/providers/SessionContext'
import type { Usuario } from '../types'
import { aSolicitudUsuario, validarUsuario } from '../validacion'

function useCrearUsuario(onCreado: (usuario: Usuario) => void, disabled = false) {
  const { store } = useSesion()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [error, setError] = useState<ApiException | null>(null)
  const [pending, setPending] = useState(false)
  const [mensaje, setMensaje] = useState('')
  const enviando = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  const firstField = useRef<HTMLInputElement>(null)

  function reiniciar() {
    setUsername('')
    setPassword('')
    setErrors({})
    setError(null)
    setMensaje('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (enviando.current || disabled) return
    const locales = validarUsuario({ username, password })
    setErrors(locales)
    setError(null)
    setMensaje('')
    const primerCampo = ['username', 'password'].find((campo) => locales[campo as 'username' | 'password']?.length)
    if (primerCampo) {
      const container = form.current ?? document
      container.querySelector<HTMLInputElement>('[role="dialog"] [name="' + primerCampo + '"], [name="' + primerCampo + '"]')?.focus()
      return
    }
    enviando.current = true
    setPending(true)
    try {
      const usuario = await store.enContexto(({ signal }) => crearUsuario(aSolicitudUsuario({ username, password }), { signal }))
      reiniciar()
      setMensaje('Cuenta ' + usuario.username + ' creada. Ya puedes seleccionarla como administrador.')
      onCreado(usuario)
    } catch (cause) {
      if (isAbortError(cause)) return
      const apiError = cause instanceof ApiException ? cause : new ApiException('unknown_error', 'No se pudo crear la cuenta.')
      setError(apiError)
      setErrors(apiError.errors)
      const campo = ['username', 'password'].find((key) => apiError.errors[key]?.length)
      if (campo) requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>('[name="' + campo + '"]')?.focus())
    } finally {
      enviando.current = false
      setPending(false)
    }
  }

  return { username, setUsername, password, setPassword, errors, error, pending, mensaje, form, firstField, submit, reiniciar }
}

export function CrearUsuarioForm({ onCreado, disabled = false }: { onCreado: (usuario: Usuario) => void; disabled?: boolean }) {
  const { username, setUsername, password, setPassword, errors, error, pending, mensaje, form, firstField, submit } = useCrearUsuario(onCreado, disabled)
  return <form ref={form} onSubmit={submit} noValidate aria-busy={pending}>
    {error && <ApiFeedback error={error} />}
    {mensaje && <p role="status">{mensaje}</p>}
    <fieldset disabled={pending || disabled}>
      <TextField ref={firstField} name="username" label="Nombre de usuario" autoComplete="username" required
        value={username} errors={errors.username} onChange={(event) => setUsername(event.target.value)} />
      <TextField name="password" label="Contraseña" type="password" autoComplete="new-password" required
        value={password} errors={errors.password} onChange={(event) => setPassword(event.target.value)} />
      <Button type="submit" pending={pending} pendingLabel="Creando cuenta…">Crear cuenta</Button>
    </fieldset>
  </form>
}

export function CrearUsuarioModal({ open, onClose, onCreado }: { open: boolean; onClose: () => void; onCreado: (usuario: Usuario) => void }) {
  const { username, setUsername, password, setPassword, errors, error, pending, firstField, submit, reiniciar } = useCrearUsuario((usuario) => { onCreado(usuario); onClose() })
  return (
    <FormModal
      open={open}
      title="Crear cuenta nueva"
      description="Registra una cuenta activa para poder asignarla como responsable de un negocio."
      actionText="Crear cuenta"
      pendingText="Creando cuenta…"
      pending={pending}
      error={error}
      initialFocusRef={firstField}
      onSubmit={submit}
      onClose={() => { if (!pending) { reiniciar(); onClose() } }}
    >
      <TextField ref={firstField} name="username" label="Nombre de usuario" autoComplete="username" required
        value={username} errors={errors.username} onChange={(event) => setUsername(event.target.value)} />
      <TextField name="password" label="Contraseña" type="password" autoComplete="new-password" required
        value={password} errors={errors.password} onChange={(event) => setPassword(event.target.value)} />
    </FormModal>
  )
}
