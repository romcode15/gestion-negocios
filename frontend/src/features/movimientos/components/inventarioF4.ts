import { useCallback } from 'react'
import type { Pagina } from '../../../api/types'
import { ApiException, isAbortError } from '../../../api/errors'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { factorEntreUnidades } from '../../../lib/decimales'
import { obtenerExistencia } from '../../existencias/api'
import type { Existencia } from '../../existencias/types'
import {
  listarLotes, listarPresentacionesOpciones, obtenerConfiguracionProductos, obtenerProducto,
} from '../../productos/api'
import type { ConfiguracionProductos, LoteSaldo, Presentacion, Producto } from '../../productos/types'

const NO_DISPONIBLE = new Set(['not_found', 'permission_denied', 'method_not_allowed'])
const MAX_PAGINAS = 100

export interface ConsultaConfiguracion {
  config: ConfiguracionProductos | null
  f4: boolean
  pending: boolean
  error: ApiException | null
  reintentar: () => void
}

export interface ContextoProducto {
  saldo: Existencia | null
  detalle: Producto | null
  presentaciones: Presentacion[]
  lotes: LoteSaldo[]
  controlLotes: boolean
  controlVencimiento: boolean
  saldoConsultado: boolean
}

function esNoDisponible(error: unknown): boolean {
  return error instanceof ApiException && NO_DISPONIBLE.has(error.code)
}

async function acumularPaginas<T>(
  cargar: (page: number, signal: AbortSignal) => Promise<Pagina<T>>,
  signal: AbortSignal,
): Promise<T[]> {
  const filas: T[] = []
  for (let page = 1; page <= MAX_PAGINAS; page++) {
    signal.throwIfAborted()
    const respuesta = await cargar(page, signal)
    filas.push(...respuesta.results)
    if (!respuesta.next) return filas
  }
  throw new ApiException('unknown_error', 'No se pudieron cargar todas las páginas.', {}, 0)
}

// La configuración es la puerta de las ampliaciones F4. Un backend F2 (404) o
// un actor sin permiso mantiene el formulario básico en lugar de romperlo.
export function useConfiguracionProductos(negocioId: number | null): ConsultaConfiguracion {
  const cargar = useCallback(async ({ signal }: ContextoConsulta): Promise<ConfiguracionProductos | null> => {
    if (negocioId === null) return null
    try {
      return await obtenerConfiguracionProductos(negocioId, { signal })
    } catch (error) {
      if (isAbortError(error)) throw error
      if (esNoDisponible(error)) return null
      throw error
    }
  }, [negocioId])
  const consulta = useConsultaContexto(cargar)
  return {
    config: consulta.data,
    f4: consulta.data !== null,
    pending: consulta.pending,
    error: consulta.error,
    reintentar: consulta.reintentar,
  }
}

// Contexto operativo del producto: saldo/versión, presentaciones activas y
// lotes. Las lecturas auxiliares degradan a vacío si el actor no tiene permiso.
// `habilitado` permite conservar el flujo F2 sin consultar contexto adicional.
export function useContextoProducto(
  negocioId: number | null,
  productoId: number | null,
  config: ConfiguracionProductos | null,
  habilitado = true,
) {
  const cargar = useCallback(async ({ signal }: ContextoConsulta): Promise<ContextoProducto | null> => {
    if (!habilitado || negocioId === null || productoId === null) return null
    let saldo: Existencia | null = null
    let saldoConsultado = false
    try {
      saldo = await obtenerExistencia(negocioId, productoId, { signal })
      saldoConsultado = true
    } catch (error) {
      if (isAbortError(error)) throw error
      if (!esNoDisponible(error)) throw error
    }
    let detalle: Producto | null = null
    let presentaciones: Presentacion[] = []
    let lotes: LoteSaldo[] = []
    if (config) {
      try {
        detalle = await obtenerProducto(negocioId, productoId, { signal })
      } catch (error) {
        if (isAbortError(error)) throw error
      }
      if (config.presentaciones) {
        try {
          presentaciones = await acumularPaginas(
            (page, currentSignal) => listarPresentacionesOpciones(negocioId, productoId, { page, signal: currentSignal }),
            signal,
          )
        } catch (error) {
          if (isAbortError(error)) throw error
          if (!esNoDisponible(error)) throw error
        }
      }
      if (config.lotes) {
        try {
          lotes = await acumularPaginas(
            (page, currentSignal) => listarLotes(negocioId, productoId, { page, signal: currentSignal }),
            signal,
          )
        } catch (error) {
          if (isAbortError(error)) throw error
          if (!esNoDisponible(error)) throw error
        }
      }
    }
    const controlLotes = saldo?.control_lotes === true || detalle?.control_lotes === true || lotes.length > 0
    const controlVencimiento = detalle?.control_vencimiento === true
    return { saldo, detalle, presentaciones, lotes, controlLotes, controlVencimiento, saldoConsultado }
  }, [negocioId, productoId, config, habilitado])
  const consulta = useConsultaContexto(cargar)
  return { ...consulta, contexto: consulta.data }
}

export interface OpcionCantidad {
  valor: string
  etiqueta: string
  factor: string
  presentacionId?: number
  unidadOperacion?: string
}

// Opciones del selector de cantidad: presentación activa o unidad compatible.
export function opcionesCantidad(
  config: ConfiguracionProductos | null,
  presentaciones: Presentacion[],
  unidadBase: string,
): OpcionCantidad[] {
  const opciones: OpcionCantidad[] = [{ valor: 'base', etiqueta: `Unidad base (${unidadBase})`, factor: '1.000000' }]
  if (!config) return opciones
  if (config.presentaciones) {
    for (const presentacion of presentaciones) {
      if (!presentacion.activo) continue
      const factor = presentacion.factor
      opciones.push({
        valor: 'p:' + presentacion.id,
        etiqueta: `${presentacion.nombre} — ${factor} ${unidadBase}`,
        factor,
        presentacionId: presentacion.id,
      })
    }
  }
  const base = config.unidades_disponibles.find((unidad) => unidad.codigo === unidadBase)
  if (!base) return opciones
  for (const unidad of config.unidades_disponibles) {
    if (unidad.codigo === unidadBase || !config.unidades_habilitadas.includes(unidad.codigo)) continue
    if (unidad.dimension !== base.dimension) continue
    try {
      const factor = factorEntreUnidades(unidad.factor_referencia, base.factor_referencia)
      opciones.push({
        valor: 'u:' + unidad.codigo,
        etiqueta: `${unidad.nombre} (${unidad.codigo})`,
        factor,
        unidadOperacion: unidad.codigo,
      })
    } catch {
      // Un factor no representable no se ofrece; el servidor conserva la autoridad.
    }
  }
  return opciones
}
