import type { Usuario } from '../usuarios/types'
export interface NegocioSesion {
  id: number; nombre: string; rol_id: number; permisos: string[]
  matriz_id?: number | null; matriz_nombre?: string | null; acceso_heredado?: boolean
}
export interface Sesion { usuario: Usuario; permisos_globales: string[]; negocios: NegocioSesion[] }
export interface LoginSolicitud { username: string; password: string }
