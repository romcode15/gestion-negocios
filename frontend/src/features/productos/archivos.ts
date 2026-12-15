export type TipoArchivoProducto = 'imagen' | 'documento'
export interface ArchivoProducto { id: number; negocio_id: number; producto_id: number; nombre_original: string; tipo: TipoArchivoProducto; mime: string; tamano: number; sha256: string; activo: boolean; creado_en: string }
export interface SubirArchivoProductoSolicitud { archivo: File; tipo: TipoArchivoProducto; clave_operacion: string }
export interface ActualizarArchivoProductoSolicitud { activo: boolean }
export interface FiltrosArchivosProducto { search?: string; activo?: boolean }
