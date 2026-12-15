import type { Unidad } from '../productos/types'
export type DimensionUnidad = 'conteo' | 'masa' | 'volumen' | 'longitud' | 'superficie'
export interface UnidadDisponible { codigo: Unidad; nombre: string; dimension: DimensionUnidad; factor_referencia: string }
export interface CapacidadesProductos { marcas: boolean; fabricantes: boolean; atributos: boolean; presentaciones: boolean; codigos_barras: boolean; imagenes: boolean; documentos: boolean; lotes: boolean; vencimientos: boolean }
export interface ConfiguracionProductos extends CapacidadesProductos { negocio_id: number; version: number; unidades_habilitadas: Unidad[]; dias_alerta_vencimiento: number; unidades_disponibles: UnidadDisponible[] }
export interface ActualizarConfiguracionProductosSolicitud extends Partial<CapacidadesProductos> { version_esperada: number; unidades_habilitadas?: Unidad[]; dias_alerta_vencimiento?: number }
