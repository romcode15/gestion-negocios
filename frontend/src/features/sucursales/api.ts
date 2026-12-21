import { contextoNegocio, request, rutaPagina } from '../../api/client'
import type { ListOptions, RequestOptions } from '../../api/contracts'
import type { Pagina } from '../../api/types'
import type { CrearSucursalSolicitud, Sucursal } from './types'

export function listarSucursales(matrizId: number, { page, ...options }: ListOptions = {}): Promise<Pagina<Sucursal>> {
  return request({ method: 'GET', path: rutaPagina(contextoNegocio(matrizId) + '/sucursales/', page), ...options })
}
export function crearSucursal(matrizId: number, body: CrearSucursalSolicitud, options: RequestOptions = {}): Promise<Sucursal> {
  return request({ method: 'POST', path: contextoNegocio(matrizId) + '/sucursales/', body, ...options })
}
