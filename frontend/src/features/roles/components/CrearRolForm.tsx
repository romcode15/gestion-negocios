import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiException, isAbortError } from '../../../api/errors'
import { useSesion } from '../../../app/providers/SessionContext'
import { ErrorMessage } from '../../../components/feedback/Feedback'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import { TextField } from '../../../components/ui/TextField'
import { crearRol } from '../api'
import type { Rol } from '../types'
import { PermisosSelector } from './PermisosSelector'

function useCrearRol(onCreado: (rol: Rol) => void) {
  const { negocioId } = useSesion()
  const [nombre, setNombre] = useState('')
  const [permisoIds, setPermisoIds] = useState<number[]>([])
  const [errores, setErrores] = useState<Record<string, string[]>>({})
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null)
  const [apiError, setApiError] = useState<ApiException | null>(null)
  const [exito, setExito] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const enviando = useRef(false)
  const formRef = useRef<HTMLFormElement>(null)
  const firstField = useRef<HTMLInputElement>(null)
  const controller = useRef<AbortController | null>(null)

  useEffect(() => () => controller.current?.abort(), [])

  useEffect(() => {
    if (Object.keys(errores).length > 0) {
      const container = formRef.current ?? document
      container.querySelector<HTMLElement>('[role="dialog"] [aria-invalid="true"], [aria-invalid="true"]')?.focus()
    }
  }, [errores])

  function reiniciar() {
    setNombre('')
    setPermisoIds([])
    setErrores({})
    setErrorGeneral(null)
    setApiError(null)
    setExito(null)
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (enviando.current || pending || negocioId === null) return
    setExito(null)
    setErrorGeneral(null)
    setApiError(null)

    const limpio = nombre.trim()
    if (limpio === '') {
      setErrores({ nombre: ['El nombre es obligatorio.'] })
      return
    }
    setErrores({})

    enviando.current = true
    controller.current?.abort()
    const actual = new AbortController()
    controller.current = actual
    setPending(true)
    try {
      const rol = await crearRol(negocioId, { nombre: limpio, permiso_ids: permisoIds }, { signal: actual.signal })
      if (actual.signal.aborted) return
      reiniciar()
      setExito(`Rol «${rol.nombre}» creado correctamente.`)
      onCreado(rol)
    } catch (error) {
      if (actual.signal.aborted || isAbortError(error)) return
      if (error instanceof ApiException) {
        setApiError(error)
        setErrores(error.errors ?? {})
        setErrorGeneral(error.detail)
      } else {
        setErrorGeneral('No se pudo crear el rol.')
      }
    } finally {
      enviando.current = false
      if (!actual.signal.aborted) setPending(false)
    }
  }

  return { nombre, setNombre, permisoIds, setPermisoIds, errores, errorGeneral, apiError, exito, pending, formRef, firstField, enviar, reiniciar }
}

export function CrearRolForm({ onCreado }: { onCreado: () => void }) {
  const { nombre, setNombre, permisoIds, setPermisoIds, errores, errorGeneral, exito, pending, formRef, firstField, enviar } = useCrearRol(() => onCreado())
  return (
    <form ref={formRef} onSubmit={(e) => void enviar(e)} noValidate>
      <h2>Crear rol</h2>
      <TextField
        ref={firstField}
        label="Nombre del rol"
        name="nombre"
        value={nombre}
        onChange={(e) => setNombre(e.target.value)}
        errors={errores.nombre ?? []}
        disabled={pending}
        required
        autoComplete="off"
      />
      <PermisosSelector
        seleccionados={permisoIds}
        onChange={setPermisoIds}
        disabled={pending}
        errors={errores.permiso_ids ?? []}
      />
      {errorGeneral && <ErrorMessage>{errorGeneral}</ErrorMessage>}
      {exito && <p role="status">{exito}</p>}
      <Button type="submit" pending={pending} pendingLabel="Guardando…">Crear rol</Button>
    </form>
  )
}

export function CrearRolModal({ open, onClose, onCreado }: { open: boolean; onClose: () => void; onCreado: (rol: Rol) => void }) {
  const { nombre, setNombre, permisoIds, setPermisoIds, errores, errorGeneral, apiError, pending, firstField, enviar, reiniciar } = useCrearRol((rol) => { onCreado(rol); onClose() })
  return (
    <FormModal
      open={open}
      title="Crear rol"
      description="Define el nombre del rol y marca los permisos delegables que tendrá."
      actionText="Crear rol"
      pendingText="Guardando…"
      pending={pending}
      error={apiError}
      initialFocusRef={firstField}
      onSubmit={(e) => void enviar(e)}
      onClose={() => { if (!pending) { reiniciar(); onClose() } }}
    >
      <TextField
        ref={firstField}
        label="Nombre del rol"
        name="nombre"
        value={nombre}
        onChange={(e) => setNombre(e.target.value)}
        errors={errores.nombre ?? []}
        disabled={pending}
        required
        autoComplete="off"
      />
      <PermisosSelector
        seleccionados={permisoIds}
        onChange={setPermisoIds}
        disabled={pending}
        errors={errores.permiso_ids ?? []}
      />
      {errorGeneral && !apiError && <ErrorMessage>{errorGeneral}</ErrorMessage>}
    </FormModal>
  )
}