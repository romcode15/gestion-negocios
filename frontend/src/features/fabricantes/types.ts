export interface Fabricante { id: number; negocio_id: number; nombre: string; activo: boolean }
export interface CrearFabricanteSolicitud { nombre: string }
export interface ActualizarFabricanteSolicitud { nombre?: string; activo?: boolean }
export interface FiltrosFabricantes { search?: string; activo?: boolean }
