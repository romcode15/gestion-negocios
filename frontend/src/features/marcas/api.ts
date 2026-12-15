import { request, contextoNegocio } from '../../api/client'
import { rutaConsulta, idRuta } from '../../api/query'
import type { ListOptions, RequestOptions } from '../../api/contracts'
import type { Pagina } from '../../api/types'
import type { Marca, CrearMarcaSolicitud, ActualizarMarcaSolicitud, FiltrosMarcas } from './types'
export function listarMarcas(negocioId: number, { signal, page = 1, ...filters }: ListOptions & FiltrosMarcas = {}): Promise<Pagina<Marca>> {
 return request({ method: 'GET', path: rutaConsulta(contextoNegocio(negocioId) + '/marcas/', { page, ...filters }), signal })
}
export function obtenerMarca(negocioId: number, id: number, options: RequestOptions = {}): Promise<Marca> {
 return request({ method: 'GET', path: contextoNegocio(negocioId) + '/marcas/' + idRuta(id) + '/', ...options })
}
export function crearMarca(negocioId: number, input: CrearMarcaSolicitud, options: RequestOptions = {}): Promise<Marca> {
 return request({ method: 'POST', path: contextoNegocio(negocioId) + '/marcas/', body: input, ...options })
}
export function actualizarMarca(negocioId: number, id: number, input: ActualizarMarcaSolicitud, options: RequestOptions = {}): Promise<Marca> {
 return request({ method: 'PATCH', path: contextoNegocio(negocioId) + '/marcas/' + idRuta(id) + '/', body: input, ...options })
}
export function listarMarcasOpciones(negocioId: number, { signal, page = 1, search }: ListOptions & { search?: string } = {}): Promise<Pagina<Marca>> {
 return request({ method: 'GET', path: rutaConsulta(contextoNegocio(negocioId) + '/marcas/opciones/', { page, search }), signal })
}
