import { request, contextoNegocio } from '../../api/client'
import { rutaConsulta, idRuta } from '../../api/query'
import type { ListOptions, RequestOptions } from '../../api/contracts'
import type { Pagina } from '../../api/types'
import type { Existencia, FiltrosExistencias } from './types'
import type { LoteSaldo, FiltrosLotes, FiltrosVencimientos, TransicionLotes, TransicionarLotesSolicitud } from './lotes'
export function listarExistencias(negocioId: number, { signal, page = 1, ...filters }: ListOptions & FiltrosExistencias = {}): Promise<Pagina<Existencia>> {
  return request({ method: 'GET', path: rutaConsulta(contextoNegocio(negocioId) + '/existencias/', { page, ...filters }), signal })
}
export function obtenerExistencia(negocioId: number, productoId: number, options: RequestOptions = {}): Promise<Existencia> {
  return request({ method: 'GET', path: contextoNegocio(negocioId) + '/existencias/' + idRuta(productoId) + '/', ...options })
}
function rutaLotes(negocioId: number, productoId: number) { return contextoNegocio(negocioId) + '/productos/' + idRuta(productoId) + '/' }
export function listarLotes(negocioId: number, productoId: number, { signal, page = 1, ...filters }: ListOptions & FiltrosLotes = {}): Promise<Pagina<LoteSaldo>> {
  return request({ method: 'GET', path: rutaConsulta(rutaLotes(negocioId, productoId) + 'lotes/', { page, ...filters }), signal })
}
export function obtenerLote(negocioId: number, productoId: number, id: number, options: RequestOptions = {}): Promise<LoteSaldo> {
  return request({ method: 'GET', path: rutaLotes(negocioId, productoId) + 'lotes/' + idRuta(id) + '/', ...options })
}
export function listarVencimientos(negocioId: number, { signal, page = 1, ...filters }: ListOptions & FiltrosVencimientos = {}): Promise<Pagina<LoteSaldo>> {
  return request({ method: 'GET', path: rutaConsulta(contextoNegocio(negocioId) + '/vencimientos/', { page, ...filters }), signal })
}
export function obtenerTransicionLotes(negocioId: number, productoId: number, options: RequestOptions = {}): Promise<TransicionLotes> {
  return request({ method: 'GET', path: rutaLotes(negocioId, productoId) + 'transicion-lotes/', ...options })
}
export function transicionarLotes(negocioId: number, productoId: number, input: TransicionarLotesSolicitud, options: RequestOptions = {}): Promise<TransicionLotes> {
  return request({ method: 'POST', path: rutaLotes(negocioId, productoId) + 'transicion-lotes/', body: input, ...options })
}
