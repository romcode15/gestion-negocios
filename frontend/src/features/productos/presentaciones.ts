export interface Presentacion { id: number; negocio_id: number; producto_id: number; nombre: string; factor: string; precio_venta: string; codigo_barras: string | null; activo: boolean }
export type PresentacionOperacion = Pick<Presentacion, 'id' | 'nombre' | 'factor' | 'codigo_barras'>
export type PresentacionVenta = PresentacionOperacion & Pick<Presentacion, 'precio_venta'>
export interface CrearPresentacionSolicitud { nombre: string; factor: string; precio_venta: string; codigo_barras?: string | null }
export interface ActualizarPresentacionSolicitud extends Partial<CrearPresentacionSolicitud> { activo?: boolean }
export interface FiltrosPresentaciones { search?: string; activo?: boolean }
