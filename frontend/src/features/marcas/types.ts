export interface Marca { id: number; negocio_id: number; nombre: string; activo: boolean }
export interface CrearMarcaSolicitud { nombre: string }
export interface ActualizarMarcaSolicitud { nombre?: string; activo?: boolean }
export interface FiltrosMarcas { search?: string; activo?: boolean }
