import type { ProductoOpcion, Unidad } from '../productos/types'
import type { Usuario } from '../usuarios/types'
export type TipoMovimiento = 'entrada' | 'salida' | 'ajuste'
export interface Movimiento {
  id: number
  negocio_id: number
  producto: ProductoOpcion
  usuario: Usuario
  tipo: TipoMovimiento
  cantidad: string
  saldo_anterior: string
  saldo_posterior: string
  motivo: string
  clave_operacion: string
  creado_en: string
  cantidad_base?: string
  presentacion_id?: number | null
  presentacion_nombre?: string | null
  unidad_operacion?: Unidad | null
  cantidad_operacion?: string | null
  factor_conversion?: string | null
}
export interface AsignacionLoteSolicitud {
  lote_id?: number
  codigo?: string
  fecha_vencimiento?: string | null
  cantidad: string
}
export interface ObjetivoLoteSolicitud {
  lote_id?: number
  codigo?: string
  fecha_vencimiento?: string | null
  stock_objetivo: string
}
export interface RegistrarMovimientoSolicitud {
  producto_id: number
  tipo: 'entrada' | 'salida'
  cantidad: string
  motivo: string
  clave_operacion: string
  presentacion_id?: number
  unidad_operacion?: Unidad
  version_esperada?: number
  lotes?: AsignacionLoteSolicitud[]
  configuracion_version_esperada?: number
  unidad_esperada?: Unidad
  factor_esperado?: string
}
export interface RegistrarAjusteSolicitud {
  producto_id: number
  stock_objetivo: string
  version_esperada: number
  motivo: string
  clave_operacion: string
  configuracion_version_esperada?: number
  unidad_esperada?: Unidad
  lotes?: ObjetivoLoteSolicitud[]
}
export interface FiltrosMovimientos { search?: string; producto_id?: number; tipo?: TipoMovimiento; desde?: string; hasta?: string }
