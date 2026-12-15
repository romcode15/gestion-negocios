import type { Unidad } from '../productos/types'
import type { LoteEntradaSolicitud, LoteSalidaSolicitud, LoteAjusteSolicitud } from '../existencias/lotes'
import type { ProductoOpcion } from '../productos/types'
import type { Usuario } from '../usuarios/types'
export type TipoMovimiento = 'entrada' | 'salida' | 'ajuste'
export interface Movimiento { id: number; negocio_id: number; producto: ProductoOpcion; usuario: Usuario; tipo: TipoMovimiento; cantidad: string; saldo_anterior: string; saldo_posterior: string; motivo: string; clave_operacion: string; creado_en: string; presentacion_id: number | null; presentacion_nombre: string | null; unidad_operacion: Unidad | null; cantidad_operacion: string | null; factor_conversion: string | null; lotes: AsignacionMovimientoLote[] }
export interface RegistrarMovimientoSolicitud extends ExpectativasInventario { producto_id: number; tipo: 'entrada' | 'salida'; cantidad: string; motivo: string; clave_operacion: string; version_esperada?: number; presentacion_id?: number | null; unidad_operacion?: Unidad; factor_esperado?: string; lotes?: (LoteEntradaSolicitud | LoteSalidaSolicitud)[] }
export interface RegistrarAjusteSolicitud extends ExpectativasInventario { producto_id: number; stock_objetivo: string; version_esperada: number; motivo: string; clave_operacion: string; lotes?: LoteAjusteSolicitud[] }
export interface FiltrosMovimientos { search?: string; producto_id?: number; tipo?: TipoMovimiento; desde?: string; hasta?: string }
export interface ExpectativasInventario { configuracion_version_esperada?: number; unidad_esperada?: Unidad }
export interface AsignacionMovimientoLote { id: number; lote_id: number; codigo: string; fecha_vencimiento: string | null; cantidad: string; saldo_anterior: string; saldo_posterior: string; origen_asignacion_id: number | null; devolucion_historica: boolean }
