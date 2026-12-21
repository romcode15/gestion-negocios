export interface Sucursal {
  id: number
  nombre: string
  tipo: string
  activo: boolean
  direccion: string
  matriz_id: number | null
}
export interface CrearSucursalSolicitud {
  nombre: string
  direccion: string
  username: string
  crear_cuenta: boolean
  password?: string
  clave_operacion: string
}
