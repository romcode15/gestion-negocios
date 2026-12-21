import { request, contextoNegocio } from '../../api/client'
import { rutaConsulta, idRuta } from '../../api/query'
import type { ListOptions, RequestOptions } from '../../api/contracts'
import type { Pagina } from '../../api/types'
import type { ActualizarClienteSolicitud, Cliente, CrearClienteSolicitud, FiltrosClientes } from './types'

export function listarClientes(negocioId: number, { signal, page = 1, ...filters }: ListOptions & FiltrosClientes = {}): Promise<Pagina<Cliente>> {
  return request({ method: 'GET', path: rutaConsulta(contextoNegocio(negocioId) + '/clientes/', { page, ...filters }), signal })
}
export function obtenerCliente(negocioId: number, id: number, options: RequestOptions = {}): Promise<Cliente> {
  return request({ method: 'GET', path: contextoNegocio(negocioId) + '/clientes/' + idRuta(id) + '/', ...options })
}
export function crearCliente(negocioId: number, input: CrearClienteSolicitud, options: RequestOptions = {}): Promise<Cliente> {
  return request({ method: 'POST', path: contextoNegocio(negocioId) + '/clientes/', body: input, ...options })
}
export function actualizarCliente(negocioId: number, id: number, input: ActualizarClienteSolicitud, options: RequestOptions = {}): Promise<Cliente> {
  return request({ method: 'PATCH', path: contextoNegocio(negocioId) + '/clientes/' + idRuta(id) + '/', body: input, ...options })
}
