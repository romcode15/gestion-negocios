export type Unidad = 'unidad' | 'kg' | 'g' | 'litro' | 'ml' | 'm' | 'cm' | 'mm' | 'm2' | 'm3'
export type DimensionUnidad = 'conteo' | 'masa' | 'volumen' | 'longitud' | 'superficie'
export interface UnidadDisponible { codigo: Unidad; nombre: string; dimension: DimensionUnidad; factor_referencia: string }
export interface ConfiguracionProductos {
  negocio_id: number
  version: number
  unidades_habilitadas: Unidad[]
  marcas: boolean
  fabricantes: boolean
  atributos: boolean
  presentaciones: boolean
  codigos_barras: boolean
  imagenes: boolean
  documentos: boolean
  lotes: boolean
  vencimientos: boolean
  dias_alerta_vencimiento: number
  unidades_disponibles: UnidadDisponible[]
}
export interface Presentacion {
  id: number
  negocio_id: number
  producto_id: number
  nombre: string
  factor: string
  precio_venta: string
  codigo_barras: string | null
  activo: boolean
}
export type EstadoLote = 'vigente' | 'proximo' | 'vencido' | 'sin_fecha'
export interface LoteSaldo {
  id: number
  negocio_id: number
  producto_id: number
  codigo: string
  fecha_vencimiento: string | null
  cantidad: string
  version: number
  estado: EstadoLote
  vendible: string
}
export interface Producto {
  id: number
  negocio_id: number
  categoria_id: number
  categoria_nombre: string
  sku: string
  nombre: string
  descripcion: string
  unidad: Unidad
  precio_venta: string
  stock_minimo: string
  activo: boolean
  // Ampliaciones F4. Se mantienen opcionales para que un backend F2 siga siendo válido.
  marca_id?: number | null
  fabricante_id?: number | null
  codigo_barras?: string | null
  control_lotes?: boolean
  control_vencimiento?: boolean
}
export interface ProductoOpcion { id: number; negocio_id: number; sku: string; nombre: string; unidad: Unidad }
export interface ProductoResumen extends ProductoOpcion { activo: boolean; categoria_id: number; categoria_nombre: string }
export interface CrearProductoSolicitud { categoria_id: number; sku: string; nombre: string; descripcion?: string; unidad: Unidad; precio_venta: string; stock_minimo?: string }
export interface ActualizarProductoSolicitud { categoria_id?: number; sku?: string; nombre?: string; descripcion?: string; unidad?: Unidad; precio_venta?: string; stock_minimo?: string; activo?: boolean }
export interface FiltrosProductos { search?: string; categoria_id?: number; activo?: boolean }
export interface FiltrosLotes { search?: string; estado?: EstadoLote; con_stock?: boolean }
