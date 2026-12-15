import { useCallback } from 'react'
import type { Pagina } from '../../../api/types'
import { ApiException } from '../../../api/errors'
import { useConsultaContexto } from '../../../app/providers/useConsultaContexto'
import type { ContextoConsulta } from '../../../app/providers/useConsultaContexto'
import { factorEntreUnidades } from '../../../lib/decimales'
import type { ConfiguracionProductos } from '../../configuracion/types'
import { useConfiguracionProductos } from '../../configuracion/useConfiguracionProductos'
import { listarLotes, obtenerExistencia } from '../../existencias/api'
import type { LoteSaldo } from '../../existencias/lotes'
import { obtenerProductoOperacion } from '../../productos/api'
import type { ProductoOperacion, Unidad } from '../../productos/types'

const NO_DISPONIBLE = new Set(['not_found', 'permission_denied', 'method_not_allowed'])
const MAX_PAGINAS = 100

interface ContextoProducto {
  saldo: Pick<ProductoOperacion['existencia'], 'cantidad' | 'version'> & { vendible?: string }
  operacion: ProductoOperacion | null
  lotes: LoteSaldo[]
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

export function useConfiguracionInventario() {
  const consulta = useConfiguracionProductos()
  return {
    config: consulta.data,
    pending: consulta.pending,
    error: consulta.error && NO_DISPONIBLE.has(consulta.error.code) ? null : consulta.error,
    recargar: consulta.recargar,
  }
}

export function useContextoProducto(
  negocioId: number | null,
  productoId: number | null,
  config: ConfiguracionProductos | null,
  consultarSaldoF2 = false,
) {
  const cargar = useCallback(async ({ signal }: ContextoConsulta): Promise<ContextoProducto | null> => {
    if (negocioId === null || productoId === null) return null
    if (!config) {
      if (!consultarSaldoF2) return null
      const saldo = await obtenerExistencia(negocioId, productoId, { signal })
      return { saldo, operacion: null, lotes: [] }
    }
    const operacion = await obtenerProductoOperacion(negocioId, productoId, { signal })
    if (operacion.configuracion_version !== config.version) {
      throw new ApiException('conflict', 'La configuración cambió. Actualiza los datos del producto.', {}, 409)
    }
    const lotes = operacion.control_lotes ? await acumularPaginas(
      (page, currentSignal) => listarLotes(negocioId, productoId, { page, signal: currentSignal }), signal,
    ) : []
    return { saldo: operacion.existencia, operacion, lotes }
  }, [negocioId, productoId, config, consultarSaldoF2])
  const consulta = useConsultaContexto(cargar)
  return { ...consulta, contexto: consulta.data }
}

export interface OpcionCantidad {
  valor: string
  etiqueta: string
  factor: string
  presentacionId?: number
  unidadOperacion?: Unidad
}

// Opciones del selector de cantidad: presentación activa o unidad compatible.
export function opcionesCantidad(
  config: ConfiguracionProductos | null,
  operacion: ProductoOperacion | null,
  unidadBase: Unidad,
): OpcionCantidad[] {
  const opciones: OpcionCantidad[] = [{ valor: 'base', etiqueta: `Unidad base (${unidadBase})`, factor: '1.000000' }]
  if (!config || !operacion) return opciones
  for (const presentacion of operacion.presentaciones) {
    opciones.push({
      valor: 'p:' + presentacion.id,
      etiqueta: `${presentacion.nombre} — ${presentacion.factor} ${unidadBase}`,
      factor: presentacion.factor,
      presentacionId: presentacion.id,
    })
  }
  const base = config.unidades_disponibles.find((unidad) => unidad.codigo === unidadBase)
  if (!base) return opciones
  for (const unidad of config.unidades_disponibles) {
    if (unidad.codigo === unidadBase || !operacion.unidades_operacion.includes(unidad.codigo)) continue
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
