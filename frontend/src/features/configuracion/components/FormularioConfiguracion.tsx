import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useSesion } from '../../../app/providers/SessionContext'
import { EnlaceModulo } from '../../../app/routes/EnlaceModulo'
import { ApiException, isAbortError } from '../../../api/errors'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { ErrorMessage } from '../../../components/feedback/Feedback'
import { Button } from '../../../components/ui/Button'
import { TextField } from '../../../components/ui/TextField'
import { actualizarConfiguracionProductos } from '../api'
import {
  CAPACIDADES, CODIGOS_CAPACIDAD, DIMENSIONES, alternarUnidad, aplicarCambios, construirCambios, crearBorrador,
  describirCambios, hayCambios, validarBorrador,
} from '../capacidades'
import type { BorradorConfiguracion, ModuloCatalogo } from '../capacidades'
import { notificarConfiguracionActualizada } from '../eventos'
import type { ActualizarConfiguracionProductosSolicitud, ConfiguracionProductos, DimensionUnidad } from '../types'
import { TransicionLotesAviso } from './TransicionLotesAviso'

const CAMPOS_CONOCIDOS = new Set<string>(['unidades_habilitadas', 'dias_alerta_vencimiento', ...CODIGOS_CAPACIDAD])
const NOMBRES_MODULO: Record<ModuloCatalogo, string> = {
  categorias: 'Categorías', productos: 'Productos', existencias: 'Existencias', marcas: 'Marcas', fabricantes: 'Fabricantes',
}

interface Props {
  configuracion: ConfiguracionProductos
  puedeEditar: boolean
  // Cambios que el usuario intentó guardar sobre una versión anterior (409).
  pendientes: ActualizarConfiguracionProductosSolicitud | null
  onGuardada: (configuracion: ConfiguracionProductos) => void
  onConflicto: (cambios: ActualizarConfiguracionProductosSolicitud) => void
  onDescartarPendientes: () => void
}

export function FormularioConfiguracion({ configuracion, puedeEditar, pendientes, onGuardada, onConflicto, onDescartarPendientes }: Props) {
  const { store } = useSesion()
  const [borrador, setBorrador] = useState<BorradorConfiguracion>(() => crearBorrador(configuracion))
  const [errores, setErrores] = useState<Record<string, string[]>>({})
  const [error, setError] = useState<ApiException | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const bloqueo = useRef(false)
  const local = useRef<AbortController | null>(null)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => () => local.current?.abort(), [])
  useEffect(() => { form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus() }, [errores])

  const cambios = construirCambios(configuracion, borrador)
  const modificado = hayCambios(cambios)
  const generales = Object.entries(errores).filter(([campo]) => !CAMPOS_CONOCIDOS.has(campo)).flatMap(([, mensajes]) => mensajes)

  function editar(siguiente: BorradorConfiguracion) {
    setBorrador(siguiente); setAviso(null); setError(null)
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (bloqueo.current || !puedeEditar) return
    const locales = validarBorrador(borrador)
    if (Object.keys(locales).length) { setErrores(locales); setError(null); return }
    const solicitud = construirCambios(configuracion, borrador)
    if (!hayCambios(solicitud)) { setErrores({}); setAviso('No hay cambios para guardar.'); return }
    bloqueo.current = true
    const controller = new AbortController()
    local.current = controller
    setPending(true); setError(null); setAviso(null)
    try {
      const guardada = await store.enContexto(({ negocioId, signal }) => {
        if (negocioId !== configuracion.negocio_id) throw new DOMException('El contexto cambió.', 'AbortError')
        return actualizarConfiguracionProductos(negocioId, solicitud, { signal: AbortSignal.any([signal, controller.signal]) })
      })
      if (controller.signal.aborted) return
      notificarConfiguracionActualizada(guardada)
      onGuardada(guardada)
    } catch (e) {
      if (controller.signal.aborted || isAbortError(e)) return
      const fallo = e instanceof ApiException ? e : new ApiException('unknown_error', 'No se pudo guardar la configuración.')
      if (fallo.code === 'conflict') { onConflicto(solicitud); return }
      // El borrador no se toca: el usuario corrige sobre lo que escribió.
      setErrores(fallo.errors)
      setError(fallo)
    } finally {
      bloqueo.current = false
      if (!controller.signal.aborted) setPending(false)
    }
  }

  const porDimension = new Map<DimensionUnidad, ConfiguracionProductos['unidades_disponibles']>()
  for (const unidad of configuracion.unidades_disponibles) porDimension.set(unidad.dimension, [...(porDimension.get(unidad.dimension) ?? []), unidad])

  return <form ref={form} className="configuracion-form" aria-label="Configuración de productos" onSubmit={(e) => { void guardar(e) }} noValidate>
    {!puedeEditar && <p className="configuracion-lectura" role="note">Consulta de solo lectura: modificar la configuración requiere el permiso <code>editar_configuracion_productos</code>.</p>}
    {pendientes && <div className="configuracion-conflicto" role="alert">
      <p><strong>Otra persona guardó una versión más reciente.</strong> Se cargó la configuración actual (versión {configuracion.version}) para que la revises. Tus cambios no se guardaron:</p>
      <ul>{describirCambios(configuracion, pendientes).map((linea) => <li key={linea}>{linea}</li>)}</ul>
      {puedeEditar && <Button onClick={() => { editar(aplicarCambios(configuracion, borrador, pendientes)); setErrores({}); onDescartarPendientes() }}>Volver a aplicar mis cambios</Button>}
      <Button onClick={onDescartarPendientes}>Descartar mis cambios</Button>
    </div>}
    {error && error.code !== 'validation_error' && <ApiFeedback error={error} />}
    {error?.code === 'validation_error' && <ErrorMessage><p>No se guardó la configuración. Revisa los campos indicados; tus selecciones se conservan.</p>
      {generales.length > 0 && <ul>{generales.map((m) => <li key={m}>{m}</li>)}</ul>}</ErrorMessage>}
    {aviso && <p role="status">{aviso}</p>}

    <fieldset disabled={!puedeEditar || pending} className="configuracion-bloque" aria-invalid={errores.unidades_habilitadas ? true : undefined} aria-describedby={errores.unidades_habilitadas ? 'errores-unidades' : 'ayuda-unidades'}>
      <legend>Unidades habilitadas</legend>
      <p id="ayuda-unidades" className="configuracion-ayuda">Catálogo cerrado. Las unidades que usa algún producto, incluso inactivo, no pueden retirarse porque interpretan su stock e historial. Las conversiones solo se aplican dentro de una misma dimensión.</p>
      <div className="configuracion-dimensiones">
        {[...porDimension].map(([dimension, unidades]) => <fieldset key={dimension} className="configuracion-dimension">
          <legend>{DIMENSIONES[dimension]}</legend>
          {unidades.map((u) => <label key={u.codigo} className="configuracion-check">
            <input type="checkbox" name={'unidad-' + u.codigo} checked={borrador.unidades_habilitadas.includes(u.codigo)}
              onChange={() => editar({ ...borrador, unidades_habilitadas: alternarUnidad(configuracion, borrador.unidades_habilitadas, u.codigo) })} />
            <span>{u.nombre} <small>({u.codigo})</small></span>
          </label>)}
        </fieldset>)}
      </div>
      {errores.unidades_habilitadas && <ul className="field-errors" id="errores-unidades">{errores.unidades_habilitadas.map((m) => <li key={m}>{m}</li>)}</ul>}
    </fieldset>

    <fieldset disabled={!puedeEditar || pending} className="configuracion-bloque">
      <legend>Capacidades del catálogo</legend>
      <p className="configuracion-ayuda">Todas empiezan deshabilitadas. Habilitar una capacidad permite usarla, no obliga a todos los productos a completarla. Deshabilitarla oculta nuevas capturas y conserva los datos e historial existentes.</p>
      <ul className="configuracion-capacidades">
        {CAPACIDADES.map((capacidad) => {
          const id = 'capacidad-' + capacidad.codigo
          const mensajes = errores[capacidad.codigo] ?? []
          const dependenciaPendiente = capacidad.requiere && borrador[capacidad.codigo] && !borrador[capacidad.requiere]
          const desactivando = configuracion[capacidad.codigo] && !borrador[capacidad.codigo]
          const requerida = CAPACIDADES.find((c) => c.codigo === capacidad.requiere)
          const describedby = [id + '-desc', mensajes.length ? id + '-errores' : ''].filter(Boolean).join(' ')
          return <li key={capacidad.codigo} className="configuracion-capacidad">
            <label className="configuracion-check">
              <input type="checkbox" id={id} name={id} checked={borrador[capacidad.codigo]} aria-invalid={mensajes.length ? true : undefined} aria-describedby={describedby}
                onChange={(e) => editar({ ...borrador, [capacidad.codigo]: e.target.checked })} />
              <strong>{capacidad.nombre}</strong>
            </label>
            <div id={id + '-desc'} className="configuracion-ayuda">
              <p>{capacidad.descripcion}</p>
              {requerida && <p>Depende de: <strong>{requerida.nombre}</strong>.</p>}
              {dependenciaPendiente && requerida && <p className="configuracion-dependencia">Habilita también {requerida.nombre} para poder guardar.</p>}
              {desactivando && (capacidad.codigo === 'lotes' || capacidad.codigo === 'vencimientos'
                ? <p className="configuracion-dependencia">Si algún producto conserva este control, el servidor rechazará el cambio e indicará el procedimiento. No se convierten cantidades.</p>
                : <p className="configuracion-dependencia">Se ocultarán las nuevas capturas; los datos ya registrados se conservan y siguen legibles.</p>)}
              {configuracion[capacidad.codigo] && capacidad.administracion && <p><EnlaceModulo modulo={capacidad.administracion}>Administrar en {NOMBRES_MODULO[capacidad.administracion]}</EnlaceModulo></p>}
            </div>
            {mensajes.length > 0 && <ul className="field-errors" id={id + '-errores'}>{mensajes.map((m) => <li key={m}>{m}</li>)}</ul>}
          </li>
        })}
      </ul>
      <TextField label="Días de alerta antes del vencimiento" name="dias_alerta_vencimiento" inputMode="numeric" autoComplete="off"
        hint={borrador.vencimientos ? 'Entero entre 0 y 365. Los lotes que vencen dentro de este plazo se marcan como próximos.' : 'Solo se aplica cuando vencimientos está habilitado; el valor se conserva.'}
        value={borrador.dias_alerta_vencimiento} errors={errores.dias_alerta_vencimiento}
        onChange={(e) => editar({ ...borrador, dias_alerta_vencimiento: e.target.value })} />
    </fieldset>

    {(borrador.lotes || configuracion.lotes) && <TransicionLotesAviso guardado={configuracion.lotes} />}

    {puedeEditar && <div className="configuracion-acciones">
      <Button type="submit" pending={pending} disabled={!modificado}>Guardar configuración</Button>
      <Button disabled={!modificado || pending} onClick={() => { editar(crearBorrador(configuracion)); setErrores({}) }}>Descartar cambios</Button>
      {modificado && <span className="configuracion-ayuda" role="status">Cambios sin guardar: {describirCambios(configuracion, cambios).length}</span>}
    </div>}
  </form>
}
