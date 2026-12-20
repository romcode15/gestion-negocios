import type { Usuario } from '../usuarios/types'
import type { Unidad } from '../productos/types'
import type { Movimiento } from '../movimientos/types'

export type EstadoVenta = 'confirmada' | 'anulada'
export interface PresentacionVentaOpcion { id: number; nombre: string; factor: string; precio_venta: string; codigo_barras: string | null }
export interface VentaProductoOpcion {
  id: number; negocio_id: number; sku: string; nombre: string; unidad: Unidad; precio_venta: string; disponible: string
  control_lotes: boolean; control_vencimiento: boolean; codigo_barras: string | null; configuracion_version: number
  presentaciones: PresentacionVentaOpcion[]
}
export interface VentaResumen { id: number; negocio_id: number; estado: EstadoVenta; total: string; vendedor: Usuario; creado_en: string }
export interface LoteVentaDetalle { asignacion_id: number; lote_id: number; codigo: string; fecha_vencimiento: string | null; cantidad: string }
export interface DetalleVenta {
  id: number; producto_id: number; sku: string; nombre: string; unidad: Unidad; cantidad: string; precio_unitario: string; subtotal: string
  cantidad_base: string; factor_conversion: string; presentacion_id: number | null; presentacion_nombre: string | null
  origen_stock: 'sin_lotes' | 'con_lotes'; lotes: LoteVentaDetalle[]
}
export interface AnulacionVenta { id: number; usuario: Usuario; motivo: string; clave_operacion: string; creado_en: string }
export interface VentaDetalle extends VentaResumen { clave_operacion: string; observaciones: string; detalles: DetalleVenta[]; anulacion: AnulacionVenta | null; requiere_asignacion_historica: number[] }
export interface MovimientoVenta { detalle_id: number; operacion: 'venta' | 'anulacion'; movimiento: Movimiento }
export interface LineaVentaSolicitud {
  producto_id: number; cantidad: string; precio_unitario_esperado: string
  presentacion_id?: number | null; unidad_esperada?: Unidad; factor_esperado?: string
}
export interface RegistrarVentaSolicitud { clave_operacion: string; observaciones?: string; detalles: LineaVentaSolicitud[]; configuracion_version_esperada?: number }
export interface LoteDevolucionEntrada { lote_id?: number; codigo?: string; fecha_vencimiento?: string | null; cantidad: string }
export interface AsignacionHistoricaSolicitud { detalle_id: number; lotes: LoteDevolucionEntrada[] }
export interface AnularVentaSolicitud { clave_operacion: string; motivo: string; asignaciones_historicas?: AsignacionHistoricaSolicitud[] }
export interface FiltrosVentas { search?: string; estado?: EstadoVenta; desde?: string; hasta?: string }
export interface LoteDevolucionOpcion { lote_id: number; codigo: string; fecha_vencimiento: string | null; estado: 'vigente'|'proximo'|'vencido'|'sin_fecha'|string; cantidad_sugerida: string }
export interface FiltrosProductosVenta { search?: string }
