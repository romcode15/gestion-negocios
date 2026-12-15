import { request, contextoNegocio } from '../../api/client'
import { rutaConsulta, idRuta } from '../../api/query'
import type { ListOptions, RequestOptions } from '../../api/contracts'
import type { Pagina } from '../../api/types'
import type { Fabricante, CrearFabricanteSolicitud, ActualizarFabricanteSolicitud, FiltrosFabricantes } from './types'
export function listarFabricantes(negocioId: number, { signal, page = 1, ...filters }: ListOptions & FiltrosFabricantes = {}): Promise<Pagina<Fabricante>> {
 return request({ method: 'GET', path: rutaConsulta(contextoNegocio(negocioId) + '/fabricantes/', { page, ...filters }), signal })
}
export function obtenerFabricante(negocioId: number, id: number, options: RequestOptions = {}): Promise<Fabricante> {
 return request({ method: 'GET', path: contextoNegocio(negocioId) + '/fabricantes/' + idRuta(id) + '/', ...options })
}
export function crearFabricante(negocioId: number, input: CrearFabricanteSolicitud, options: RequestOptions = {}): Promise<Fabricante> {
 return request({ method: 'POST', path: contextoNegocio(negocioId) + '/fabricantes/', body: input, ...options })
}
export function actualizarFabricante(negocioId: number, id: number, input: ActualizarFabricanteSolicitud, options: RequestOptions = {}): Promise<Fabricante> {
 return request({ method: 'PATCH', path: contextoNegocio(negocioId) + '/fabricantes/' + idRuta(id) + '/', body: input, ...options })
}
export function listarFabricantesOpciones(negocioId: number, { signal, page = 1, search }: ListOptions & { search?: string } = {}): Promise<Pagina<Fabricante>> {
 return request({ method: 'GET', path: rutaConsulta(contextoNegocio(negocioId) + '/fabricantes/opciones/', { page, search }), signal })
}
