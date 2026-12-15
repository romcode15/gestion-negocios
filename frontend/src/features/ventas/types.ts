import type { PresentacionVenta } from '../productos/presentaciones'
import type { LoteEntradaSolicitud } from '../existencias/lotes'
import type { Usuario } from '../usuarios/types'
import type { Unidad } from '../productos/types'
import type { Movimiento } from '../movimientos/types'

export type EstadoVenta = 'confirmada' | 'anulada'
export interface VentaProductoOpcion { id: number; negocio_id: number; sku: string; nombre: string; unidad: Unidad; precio_venta: string; disponible: string; control_lotes: boolean; control_vencimiento: boolean; codigo_barras: string | null; configuracion_version: number; presentaciones: PresentacionVenta[] }
export interface VentaResumen { id: number; negocio_id: number; estado: EstadoVenta; total: string; vendedor: Usuario; creado_en: string }
export interface DetalleVenta { id: number; producto_id: number; sku: string; nombre: string; unidad: Unidad; cantidad: string; precio_unitario: string; subtotal: string; cantidad_base: string; presentacion_id: number | null; presentacion_nombre: string | null; factor_conversion: string; origen_stock: 'sin_lotes' | 'con_lotes'; lotes: AsignacionSalidaVenta[] }
export interface AnulacionVenta { id: number; usuario: Usuario; motivo: string; clave_operacion: string; creado_en: string }
export interface VentaDetalle extends VentaResumen { clave_operacion: string; observaciones: string; detalles: DetalleVenta[]; anulacion: AnulacionVenta | null; requiere_asignacion_historica: number[] }
export interface MovimientoVenta { detalle_id: number; operacion: 'venta' | 'anulacion'; movimiento: Movimiento }
export interface LineaVentaSolicitud { producto_id: number; cantidad: string; precio_unitario_esperado: string; presentacion_id?: number | null; unidad_esperada?: Unidad; factor_esperado?: string }
export interface RegistrarVentaSolicitud { clave_operacion: string; observaciones?: string; detalles: LineaVentaSolicitud[]; configuracion_version_esperada?: number }
export interface AnularVentaSolicitud { clave_operacion: string; motivo: string; asignaciones_historicas?: { detalle_id: number; lotes: LoteEntradaSolicitud[] }[] }
export interface FiltrosVentas { search?: string; estado?: EstadoVenta; desde?: string; hasta?: string }
export interface FiltrosProductosVenta { search?: string }
export interface AsignacionSalidaVenta { asignacion_id: number; lote_id: number; codigo: string; fecha_vencimiento: string | null; cantidad: string }
export interface LoteDevolucionOpcion { id: number; producto_id: number; codigo: string; fecha_vencimiento: string | null }
