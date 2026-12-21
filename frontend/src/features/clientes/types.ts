export interface Cliente {
  id: number
  negocio_id: number
  nombre: string
  documento: string
  telefono: string
  email: string
  direccion: string
  activo: boolean
  creado_en: string
}

export interface DatosCliente {
  nombre: string
  documento: string
  telefono: string
  email: string
  direccion: string
}

export type CrearClienteSolicitud = Partial<DatosCliente> & { nombre: string }
export type ActualizarClienteSolicitud = Partial<DatosCliente> & { activo?: boolean }
export interface FiltrosClientes { search?: string; activo?: boolean }
