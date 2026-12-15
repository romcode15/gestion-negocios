import { request, contextoNegocio } from '../../api/client'
import { rutaConsulta, idRuta } from '../../api/query'
import type { ListOptions, RequestOptions } from '../../api/contracts'
import type { Pagina } from '../../api/types'
import type { Categoria, CategoriaOpcion, FiltrosCategorias, CrearCategoriaSolicitud, ActualizarCategoriaSolicitud } from './types'
import type { ActualizarAtributoSolicitud, CrearAtributoSolicitud, DefinicionAtributo, FiltrosAtributos } from './atributos'
export function listarCategorias(negocioId: number, { signal, page = 1, ...filters }: ListOptions & FiltrosCategorias = {}): Promise<Pagina<Categoria>> {
  return request({ method: 'GET', path: rutaConsulta(contextoNegocio(negocioId) + '/categorias/', { page, ...filters }), signal })
}
export function obtenerCategoria(negocioId: number, id: number, options: RequestOptions = {}): Promise<Categoria> {
  return request({ method: 'GET', path: contextoNegocio(negocioId) + '/categorias/' + idRuta(id) + '/', ...options })
}
export function crearCategoria(negocioId: number, input: CrearCategoriaSolicitud, options: RequestOptions = {}): Promise<Categoria> {
  return request({ method: 'POST', path: contextoNegocio(negocioId) + '/categorias/', body: input, ...options })
}
export function actualizarCategoria(negocioId: number, id: number, input: ActualizarCategoriaSolicitud, options: RequestOptions = {}): Promise<Categoria> {
  return request({ method: 'PATCH', path: contextoNegocio(negocioId) + '/categorias/' + idRuta(id) + '/', body: input, ...options })
}
export function listarCategoriasOpciones(negocioId: number, { signal, page = 1, ...filters }: ListOptions & { search?: string } = {}): Promise<Pagina<CategoriaOpcion>> {
  return request({ method: 'GET', path: rutaConsulta(contextoNegocio(negocioId) + '/categorias/opciones/', { page, ...filters }), signal })
}

function rutaAtributos(negocioId: number, categoriaId: number) { return contextoNegocio(negocioId) + '/categorias/' + idRuta(categoriaId) + '/atributos/' }
export function listarAtributos(negocioId: number, categoriaId: number, { signal, page = 1, ...filters }: ListOptions & FiltrosAtributos = {}): Promise<Pagina<DefinicionAtributo>> {
  return request({ method: 'GET', path: rutaConsulta(rutaAtributos(negocioId, categoriaId), { page, ...filters }), signal })
}
export function listarAtributosOpciones(negocioId: number, categoriaId: number, { signal, page = 1, search, tipo, obligatorio }: ListOptions & Omit<FiltrosAtributos, 'activo'> = {}): Promise<Pagina<DefinicionAtributo>> {
  return request({ method: 'GET', path: rutaConsulta(rutaAtributos(negocioId, categoriaId) + 'opciones/', { page, search, tipo, obligatorio }), signal })
}
export function obtenerAtributo(negocioId: number, categoriaId: number, id: number, options: RequestOptions = {}): Promise<DefinicionAtributo> {
  return request({ method: 'GET', path: rutaAtributos(negocioId, categoriaId) + idRuta(id) + '/', ...options })
}
export function crearAtributo(negocioId: number, categoriaId: number, input: CrearAtributoSolicitud, options: RequestOptions = {}): Promise<DefinicionAtributo> {
  return request({ method: 'POST', path: rutaAtributos(negocioId, categoriaId), body: input, ...options })
}
export function actualizarAtributo(negocioId: number, categoriaId: number, id: number, input: ActualizarAtributoSolicitud, options: RequestOptions = {}): Promise<DefinicionAtributo> {
  return request({ method: 'PATCH', path: rutaAtributos(negocioId, categoriaId) + idRuta(id) + '/', body: input, ...options })
}
