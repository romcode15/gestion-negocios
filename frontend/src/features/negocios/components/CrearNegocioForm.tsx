import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiException, isAbortError } from '../../../api/errors'
import { usePermiso, useSesion } from '../../../app/providers/SessionContext'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import { TextField } from '../../../components/ui/TextField'
import { CrearUsuarioForm } from '../../usuarios/components/CrearUsuarioForm'
import { SelectorAdministrador } from '../../usuarios/components/SelectorAdministrador'
import type { Usuario } from '../../usuarios/types'
import { crearNegocio } from '../api'
import type { Negocio } from '../types'
import { aSolicitudNegocio, validarNegocio } from '../validacion'
import type { ErroresNegocio } from '../validacion'

function useCrearNegocio(
  onCreado: (negocio: Negocio) => void,
  initialAdmin: Usuario | null = null,
) {
  const { store } = useSesion()
  const [nombre, setNombre] = useState('')
  const [tipo, setTipo] = useState('')
  const [administrador, setAdministrador] = useState<Usuario | null>(initialAdmin)
  const [errors, setErrors] = useState<ErroresNegocio>({})
  const [error, setError] = useState<ApiException | null>(null)
  const [pending, setPending] = useState(false)
  const [mensaje, setMensaje] = useState('')
  const enviando = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  const firstField = useRef<HTMLInputElement>(null)

  function reiniciar() {
    setNombre('')
    setTipo('')
    setAdministrador(null)
    setErrors({})
    setError(null)
    setMensaje('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (enviando.current) return
    const valores = { nombre, tipo, administrador }
    const locales = validarNegocio(valores)
    setErrors(locales)
    setError(null)
    setMensaje('')
    const primerCampo = ['nombre', 'tipo', 'administrador_id'].find((campo) => locales[campo as keyof ErroresNegocio]?.length)
    if (primerCampo) {
      const container = form.current ?? document
      container.querySelector<HTMLElement>('[role="dialog"] [name="' + primerCampo + '"], [name="' + primerCampo + '"]')?.focus()
      return
    }
    enviando.current = true
    setPending(true)
    try {
      const negocio = await store.enContexto(({ signal }) => crearNegocio(aSolicitudNegocio(valores), { signal }))
      reiniciar()
      setMensaje('Negocio ' + negocio.nombre + ' creado.')
      onCreado(negocio)
    } catch (cause) {
      if (isAbortError(cause)) return
      const apiError = cause instanceof ApiException ? cause : new ApiException('unknown_error', 'No se pudo crear el negocio.')
      setError(apiError)
      setErrors(apiError.errors)
      const campo = ['nombre', 'tipo', 'administrador_id'].find((key) => apiError.errors[key]?.length)
      if (campo) requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[name="' + campo + '"]')?.focus())
    } finally {
      enviando.current = false
      setPending(false)
    }
  }

  return { nombre, setNombre, tipo, setTipo, administrador, setAdministrador, errors, error, pending, mensaje, form, firstField, submit, reiniciar }
}

export function CrearNegocioForm({ onCreado }: { onCreado: () => void }) {
  const puedeCrearUsuario = usePermiso('crear_usuario', 'plataforma')
  const [recargarToken, setRecargarToken] = useState(0)
  const [cuentasCreadas, setCuentasCreadas] = useState<Usuario[]>([])
  const { nombre, setNombre, tipo, setTipo, administrador, setAdministrador, errors, error, pending, mensaje, form, firstField, submit } = useCrearNegocio(() => onCreado())

  function trasCrearCuenta(usuario: Usuario) {
    setCuentasCreadas((actuales) => [...actuales, usuario])
    setAdministrador(usuario)
    setRecargarToken((token) => token + 1)
  }

  return <>
    <form ref={form} onSubmit={submit} noValidate aria-busy={pending}>
      <h2>Crear negocio</h2>
      {error && <ApiFeedback error={error} />}
      {mensaje && <p role="status">{mensaje}</p>}
      <fieldset disabled={pending}>
        <TextField ref={firstField} name="nombre" label="Nombre del negocio" autoComplete="organization" required
          value={nombre} errors={errors.nombre} onChange={(event) => setNombre(event.target.value)} />
        <TextField name="tipo" label="Tipo de negocio" required
          value={tipo} errors={errors.tipo} onChange={(event) => setTipo(event.target.value)} />
        <SelectorAdministrador value={administrador} onSeleccionar={setAdministrador} recargarToken={recargarToken}
          adicionales={cuentasCreadas} errors={errors.administrador_id} disabled={pending} />
        <Button type="submit" pending={pending} pendingLabel="Creando negocio…">Crear negocio</Button>
      </fieldset>
    </form>
    {puedeCrearUsuario && <section className="crear-cuenta">
      <h3>Crear cuenta nueva</h3>
      <CrearUsuarioForm onCreado={trasCrearCuenta} disabled={pending} />
    </section>}
  </>
}

export function CrearNegocioModal({
  open,
  onClose,
  onCreado,
  cuentasCreadas = [],
  recargarToken = 0,
  administradorInicial = null,
}: {
  open: boolean
  onClose: () => void
  onCreado: (negocio: Negocio) => void
  cuentasCreadas?: Usuario[]
  recargarToken?: number
  administradorInicial?: Usuario | null
}) {
  const { nombre, setNombre, tipo, setTipo, administrador, setAdministrador, errors, error, pending, firstField, submit, reiniciar } = useCrearNegocio((negocio) => { onCreado(negocio); onClose() }, administradorInicial)
  return (
    <FormModal
      open={open}
      title="Crear negocio"
      description="Registra un nuevo negocio y asigna una cuenta activa como administradora."
      actionText="Crear negocio"
      pendingText="Creando negocio…"
      pending={pending}
      error={error}
      initialFocusRef={firstField}
      onSubmit={submit}
      onClose={() => { if (!pending) { reiniciar(); onClose() } }}
    >
      <TextField ref={firstField} name="nombre" label="Nombre del negocio" autoComplete="organization" required
        value={nombre} errors={errors.nombre} onChange={(event) => setNombre(event.target.value)} />
      <TextField name="tipo" label="Tipo de negocio" required
        value={tipo} errors={errors.tipo} onChange={(event) => setTipo(event.target.value)} />
      <SelectorAdministrador value={administrador} onSeleccionar={setAdministrador} recargarToken={recargarToken}
        adicionales={cuentasCreadas} errors={errors.administrador_id} disabled={pending} />
    </FormModal>
  )
}
