import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiException, isAbortError } from '../../../api/errors'
import { generarClaveOperacion } from '../../../api/operacionInventario'
import { useSesion } from '../../../app/providers/SessionContext'
import { FormModal } from '../../../components/ui/FormModal'
import { TextField } from '../../../components/ui/TextField'
import { crearSucursal } from '../api'
import type { Sucursal } from '../types'

type Campos = 'nombre' | 'direccion' | 'username' | 'password'
type Props = { open: boolean; onClose: () => void; onCreado: (sucursal: Sucursal) => void; matrizId: number }

export function CrearSucursalModal({ open, onClose, onCreado, matrizId }: Props) {
  const { store } = useSesion()
  const [nombre, setNombre] = useState('')
  const [direccion, setDireccion] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [nueva, setNueva] = useState(false)
  const [errores, setErrores] = useState<Partial<Record<Campos, string[]>>>({})
  const [error, setError] = useState<ApiException | null>(null)
  const [pending, setPending] = useState(false)
  const enviando = useRef(false)
  const firstField = useRef<HTMLInputElement>(null)
  const operacion = useRef<{ firma: string; clave: string } | null>(null)

  function cerrar() {
    if (enviando.current) return
    setNombre(''); setDireccion(''); setUsername(''); setPassword(''); setNueva(false)
    setErrores({}); setError(null); operacion.current = null
    onClose()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (enviando.current) return
    const locales: Partial<Record<Campos, string[]>> = {}
    if (!nombre.trim() || nombre.trim().length > 150) locales.nombre = ['Escribe un nombre de hasta 150 caracteres.']
    if (direccion.trim().length > 250) locales.direccion = ['Usa hasta 250 caracteres.']
    if (!username.trim() || username.trim().length > 150) locales.username = ['Escribe un usuario de hasta 150 caracteres.']
    if (nueva && !password) locales.password = ['Indica la contraseña de la cuenta nueva.']
    setErrores(locales); setError(null)
    const campo = Object.keys(locales)[0]
    if (campo) { event.currentTarget.querySelector<HTMLElement>('[name="' + campo + '"]')?.focus(); return }
    const datos = { nombre: nombre.trim(), direccion: direccion.trim(), username: username.trim(), crear_cuenta: nueva,
      ...(nueva ? { password } : {}) }
    const firma = JSON.stringify(datos)
    if (operacion.current?.firma !== firma) operacion.current = { firma, clave: generarClaveOperacion() }
    enviando.current = true; setPending(true)
    let sucursal: Sucursal
    try {
      sucursal = await store.enContexto(({ signal }) => crearSucursal(matrizId, { ...datos, clave_operacion: operacion.current!.clave }, { signal }))
    } catch (cause) {
      if (isAbortError(cause)) return
      const fallo = cause instanceof ApiException ? cause : new ApiException('unknown_error', 'No se pudo confirmar la creación. Reintenta con los mismos datos.')
      setError(fallo); setErrores(fallo.errors)
      return
    } finally {
      enviando.current = false; setPending(false)
    }
    operacion.current = null; setPassword('')
    onCreado(sucursal)
  }

  return <FormModal open={open} title="Crear sucursal" description="El nuevo local tendrá su propio catálogo, inventario y ventas. Su administrador podrá operar el local, sin crear sucursales."
    actionText="Crear sucursal" pendingText="Creando sucursal…" pending={pending} error={error}
    onSubmit={submit} onClose={cerrar} initialFocusRef={firstField}>
    <TextField ref={firstField} name="nombre" label="Nombre de la sucursal" required maxLength={150} value={nombre}
      errors={errores.nombre} onChange={(e) => setNombre(e.target.value)} />
    <TextField name="direccion" label="Dirección (opcional)" autoComplete="street-address" maxLength={250} value={direccion}
      errors={errores.direccion} onChange={(e) => setDireccion(e.target.value)} />
    <fieldset>
      <legend>Cuenta administradora de la sucursal</legend>
      <label><input type="radio" name="modo-cuenta" checked={!nueva} onChange={() => { setNueva(false); setPassword(''); setError(null); setErrores({}) }} /> Usar cuenta existente</label>
      <label><input type="radio" name="modo-cuenta" checked={nueva} onChange={() => { setNueva(true); setError(null); setErrores({}) }} /> Crear cuenta nueva</label>
    </fieldset>
    <TextField name="username" label="Nombre de usuario del administrador" autoComplete="username" required maxLength={150}
      value={username} errors={errores.username} onChange={(e) => setUsername(e.target.value)} />
    {nueva ? <TextField name="password" label="Contraseña de la cuenta nueva" type="password" autoComplete="new-password" required
      value={password} errors={errores.password} onChange={(e) => setPassword(e.target.value)} />
      : <p className="field-help">La cuenta existente conservará su contraseña y sus accesos a otros locales.</p>}
  </FormModal>
}
