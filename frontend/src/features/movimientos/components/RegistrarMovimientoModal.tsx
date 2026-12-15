import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, RefObject } from 'react'
import { ApiException, isAbortError } from '../../../api/errors'
import { crearOperacionInventario } from '../../../api/operacionInventario'
import { useSesion } from '../../../app/providers/SessionContext'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { ApiFeedback } from '../../../components/feedback/ApiFeedback'
import { Loading } from '../../../components/feedback/Feedback'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import { SelectField } from '../../../components/ui/SelectField'
import { TextField } from '../../../components/ui/TextField'
import {
  aEnteroEscalado, compararDecimales, convertirCantidadBase, normalizarDecimal, sumarDecimales,
} from '../../../lib/decimales'
import { listarProductosOpciones } from '../../productos/api'
import type { ProductoOpcion } from '../../productos/types'
import type { LoteEntradaSolicitud, LoteSalidaSolicitud } from '../../existencias/lotes'
import { registrarMovimiento } from '../api'
import type { Movimiento, RegistrarMovimientoSolicitud } from '../types'
import { DistribucionLotesMovimiento } from './DistribucionLotes'
import type { FilaLoteMovimiento } from './DistribucionLotes'
import { opcionesCantidad, useConfiguracionInventario, useContextoProducto } from './inventarioF4'

type TipoRegistro = 'entrada' | 'salida'
type Campos = { producto_id: string; modo_cantidad: string; cantidad: string; motivo: string }
type Errores = Record<string, string[]>
type EntradaOperacion = Omit<RegistrarMovimientoSolicitud, 'clave_operacion'>

interface Props {
  tipo: TipoRegistro
  negocioId: number | null
  onRegistrado: (movimiento: Movimiento) => void
  onClose: () => void
}

const CAMPOS: (keyof Campos)[] = ['producto_id', 'modo_cantidad', 'cantidad', 'motivo']
const OPCIONES = { escala: 3, precision: 14, campo: 'cantidad' } as const
const REINTENTABLES = ['network_error', 'csrf_failed']

// La opción es paginada en el servidor; se acumula por página sin seguir URLs `next`.
async function cargarOpciones(negocioId: number | null, signal: AbortSignal): Promise<ProductoOpcion[]> {
  if (negocioId === null) return []
  const opciones: ProductoOpcion[] = []
  for (let page = 1; page <= 100; page++) {
    signal.throwIfAborted()
    const respuesta = await listarProductosOpciones(negocioId, { page, signal })
    opciones.push(...respuesta.results)
    if (!respuesta.next) return opciones
  }
  throw new ApiException('unknown_error', 'No se pudieron cargar todas las opciones de producto.', {}, 0)
}

function mapearErroresLotes(errores: Errores, mapa: number[]): Errores {
  const salida: Errores = {}
  for (const [campo, mensajes] of Object.entries(errores)) {
    const coincidencia = /^lotes\.(\d+)\.(.+)$/.exec(campo)
    if (!coincidencia) {
      salida[campo] = mensajes
      continue
    }
    const key = mapa[Number(coincidencia[1])]
    salida[key === undefined ? campo : `lote_${key}_${coincidencia[2]}`] = mensajes
  }
  return salida
}

export function RegistrarMovimientoModal({ tipo, negocioId, onRegistrado, onClose }: Props) {
  const { store } = useSesion()
  const [campos, setCampos] = useState<Campos>({ producto_id: '', modo_cantidad: 'base', cantidad: '', motivo: '' })
  const [filasLotes, setFilasLotes] = useState<FilaLoteMovimiento[]>([])
  const [errores, setErrores] = useState<Errores>({})
  const [error, setError] = useState<ApiException | null>(null)
  const [reintentable, setReintentable] = useState(false)
  const [conflicto, setConflicto] = useState(false)
  const [pending, setPending] = useState(false)
  const [solicitud, setSolicitud] = useState<RegistrarMovimientoSolicitud | null>(null)
  const enviando = useRef(false)
  const operacion = useRef(crearOperacionInventario<EntradaOperacion>())
  const siguienteFila = useRef(1)
  const mapaEnvios = useRef<number[]>([])
  // Los controles compartidos no exponen `ref` en sus tipos; se localizan por id.
  const productoRef = useMemo<RefObject<HTMLElement | null>>(() => ({
    get current() { return document.getElementById('producto_id') },
  }), [])

  const cargar = useCallback(({ signal }: ContextoConsulta) => cargarOpciones(negocioId, signal), [negocioId])
  const consulta = useConsultaContexto(cargar)
  const opciones = useMemo(
    () => (consulta.data ?? []).filter((opcion) => opcion.negocio_id === negocioId),
    [consulta.data, negocioId],
  )
  const producto = opciones.find((opcion) => String(opcion.id) === campos.producto_id)
  const productoId = producto?.id ?? null

  const configConsulta = useConfiguracionInventario()
  const config = configConsulta.config
  const contextoConsulta = useContextoProducto(negocioId, configConsulta.pending ? null : productoId, config)
  const contexto = contextoConsulta.contexto
  const productoOperativo = contexto?.operacion ?? null
  const lotes = useMemo(() => contexto?.lotes ?? [], [contexto])
  const controlLotes = productoOperativo?.control_lotes === true
  const controlVencimiento = productoOperativo?.control_vencimiento === true
  const saldo = contexto?.saldo ?? null
  const unidadBase = productoOperativo?.unidad ?? producto?.unidad
  const opcionesCantidadActuales = useMemo(
    () => opcionesCantidad(config, productoOperativo, unidadBase ?? 'unidad'),
    [config, productoOperativo, unidadBase],
  )
  const seleccion = opcionesCantidadActuales.find((opcion) => opcion.valor === campos.modo_cantidad)
  const mostrarSelector = producto && (config !== null || campos.modo_cantidad !== 'base')

  const equivalencia = useMemo(() => {
    if (!seleccion || seleccion.valor === 'base') return null
    const texto = campos.cantidad.trim()
    if (!texto) return null
    try {
      return convertirCantidadBase(texto, seleccion.factor, { ...OPCIONES, unidad: unidadBase })
    } catch {
      return null
    }
  }, [unidadBase, campos.cantidad, seleccion])

  const totalDistribuido = useMemo(() => {
    try {
      const valores = filasLotes.map((fila) => fila.cantidad.trim()).filter(Boolean)
      if (!valores.length) return '0.000'
      const normalizados = valores.map((valor) => normalizarDecimal(valor, { ...OPCIONES, unidad: unidadBase }))
      return sumarDecimales(normalizados, OPCIONES)
    } catch {
      return '—'
    }
  }, [filasLotes, unidadBase])

  const firmaLotes = lotes.map((lote) => lote.id).join(',')
  const conservarLotes = configConsulta.pending || contextoConsulta.pending || !!configConsulta.error || !!contextoConsulta.error
  const esperandoDatos = configConsulta.pending || !!configConsulta.error
    || (config !== null && (contextoConsulta.pending || !!contextoConsulta.error))

  function crearFila(modo: FilaLoteMovimiento['modo']): FilaLoteMovimiento {
    const key = siguienteFila.current++
    return { key, modo, loteId: '', codigo: '', fechaVencimiento: '', cantidad: '' }
  }

  useEffect(() => {
    if (productoId === null) {
      setFilasLotes((actuales) => (actuales.length ? [] : actuales))
      return
    }
    if (!controlLotes) {
      // Durante una recarga la configuración/contexto aún no están disponibles;
      // no se descartan las filas escritas por el usuario.
      if (!conservarLotes) setFilasLotes((actuales) => (actuales.length ? [] : actuales))
      return
    }
    setFilasLotes((actuales) => {
      if (actuales.length) return actuales
      // La salida solo puede consumir lotes existentes.
      return [crearFila(tipo === 'entrada' && lotes.length === 0 ? 'nuevo' : 'existente')]
    })
    // La firma evita reiniciar filas por cambios de identidad del contexto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlLotes, productoId, firmaLotes, conservarLotes])

  function enfocar(campo?: string) {
    if (campo) document.getElementById(campo)?.focus()
  }

  function limpiarEstado() {
    setError(null)
    setErrores({})
    setReintentable(false)
    setConflicto(false)
    setSolicitud(null)
    mapaEnvios.current = []
  }

  function cambiarProducto(valor: string) {
    if (valor === campos.producto_id) return
    operacion.current.nueva()
    // Conserva cantidad y motivo como el flujo F2; la presentación/unidad de
    // operación sí depende del producto y vuelve a la unidad base.
    setCampos((actual) => ({ ...actual, producto_id: valor, modo_cantidad: 'base' }))
    setFilasLotes([])
    limpiarEstado()
  }

  function cambiarCantidad(valor: string) {
    setCampos((actual) => ({ ...actual, cantidad: valor }))
  }

  function cambiarModoCantidad(valor: string) {
    setCampos((actual) => ({ ...actual, modo_cantidad: valor }))
  }

  function cambiarFila(key: number, cambios: Partial<FilaLoteMovimiento>) {
    setFilasLotes((actuales) => actuales.map((fila) => (fila.key === key ? { ...fila, ...cambios } : fila)))
  }

  function agregarFila(modo: FilaLoteMovimiento['modo']) {
    setFilasLotes((actuales) => [...actuales, crearFila(modo)])
  }

  function quitarFila(key: number) {
    setFilasLotes((actuales) => actuales.filter((fila) => fila.key !== key))
  }

  function validar(): { solicitud?: RegistrarMovimientoSolicitud; errores: Errores; campo?: string; mapa: number[] } {
    const locales: Errores = {}
    const mapa: number[] = []
    if (!producto || producto.negocio_id !== negocioId) {
      locales.producto_id = ['Selecciona un producto activo del negocio activo.']
    }
    const opcion = seleccion
    if (!opcion) locales.modo_cantidad = ['La presentación o unidad ya no está disponible. Elige cómo registrar la cantidad.']
    let cantidad = ''
    let cantidadBase = ''
    const texto = campos.cantidad.trim()
    if (!texto) locales.cantidad = ['La cantidad es requerida.']
    else if (opcion) {
      try {
        if (!config) {
          const reglas = { ...OPCIONES, unidad: unidadBase }
          cantidad = normalizarDecimal(texto, reglas)
          if (aEnteroEscalado(cantidad, reglas) <= 0n) locales.cantidad = ['La cantidad debe ser mayor que cero.']
          cantidadBase = cantidad
        } else {
          const esBase = opcion.valor === 'base'
          const reglas = { ...OPCIONES, unidad: esBase ? unidadBase : undefined }
          cantidad = normalizarDecimal(texto, reglas)
          if (aEnteroEscalado(cantidad, reglas) <= 0n) {
            locales.cantidad = ['La cantidad debe ser mayor que cero.']
          } else {
            cantidadBase = esBase ? cantidad : convertirCantidadBase(cantidad, opcion.factor, { ...OPCIONES, unidad: unidadBase })
          }
        }
      } catch (cause) {
        locales.cantidad = cause instanceof ApiException ? cause.errors.cantidad ?? [cause.detail] : ['La cantidad no es válida.']
      }
    }
    const motivo = campos.motivo.trim()
    if (!motivo) locales.motivo = ['El motivo es requerido.']
    else if (motivo.length > 255) locales.motivo = ['El motivo no puede superar 255 caracteres.']

    let lotesPayload: (LoteEntradaSolicitud | LoteSalidaSolicitud)[] | null = null
    if (config && productoOperativo && controlLotes && opcion) {
      if (filasLotes.length === 0) {
        locales.lotes = ['Agrega al menos un lote para distribuir la cantidad base.']
      } else {
        lotesPayload = []
        const cantidades: string[] = []
        for (const fila of filasLotes) {
          const prefijo = `lote_${fila.key}_`
          const valor = fila.cantidad.trim()
          if (!valor) {
            locales[prefijo + 'cantidad'] = ['La cantidad del lote es requerida.']
            continue
          }
          let cantidadLote: string
          try {
            const reglas = { ...OPCIONES, unidad: unidadBase }
            cantidadLote = normalizarDecimal(valor, reglas)
            if (aEnteroEscalado(cantidadLote, reglas) <= 0n) {
              locales[prefijo + 'cantidad'] = ['La cantidad del lote debe ser mayor que cero.']
              continue
            }
          } catch (cause) {
            locales[prefijo + 'cantidad'] = cause instanceof ApiException
              ? cause.errors.cantidad ?? [cause.detail] : ['La cantidad del lote no es válida.']
            continue
          }
          if (fila.modo === 'existente') {
            const loteId = Number(fila.loteId)
            const lote = lotes.find((item) => item.id === loteId)
            if (!Number.isSafeInteger(loteId) || !lote) {
              locales[prefijo + 'lote_id'] = ['Selecciona un lote existente.']
              continue
            }
            if (filasLotes.some((otra) => otra.key !== fila.key && otra.modo === 'existente' && otra.loteId === fila.loteId)) {
              locales[prefijo + 'lote_id'] = ['No repitas el mismo lote.']
              continue
            }
            if (tipo === 'salida' && compararDecimales(cantidadLote, lote.cantidad, OPCIONES) > 0) {
              locales[prefijo + 'cantidad'] = ['La cantidad supera el saldo del lote.']
              continue
            }
            lotesPayload.push({ lote_id: loteId, cantidad: cantidadLote })
          } else {
            if (tipo === 'salida') {
              locales[prefijo + 'lote_id'] = ['La salida solo usa lotes existentes.']
              continue
            }
            const codigo = fila.codigo.trim()
            if (!codigo) {
              locales[prefijo + 'codigo'] = ['El código del lote es requerido.']
              continue
            }
            if (codigo.length > 100) {
              locales[prefijo + 'codigo'] = ['El código no puede superar 100 caracteres.']
              continue
            }
            if (controlVencimiento && !fila.fechaVencimiento) {
              locales[prefijo + 'fecha_vencimiento'] = ['La fecha de vencimiento es requerida.']
              continue
            }
            if (filasLotes.some((otra) => otra.key !== fila.key && otra.modo === 'nuevo'
              && otra.codigo.trim().toLowerCase() === codigo.toLowerCase())) {
              locales[prefijo + 'codigo'] = ['No repitas el código del lote.']
              continue
            }
            lotesPayload.push({ codigo, fecha_vencimiento: config.vencimientos ? fila.fechaVencimiento || null : null, cantidad: cantidadLote })
          }
          cantidades.push(cantidadLote)
          mapa.push(fila.key)
        }
        if (!locales.cantidad && !Object.keys(locales).some((clave) => clave.startsWith('lote_'))) {
          try {
            const suma = sumarDecimales(cantidades, OPCIONES)
            if (compararDecimales(suma, cantidadBase, OPCIONES) !== 0) {
              locales.lotes = [`La suma de los lotes (${suma}) debe coincidir con la cantidad base (${cantidadBase}).`]
            }
          } catch (cause) {
            locales.lotes = [cause instanceof ApiException ? cause.detail : 'La distribución por lote no es válida.']
          }
        }
      }
    }

    const campo = Object.keys(locales)[0]
    if (campo) return { errores: locales, campo, mapa }
    const base: EntradaOperacion = {
      producto_id: producto!.id, tipo, cantidad, motivo,
    }
    if (productoOperativo && opcion) {
      base.configuracion_version_esperada = productoOperativo.configuracion_version
      base.unidad_esperada = productoOperativo.unidad
      base.version_esperada = productoOperativo.existencia.version
      if (opcion.presentacionId !== undefined) {
        base.presentacion_id = opcion.presentacionId
        base.factor_esperado = opcion.factor
      } else if (opcion.unidadOperacion !== undefined) {
        base.unidad_operacion = opcion.unidadOperacion
      }
      if (controlLotes && lotesPayload) base.lotes = lotesPayload
    }
    return { errores: {}, mapa, solicitud: operacion.current.preparar(base) }
  }

  async function enviar(payload: RegistrarMovimientoSolicitud, mapa: number[]) {
    if (enviando.current || negocioId === null) return
    setSolicitud(payload)
    mapaEnvios.current = mapa
    enviando.current = true
    setPending(true)
    try {
      const movimiento = await store.enContexto(({ signal }) => registrarMovimiento(negocioId, payload, { signal }))
      onRegistrado(movimiento)
    } catch (cause) {
      if (isAbortError(cause)) return
      const apiError = cause instanceof ApiException ? cause : new ApiException('unknown_error', 'No se pudo registrar el movimiento.')
      const mapeados = mapearErroresLotes(apiError.errors, mapa)
      setError(apiError)
      setErrores(mapeados)
      setReintentable(REINTENTABLES.includes(apiError.code))
      setConflicto(apiError.code === 'conflict')
      const campo = Object.keys(mapeados).find((nombre) => CAMPOS.includes(nombre as keyof Campos) || document.getElementById(nombre))
      if (campo) requestAnimationFrame(() => enfocar(campo))
    } finally {
      enviando.current = false
      setPending(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (enviando.current) return
    if (conflicto) {
      document.getElementById('actualizar-datos')?.focus()
      return
    }
    if (esperandoDatos) return
    const resultado = validar()
    setErrores(resultado.errores)
    setError(null)
    setReintentable(false)
    setConflicto(false)
    if (!resultado.solicitud) {
      enfocar(resultado.campo)
      return
    }
    await enviar(resultado.solicitud, resultado.mapa)
  }

  function reintentar() {
    if (solicitud) void enviar(solicitud, mapaEnvios.current)
  }

  function actualizarDatos() {
    limpiarEstado()
    operacion.current.nueva()
    recargarContexto()
  }

  function recargarContexto() {
    configConsulta.recargar()
    if (config) contextoConsulta.reintentar()
  }

  return <FormModal
    open
    title={tipo === 'entrada' ? 'Registrar entrada' : 'Registrar salida'}
    description="El tipo de movimiento se fija con la acción elegida; la cantidad es positiva."
    pending={pending}
    submitDisabled={esperandoDatos}
    actionText="Registrar"
    pendingText="Registrando…"
    onSubmit={submit}
    onClose={() => { if (!pending) onClose() }}
    initialFocusRef={productoRef}
  >
    {consulta.pending && <Loading>Cargando productos activos…</Loading>}
    {consulta.error && <ApiFeedback error={consulta.error} onRetry={consulta.reintentar} />}
    <SelectField id="producto_id" name="producto_id" label="Producto" value={campos.producto_id}
      errors={errores.producto_id} onChange={(event) => cambiarProducto(event.target.value)}>
      <option value="">Selecciona un producto</option>
      {opciones.map((opcion) => <option key={opcion.id} value={opcion.id}>{opcion.sku} — {opcion.nombre}</option>)}
    </SelectField>

    {configConsulta.error && <ApiFeedback error={configConsulta.error} onRetry={configConsulta.recargar} />}
    {producto && configConsulta.pending && <Loading>Cargando configuración de productos…</Loading>}

    {mostrarSelector && <>
      {contextoConsulta.pending && <Loading>Cargando saldo, presentaciones y lotes…</Loading>}
      {contextoConsulta.error && <ApiFeedback error={contextoConsulta.error} onRetry={recargarContexto} />}
      {saldo && <p className="feedback" role="note">
        Saldo actual: {saldo.cantidad} {unidadBase}. Versión: {saldo.version}.
        {saldo.vendible !== undefined && <> Vendible: {saldo.vendible} {unidadBase}.</>}
      </p>}
      <SelectField id="modo_cantidad" name="modo_cantidad" label="Cantidad en" value={seleccion?.valor ?? ''}
        errors={errores.modo_cantidad} onChange={(event) => cambiarModoCantidad(event.target.value)}>
        {!seleccion && <option value="" disabled>Vuelve a elegir la presentación o unidad</option>}
        {opcionesCantidadActuales.map((opcion) => <option key={opcion.valor} value={opcion.valor}>{opcion.etiqueta}</option>)}
      </SelectField>
      <TextField id="cantidad" name="cantidad" label="Cantidad" inputMode="decimal" value={campos.cantidad}
        hint={!seleccion ? 'Confirma la presentación o unidad antes de registrar.' : seleccion.valor === 'base'
          ? `Unidad base: ${unidadBase}.`
          : equivalencia
            ? `Equivale a ${equivalencia} ${unidadBase} base.`
            : `Se convertirá a ${unidadBase} base antes de confirmar.`}
        errors={errores.cantidad} onChange={(event) => cambiarCantidad(event.target.value)} />
      {config && productoOperativo && controlLotes && <DistribucionLotesMovimiento
        tipo={tipo}
        filas={filasLotes}
        lotes={lotes}
        unidad={productoOperativo.unidad}
        controlVencimiento={controlVencimiento}
        permitirVencimiento={config.vencimientos}
        errores={errores}
        resumen={`Total distribuido: ${totalDistribuido} ${unidadBase} base de ${equivalencia ?? (seleccion?.valor === 'base' ? (campos.cantidad.trim() || '—') : '—')} ${unidadBase} base.`}
        onCambiar={cambiarFila}
        onAgregarExistente={() => agregarFila('existente')}
        onAgregarNuevo={tipo === 'entrada' ? () => agregarFila('nuevo') : undefined}
        onQuitar={quitarFila}
      />}
    </>}

    {!mostrarSelector && <TextField id="cantidad" name="cantidad" label="Cantidad" inputMode="decimal" value={campos.cantidad}
      hint={producto ? `Unidad: ${producto.unidad}` : 'Selecciona un producto para ver su unidad.'}
      errors={errores.cantidad} onChange={(event) => cambiarCantidad(event.target.value)} />}

    <TextField id="motivo" name="motivo" label="Motivo" value={campos.motivo}
      errors={errores.motivo} onChange={(event) => setCampos({ ...campos, motivo: event.target.value })} />
    {error && <>
      <ApiFeedback error={error} onRetry={reintentable ? reintentar : undefined} />
      {conflicto && <p role="note">La operación no se confirmó. Los datos se conservan; actualiza los datos y envía de nuevo para generar una nueva clave.</p>}
      {reintentable && <p role="note">La clave y los datos se conservan; el reenvío es manual.</p>}
    </>}
    {conflicto && <Button id="actualizar-datos" type="button" onClick={actualizarDatos}
      pending={consulta.pending || (config !== null && contextoConsulta.pending)}
      pendingLabel="Actualizando…">Actualizar datos</Button>}
  </FormModal>
}
