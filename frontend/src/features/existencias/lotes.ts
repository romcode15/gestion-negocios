import type { Unidad } from '../productos/types'
import type { Usuario } from '../usuarios/types'
export type EstadoLote = 'vigente' | 'proximo' | 'vencido' | 'sin_fecha'
export interface LoteSaldo { id: number; negocio_id: number; producto_id: number; codigo: string; fecha_vencimiento: string | null; cantidad: string; version: number; estado: EstadoLote; vendible: string }
export type IdentidadLoteSolicitud = { lote_id: number; codigo?: never; fecha_vencimiento?: never } | { lote_id?: never; codigo: string; fecha_vencimiento: string | null }
export type LoteEntradaSolicitud = IdentidadLoteSolicitud & { cantidad: string }
export interface LoteSalidaSolicitud { lote_id: number; cantidad: string }
export type LoteAjusteSolicitud = IdentidadLoteSolicitud & { stock_objetivo: string }
export interface LoteTransicionSolicitud { codigo: string; fecha_vencimiento: string | null; cantidad: string }
export interface AsignacionTransicion extends LoteTransicionSolicitud { asignacion_id: number; lote_id: number }
export interface TransicionLotes { id: number; negocio_id: number; producto_id: number; usuario: Usuario; motivo: string; clave_operacion: string; cantidad: string; version_anterior: number; version_posterior: number; control_vencimiento: boolean; lotes: AsignacionTransicion[]; creado_en: string }
export interface TransicionarLotesSolicitud { version_esperada: number; configuracion_version_esperada: number; unidad_esperada: Unidad; clave_operacion: string; motivo: string; control_vencimiento: boolean; lotes: LoteTransicionSolicitud[] }
export interface FiltrosLotes { search?: string; estado?: EstadoLote; con_stock?: boolean }
export interface FiltrosVencimientos extends FiltrosLotes { producto_id?: number; categoria_id?: number }
