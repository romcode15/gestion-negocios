import { request, contextoNegocio } from '../../api/client'
import type { RequestOptions } from '../../api/contracts'
import type { ConfiguracionProductos, ActualizarConfiguracionProductosSolicitud } from './types'
export function obtenerConfiguracionProductos(negocioId: number, options: RequestOptions = {}): Promise<ConfiguracionProductos> {
  return request({ method: 'GET', path: contextoNegocio(negocioId) + '/configuracion/productos/', ...options })
}
export function actualizarConfiguracionProductos(negocioId: number, input: ActualizarConfiguracionProductosSolicitud, options: RequestOptions = {}): Promise<ConfiguracionProductos> {
  return request({ method: 'PATCH', path: contextoNegocio(negocioId) + '/configuracion/productos/', body: input, ...options })
}
