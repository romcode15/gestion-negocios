import type { CrearProductoSolicitud } from '../../features/productos/types'
import type { CapacidadesProductos } from '../../features/configuracion/types'
export type CamposOpcionalesProducto = Pick<CrearProductoSolicitud, 'marca_id' | 'fabricante_id' | 'codigo_barras' | 'atributos' | 'control_lotes' | 'control_vencimiento'>
// Construir el payload de alta con estos extras; no reenviar estado oculto.
// En PATCH, omitir conserva historial. No convertir una capacidad apagada en null.
export function camposOpcionalesProducto(configuracion: CapacidadesProductos, permitido: boolean, valores: CamposOpcionalesProducto): CamposOpcionalesProducto {
  const salida: CamposOpcionalesProducto = {}
  if (!permitido) return salida
  if (configuracion.marcas && valores.marca_id !== undefined) salida.marca_id = valores.marca_id
  if (configuracion.fabricantes && valores.fabricante_id !== undefined) salida.fabricante_id = valores.fabricante_id
  if (configuracion.codigos_barras && valores.codigo_barras !== undefined) salida.codigo_barras = valores.codigo_barras
  if (configuracion.atributos && valores.atributos !== undefined) salida.atributos = valores.atributos
  if (configuracion.lotes && valores.control_lotes !== undefined) salida.control_lotes = valores.control_lotes
  if (configuracion.lotes && configuracion.vencimientos && valores.control_vencimiento !== undefined) salida.control_vencimiento = valores.control_vencimiento
  return salida
}
