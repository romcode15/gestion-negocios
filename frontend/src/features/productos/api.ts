import { request, contextoNegocio } from '../../api/client'
import { rutaConsulta, idRuta } from '../../api/query'
import type { ListOptions, RequestOptions } from '../../api/contracts'
import type { Pagina } from '../../api/types'
import type { Producto, ProductoOpcion, FiltrosProductos, CrearProductoSolicitud, ActualizarProductoSolicitud } from './types'
import type { ProductoOperacion } from './types'
import type { Presentacion, CrearPresentacionSolicitud, ActualizarPresentacionSolicitud, FiltrosPresentaciones } from './presentaciones'
import type { ArchivoProducto, SubirArchivoProductoSolicitud, ActualizarArchivoProductoSolicitud, FiltrosArchivosProducto } from './archivos'
export function listarProductos(negocioId: number, { signal, page = 1, ...filters }: ListOptions & FiltrosProductos = {}): Promise<Pagina<Producto>> {
  return request({ method: 'GET', path: rutaConsulta(contextoNegocio(negocioId) + '/productos/', { page, ...filters }), signal })
}
export function obtenerProducto(negocioId: number, id: number, options: RequestOptions = {}): Promise<Producto> {
  return request({ method: 'GET', path: contextoNegocio(negocioId) + '/productos/' + idRuta(id) + '/', ...options })
}
export function crearProducto(negocioId: number, input: CrearProductoSolicitud, options: RequestOptions = {}): Promise<Producto> {
  return request({ method: 'POST', path: contextoNegocio(negocioId) + '/productos/', body: input, ...options })
}
export function actualizarProducto(negocioId: number, id: number, input: ActualizarProductoSolicitud, options: RequestOptions = {}): Promise<Producto> {
  return request({ method: 'PATCH', path: contextoNegocio(negocioId) + '/productos/' + idRuta(id) + '/', body: input, ...options })
}
export function listarProductosOpciones(negocioId: number, { signal, page = 1, ...filters }: ListOptions & { search?: string } = {}): Promise<Pagina<ProductoOpcion>> {
  return request({ method: 'GET', path: rutaConsulta(contextoNegocio(negocioId) + '/productos/opciones/', { page, ...filters }), signal })
}

function rutaProducto(negocioId: number, productoId: number) { return contextoNegocio(negocioId) + '/productos/' + idRuta(productoId) + '/' }
export function obtenerProductoOperacion(negocioId: number, productoId: number, options: RequestOptions = {}): Promise<ProductoOperacion> {
  return request({ method: 'GET', path: contextoNegocio(negocioId) + '/productos/opciones/' + idRuta(productoId) + '/', ...options })
}
export function listarPresentaciones(negocioId: number, productoId: number, { signal, page = 1, ...filters }: ListOptions & FiltrosPresentaciones = {}): Promise<Pagina<Presentacion>> {
  return request({ method: 'GET', path: rutaConsulta(rutaProducto(negocioId, productoId) + 'presentaciones/', { page, ...filters }), signal })
}
export function listarPresentacionesOpciones(negocioId: number, productoId: number, { signal, page = 1, search }: ListOptions & { search?: string } = {}): Promise<Pagina<Presentacion>> {
  return request({ method: 'GET', path: rutaConsulta(rutaProducto(negocioId, productoId) + 'presentaciones/opciones/', { page, search }), signal })
}
export function obtenerPresentacion(negocioId: number, productoId: number, id: number, options: RequestOptions = {}): Promise<Presentacion> {
  return request({ method: 'GET', path: rutaProducto(negocioId, productoId) + 'presentaciones/' + idRuta(id) + '/', ...options })
}
export function crearPresentacion(negocioId: number, productoId: number, input: CrearPresentacionSolicitud, options: RequestOptions = {}): Promise<Presentacion> {
  return request({ method: 'POST', path: rutaProducto(negocioId, productoId) + 'presentaciones/', body: input, ...options })
}
export function actualizarPresentacion(negocioId: number, productoId: number, id: number, input: ActualizarPresentacionSolicitud, options: RequestOptions = {}): Promise<Presentacion> {
  return request({ method: 'PATCH', path: rutaProducto(negocioId, productoId) + 'presentaciones/' + idRuta(id) + '/', body: input, ...options })
}
export function listarArchivosProducto(negocioId: number, productoId: number, { signal, page = 1, ...filters }: ListOptions & FiltrosArchivosProducto = {}): Promise<Pagina<ArchivoProducto>> {
  return request({ method: 'GET', path: rutaConsulta(rutaProducto(negocioId, productoId) + 'archivos/', { page, ...filters }), signal })
}
export function obtenerArchivoProducto(negocioId: number, productoId: number, id: number, options: RequestOptions = {}): Promise<ArchivoProducto> {
  return request({ method: 'GET', path: rutaProducto(negocioId, productoId) + 'archivos/' + idRuta(id) + '/', ...options })
}
export function subirArchivoProducto(negocioId: number, productoId: number, input: SubirArchivoProductoSolicitud, options: RequestOptions = {}): Promise<ArchivoProducto> {
  const body = new FormData()
  body.append('archivo', input.archivo)
  body.append('tipo', input.tipo)
  body.append('clave_operacion', input.clave_operacion)
  return request({ method: 'POST', path: rutaProducto(negocioId, productoId) + 'archivos/', body, ...options })
}
export function actualizarArchivoProducto(negocioId: number, productoId: number, id: number, input: ActualizarArchivoProductoSolicitud, options: RequestOptions = {}): Promise<ArchivoProducto> {
  return request({ method: 'PATCH', path: rutaProducto(negocioId, productoId) + 'archivos/' + idRuta(id) + '/', body: input, ...options })
}
export function descargarArchivoProducto(negocioId: number, productoId: number, id: number, options: RequestOptions = {}): Promise<Blob> {
  return request({ method: 'GET', path: rutaProducto(negocioId, productoId) + 'archivos/' + idRuta(id) + '/contenido/', responseType: 'blob', ...options })
}
