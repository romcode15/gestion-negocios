import type { ValorAtributo, ValorAtributoSolicitud } from '../categorias/atributos'
import type { PresentacionOperacion } from './presentaciones'
export type Unidad = 'unidad' | 'kg' | 'g' | 'litro' | 'ml' | 'm' | 'cm' | 'mm' | 'm2' | 'm3'
export interface Producto { id: number; negocio_id: number; categoria_id: number; categoria_nombre: string; sku: string; nombre: string; descripcion: string; unidad: Unidad; precio_venta: string; stock_minimo: string; activo: boolean; marca_id: number | null; marca_nombre: string | null; fabricante_id: number | null; fabricante_nombre: string | null; codigo_barras: string | null; control_lotes: boolean; control_vencimiento: boolean; atributos: ValorAtributo[]; atributos_archivados: ValorAtributo[]; atributos_faltantes: string[] }
export interface ProductoOpcion { id: number; negocio_id: number; sku: string; nombre: string; unidad: Unidad }
export interface ProductoResumen extends ProductoOpcion { activo: boolean; categoria_id: number; categoria_nombre: string }
export interface CrearProductoSolicitud { categoria_id: number; sku: string; nombre: string; descripcion?: string; unidad: Unidad; precio_venta: string; stock_minimo?: string; marca_id?: number | null; fabricante_id?: number | null; codigo_barras?: string | null; atributos?: ValorAtributoSolicitud[]; control_lotes?: boolean; control_vencimiento?: boolean }
export interface ActualizarProductoSolicitud { categoria_id?: number; sku?: string; nombre?: string; descripcion?: string; unidad?: Unidad; precio_venta?: string; stock_minimo?: string; activo?: boolean; marca_id?: number | null; fabricante_id?: number | null; codigo_barras?: string | null; atributos?: ValorAtributoSolicitud[]; archivar_atributos_anteriores?: boolean }
export interface FiltrosProductos { search?: string; categoria_id?: number; activo?: boolean; marca_id?: number; fabricante_id?: number; control_lotes?: boolean; control_vencimiento?: boolean; codigo_barras?: string }
export interface ProductoOperacion extends ProductoOpcion { control_lotes: boolean; control_vencimiento: boolean; codigo_barras: string | null; configuracion_version: number; unidades_operacion: Unidad[]; presentaciones: PresentacionOperacion[]; existencia: { cantidad: string; vendible: string; no_vendible: string; version: number } }
export type * from './presentaciones'
export type * from './archivos'
