import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useSesion } from '../../../app/providers/SessionContext'
import { TextField } from '../../../components/ui/TextField'
import { Button } from '../../../components/ui/Button'
import { ErrorMessage } from '../../../components/feedback/Feedback'
import { ApiException, isAbortError } from '../../../api/errors'
import { AssetIcon } from '../../../components/ui/AssetIcon'
export function LoginForm() {
  const { pending, store } = useSesion()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [message, setMessage] = useState('')
  const submitting = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || pending) return
    const validation: Record<string, string[]> = {}
    if (!username.trim()) validation.username = ['Escribe tu nombre de usuario.']
    if (!password) validation.password = ['Escribe tu contraseña.']
    setErrors(validation); setMessage('')
    if (Object.keys(validation).length) { form.current?.querySelector<HTMLInputElement>('[name="' + Object.keys(validation)[0] + '"]')?.focus(); return }
    submitting.current = true
    try { await store.login({ username, password }); setPassword('') } catch (error) {
      if (isAbortError(error)) return
      if (error instanceof ApiException) {
        setErrors(error.errors)
        setMessage(error.code === 'invalid_credentials' ? 'Nombre de usuario o contraseña incorrectos.' :
          error.code === 'csrf_failed' ? 'Se renovó la protección del formulario. Vuelve a pulsar Ingresar.' : error.detail)
        const field = ['username', 'password'].find((key) => error.errors[key]?.length)
        if (field) requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>('[name="' + field + '"]')?.focus())
      } else setMessage('No se pudo iniciar sesión. Inténtalo de nuevo.')
    } finally { submitting.current = false }
  }
  return <form ref={form} onSubmit={submit} noValidate aria-busy={pending} className="login-form">
    {message && <ErrorMessage>{message}</ErrorMessage>}
    <fieldset disabled={pending}>
      <TextField name="username" label="Nombre de usuario" autoComplete="username" required value={username} errors={errors.username} onChange={(e) => setUsername(e.target.value)} />
      <div className="login-password"><TextField name="password" label="Contraseña" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} errors={errors.password} onChange={(e) => setPassword(e.target.value)} />
        <button className="login-password-toggle" type="button" aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'} title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)}><AssetIcon name={showPassword ? 'hidePassword' : 'showPassword'} /></button>
      </div>
      <Button type="submit" pending={pending} pendingLabel="Ingresando…" className="login-submit">
        Ingresar
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
      </Button>
    </fieldset>
  </form>
}
