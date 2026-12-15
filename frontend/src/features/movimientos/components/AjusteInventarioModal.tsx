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
  aEnteroEscalado, compararDecimales, normalizarDecimal, sumarDecimales,
} from '../../../lib/decimales'
import { listarProductosOpciones } from '../../productos/api'
import type { ProductoOpcion } from '../../productos/types'
import type { LoteAjusteSolicitud } from '../../existencias/lotes'
import { registrarAjuste } from '../api'
import type { Movimiento, RegistrarAjusteSolicitud } from '../types'
import { ObjetivosLotesAjuste } from './DistribucionLotes'
import type { FilaLoteAjuste } from './DistribucionLotes'
import { useConfiguracionInventario, useContextoProducto } from './inventarioF4'

type Campos = { producto_id: string; stock_objetivo: string; motivo: string }
type Errores = Record<string, string[]>
type EntradaAjuste = Omit<RegistrarAjusteSolicitud, 'clave_operacion'>

interface Props {
  negocioId: number | null
  onAjustado: (movimiento: Movimiento) => void
  onClose: () => void
}

const CAMPOS: (keyof Campos)[] = ['producto_id', 'stock_objetivo', 'motivo']
const OPCIONES = { escala: 3, precision: 14, campo: 'stock_objetivo' } as const
const REINTENTABLES = ['network_error', 'csrf_failed']

function objetivoTrasRecarga(fila: FilaLoteAjuste | undefined, cantidadActual: string): string {
  if (!fila) return cantidadActual
  try {
    if (compararDecimales(fila.stockObjetivo.trim(), fila.cantidadActual, OPCIONES) === 0) return cantidadActual
  } catch {
    // Conserva incluso un objetivo incompleto para que se pueda corregir.
  }
  return fila.stockObjetivo
}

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

export function AjusteInventarioModal({ negocioId, onAjustado, onClose }: Props) {
  const { store, revision } = useSesion()
  const [campos, setCampos] = useState<Campos>({ producto_id: '', stock_objetivo: '', motivo: '' })
  const [filasLotes, setFilasLotes] = useState<FilaLoteAjuste[]>([])
  const [errores, setErrores] = useState<Errores>({})
  const [error, setError] = useState<ApiException | null>(null)
  const [reintentable, setReintentable] = useState(false)
  const [conflicto, setConflicto] = useState(false)
  const [pending, setPending] = useState(false)
  const [solicitud, setSolicitud] = useState<RegistrarAjusteSolicitud | null>(null)
  const enviando = useRef(false)
  const operacion = useRef(crearOperacionInventario<EntradaAjuste>())
  const contexto = useRef<string | null>(null)
  const siguienteFila = useRef(1)
  const mapaEnvios = useRef<number[]>([])
  // Los controles compartidos no exponen `ref` en sus tipos; se localizan por id.
  const productoRef = useMemo<RefObject<HTMLElement | null>>(() => ({
    get current() { return document.getElementById('producto_id') },
  }), [])

  // Un cambio de negocio o revisión descarta la operación y cualquier versión anterior.
  useEffect(() => {
    const actual = negocioId === null ? 'sin-negocio:' + revision : negocioId + ':' + revision
    if (contexto.current === actual) return
    if (contexto.current === null) { contexto.current = actual; return }
    contexto.current = actual
    operacion.current.nueva()
    setCampos((valor) => ({ ...valor, producto_id: '', stock_objetivo: '' }))
    setFilasLotes([])
    setSolicitud(null)
    setError(null)
    setErrores({})
    setReintentable(false)
    setConflicto(false)
  }, [negocioId, revision])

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
  // El ajuste F2 siempre necesita el saldo; se consulta aunque la configuración F4 no exista.
  const contextoConsulta = useContextoProducto(negocioId, configConsulta.pending ? null : productoId, config, true)
  const contextoProducto = contextoConsulta.contexto
  const productoOperativo = contextoProducto?.operacion ?? null
  const saldo = contextoProducto?.saldo ?? null
  const lotes = useMemo(() => contextoProducto?.lotes ?? [], [contextoProducto])
  const controlLotes = productoOperativo?.control_lotes === true
  const controlVencimiento = productoOperativo?.control_vencimiento === true
  const unidadBase = productoOperativo?.unidad ?? producto?.unidad

  const firmaLotes = lotes
    .map((lote) => [lote.id, lote.codigo, lote.cantidad, lote.fecha_vencimiento ?? ''].join(':'))
    .join(',')
  const conservarLotes = configConsulta.pending || contextoConsulta.pending || !!configConsulta.error || !!contextoConsulta.error

  useEffect(() => {
    if (productoId === null) {
      setFilasLotes((actuales) => (actuales.length ? [] : actuales))
      return
    }
    if (!config || !controlLotes) {
      // Durante una recarga la configuración/contexto aún no están disponibles;
      // no se descartan los objetivos escritos por el usuario.
      if (!conservarLotes) setFilasLotes((actuales) => (actuales.length ? [] : actuales))
      return
    }
    setFilasLotes((actuales) => {
      const existentes: FilaLoteAjuste[] = lotes.map((lote) => {
        const previa = actuales.find((fila) => fila.modo === 'existente' && Number(fila.loteId) === lote.id)
        return {
          key: previa?.key ?? siguienteFila.current++,
          modo: 'existente',
          loteId: String(lote.id),
          codigo: lote.codigo,
          fechaVencimiento: lote.fecha_vencimiento ?? '',
          stockObjetivo: objetivoTrasRecarga(previa, lote.cantidad),
          cantidadActual: lote.cantidad,
        }
      })
      return [...existentes, ...actuales.filter((fila) => fila.modo === 'nuevo')]
    })
    // La firma evita reiniciar objetivos por cambios de identidad del contexto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, productoId, controlLotes, firmaLotes, conservarLotes])

  function enfocar(campo?: string) {
    if (campo) document.getElementById(campo)?.focus()
  }

  function limpiarEstado() {
    setSolicitud(null)
    setError(null)
    setErrores({})
    setReintentable(false)
    setConflicto(false)
    mapaEnvios.current = []
  }

  function crearFila(): FilaLoteAjuste {
    const key = siguienteFila.current++
    return { key, modo: 'nuevo', loteId: '', codigo: '', fechaVencimiento: '', stockObjetivo: '', cantidadActual: '0.000' }
  }

  function cambiarProducto(valor: string) {
    if (valor === campos.producto_id) return
    operacion.current.nueva()
    setCampos((anterior) => ({ ...anterior, producto_id: valor, stock_objetivo: '' }))
    setFilasLotes([])
    limpiarEstado()
  }

  function cambiarFila(key: number, cambios: Partial<FilaLoteAjuste>) {
    setFilasLotes((actuales) => actuales.map((fila) => (fila.key === key ? { ...fila, ...cambios } : fila)))
  }

  function agregarFila() {
    setFilasLotes((actuales) => [...actuales, crearFila()])
  }

  function quitarFila(key: number) {
    setFilasLotes((actuales) => actuales.filter((fila) => fila.key !== key))
  }

  function validar(): {
    solicitud?: RegistrarAjusteSolicitud
    errores: Errores
    campo?: string
    mapa: number[]
  } {
    const locales: Errores = {}
    const mapa: number[] = []
    if (!producto || producto.negocio_id !== negocioId) {
      locales.producto_id = ['Selecciona un producto activo del negocio activo.']
    } else if (!saldo) {
      locales.producto_id = ['Carga el saldo del producto antes de ajustar.']
    }
    const opcionesDecimal = { ...OPCIONES, unidad: unidadBase }
    let stockObjetivo = ''
    const texto = campos.stock_objetivo.trim()
    if (!texto) locales.stock_objetivo = ['El stock objetivo es requerido.']
    else {
      try {
        stockObjetivo = normalizarDecimal(texto, opcionesDecimal)
        const objetivo = aEnteroEscalado(stockObjetivo, opcionesDecimal)
        if (objetivo < 0n) locales.stock_objetivo = ['El stock objetivo no puede ser negativo.']
        else if (saldo && aEnteroEscalado(saldo.cantidad, opcionesDecimal) === objetivo) {
          locales.stock_objetivo = ['El objetivo debe cambiar el saldo.']
        }
      } catch (cause) {
        locales.stock_objetivo = cause instanceof ApiException
          ? cause.errors.stock_objetivo ?? [cause.detail] : ['El stock objetivo no es válido.']
      }
    }
    const motivo = campos.motivo.trim()
    if (!motivo) locales.motivo = ['El motivo es requerido.']
    else if (motivo.length > 255) locales.motivo = ['El motivo no puede superar 255 caracteres.']

    let lotesPayload: LoteAjusteSolicitud[] | null = null
    if (config && productoOperativo && controlLotes && saldo && !locales.stock_objetivo) {
      if (filasLotes.length === 0) {
        locales.lotes = ['El producto controla lotes; agrega objetivos por lote o un lote nuevo.']
      } else {
        const modificados: string[] = []
        const conservados: string[] = []
        const nuevos: string[] = []
        const codigosNuevos = new Set<string>()
        for (const fila of filasLotes) {
          const prefijo = `lote_${fila.key}_`
          const valor = fila.stockObjetivo.trim()
          if (!valor) {
            locales[prefijo + 'stock_objetivo'] = ['El stock objetivo del lote es requerido.']
            continue
          }
          let objetivo: string
          try {
            const reglas = { ...OPCIONES, unidad: unidadBase, campo: prefijo + 'stock_objetivo' }
            objetivo = normalizarDecimal(valor, reglas)
            const escalado = aEnteroEscalado(objetivo, reglas)
            if (escalado < 0n) {
              locales[prefijo + 'stock_objetivo'] = ['El stock objetivo no puede ser negativo.']
              continue
            }
            if (fila.modo === 'nuevo' && escalado === 0n) {
              locales[prefijo + 'stock_objetivo'] = ['El objetivo del lote nuevo debe ser mayor que cero.']
              continue
            }
          } catch (cause) {
            locales[prefijo + 'stock_objetivo'] = cause instanceof ApiException
              ? cause.errors[prefijo + 'stock_objetivo'] ?? cause.errors.stock_objetivo ?? [cause.detail]
              : ['El stock objetivo del lote no es válido.']
            continue
          }
          if (fila.modo === 'existente') {
            const loteId = Number(fila.loteId)
            const lote = lotes.find((item) => item.id === loteId)
            if (!Number.isSafeInteger(loteId) || !lote) {
              locales[prefijo + 'lote_id'] = ['Selecciona un lote válido.']
              continue
            }
            if (compararDecimales(objetivo, fila.cantidadActual, OPCIONES) === 0) {
              conservados.push(objetivo)
              continue
            }
            lotesPayload ??= []
            lotesPayload.push({ lote_id: loteId, stock_objetivo: objetivo })
            modificados.push(objetivo)
            mapa.push(fila.key)
          } else {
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
            const clave = codigo.toLowerCase()
            if (codigosNuevos.has(clave)) {
              locales[prefijo + 'codigo'] = ['No repitas el código del lote.']
              continue
            }
            codigosNuevos.add(clave)
            lotesPayload ??= []
            lotesPayload.push({ codigo, fecha_vencimiento: config.vencimientos ? fila.fechaVencimiento || null : null, stock_objetivo: objetivo })
            nuevos.push(objetivo)
            mapa.push(fila.key)
          }
        }
        if (!Object.keys(locales).some((clave) => clave.startsWith('lote_'))) {
          try {
            const suma = sumarDecimales([...modificados, ...conservados, ...nuevos], OPCIONES)
            if (compararDecimales(suma, stockObjetivo, OPCIONES) !== 0) {
              locales.lotes = [`La suma de los objetivos por lote (${suma}) debe coincidir con el objetivo total (${stockObjetivo}).`]
            }
          } catch (cause) {
            locales.lotes = [cause instanceof ApiException ? cause.detail : 'Los objetivos por lote no son válidos.']
          }
        }
      }
    }

    const campo = CAMPOS.find((nombre) => locales[nombre]?.length)
      ?? Object.keys(locales).find((nombre) => nombre === 'lotes' || nombre.startsWith('lote_'))
    if (campo) return { errores: locales, campo, mapa }
    const base: EntradaAjuste = {
      producto_id: producto!.id,
      stock_objetivo: stockObjetivo,
      version_esperada: saldo!.version,
      motivo,
    }
    if (productoOperativo) {
      base.configuracion_version_esperada = productoOperativo.configuracion_version
      base.unidad_esperada = productoOperativo.unidad
      if (controlLotes && lotesPayload) base.lotes = lotesPayload
    }
    return { errores: {}, mapa, solicitud: operacion.current.preparar(base) }
  }

  async function enviar(payload: RegistrarAjusteSolicitud, mapa: number[]) {
    if (enviando.current || negocioId === null) return
    setSolicitud(payload)
    mapaEnvios.current = mapa
    enviando.current = true
    setPending(true)
    try {
      const movimiento = await store.enContexto(({ signal }) => registrarAjuste(negocioId, payload, { signal }))
      onAjustado(movimiento)
    } catch (cause) {
      if (isAbortError(cause)) return
      const apiError = cause instanceof ApiException ? cause : new ApiException('unknown_error', 'No se pudo registrar el ajuste.')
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
      document.getElementById('actualizar-saldo')?.focus()
      return
    }
    if (configConsulta.pending || contextoConsulta.pending) return
    if (configConsulta.error || contextoConsulta.error) return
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

  function actualizarSaldo() {
    limpiarEstado()
    operacion.current.nueva()
    recargarContexto()
  }

  function recargarContexto() {
    configConsulta.recargar()
    contextoConsulta.reintentar()
  }

  return <FormModal
    open
    title="Ajustar inventario"
    description="Define el stock objetivo final; el servidor calcula el delta con el saldo bloqueado."
    pending={pending}
    actionText="Registrar ajuste"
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
    {producto && <>
      {configConsulta.pending && <Loading>Cargando configuración de productos…</Loading>}
      {contextoConsulta.pending && <Loading>Cargando saldo actual…</Loading>}
      {contextoConsulta.error && <ApiFeedback error={contextoConsulta.error} onRetry={recargarContexto} />}
      {saldo && <p className="feedback" role="note">
        Saldo actual: {saldo.cantidad} {unidadBase}. Versión: {saldo.version}.
        {saldo.vendible !== undefined && <> Vendible: {saldo.vendible} {unidadBase}.</>}
      </p>}
    </>}
    <TextField id="stock_objetivo" name="stock_objetivo" label="Stock objetivo" inputMode="decimal"
      value={campos.stock_objetivo}
      hint={producto
        ? `Unidad base: ${unidadBase}. Es el saldo final, no la cantidad a sumar o restar.`
        : 'Selecciona un producto para ver su unidad.'}
      errors={errores.stock_objetivo} onChange={(event) => setCampos({ ...campos, stock_objetivo: event.target.value })} />
    {productoOperativo && config && controlLotes && <ObjetivosLotesAjuste
      filas={filasLotes}
      lotes={lotes}
      unidad={productoOperativo.unidad}
      controlVencimiento={controlVencimiento}
      permitirVencimiento={config.vencimientos}
      errores={errores}
      resumen={`Objetivo total: ${campos.stock_objetivo.trim() || '—'} ${unidadBase} base. Los lotes no modificados conservan su saldo.`}
      onCambiar={cambiarFila}
      onAgregarNuevo={agregarFila}
      onQuitar={quitarFila}
    />}
    <TextField id="motivo" name="motivo" label="Motivo" value={campos.motivo}
      errors={errores.motivo} onChange={(event) => setCampos({ ...campos, motivo: event.target.value })} />
    {error && <>
      <ApiFeedback error={error} onRetry={reintentable ? reintentar : undefined} />
      {conflicto && <p role="note">El saldo, la configuración o los lotes cambiaron. Actualiza el saldo y vuelve a enviar; se generará una nueva clave.</p>}
      {reintentable && <p role="note">La clave y los datos se conservan; el reenvío es manual.</p>}
    </>}
    {conflicto && <Button id="actualizar-saldo" type="button" onClick={actualizarSaldo}
      pending={configConsulta.pending || contextoConsulta.pending}
      pendingLabel="Actualizando…">Actualizar saldo</Button>}
  </FormModal>
}
