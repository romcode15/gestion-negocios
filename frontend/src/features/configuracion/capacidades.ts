import type { Unidad } from '../productos/types'
import type { ActualizarConfiguracionProductosSolicitud, CapacidadesProductos, ConfiguracionProductos, DimensionUnidad } from './types'

export type Capacidad = keyof CapacidadesProductos
// Destinos de navegación existentes. Diana agrega 'marcas'/'fabricantes' al
// crear sus módulos (#136); aquí solo se referencian rutas ya registradas.
export type ModuloCatalogo = 'categorias' | 'productos' | 'existencias' | 'marcas' | 'fabricantes'

export interface DescripcionCapacidad {
  codigo: Capacidad
  nombre: string
  descripcion: string
  requiere?: Capacidad
  administracion?: ModuloCatalogo
}

// Capacidades genéricas: no hay perfiles por tipo de negocio ni nombres de
// negocios como condición. El orden coincide con el contrato B1.
export const CAPACIDADES: readonly DescripcionCapacidad[] = [
  { codigo: 'marcas', nombre: 'Marcas', descripcion: 'Permite asociar una marca opcional a cada producto.', administracion: 'marcas' },
  { codigo: 'fabricantes', nombre: 'Fabricantes o laboratorios', descripcion: 'Permite asociar un fabricante o laboratorio opcional a cada producto.', administracion: 'fabricantes' },
  { codigo: 'atributos', nombre: 'Atributos por categoría', descripcion: 'Campos tipados (texto, decimal, sí/no, selección) definidos dentro de cada categoría.', administracion: 'categorias' },
  { codigo: 'presentaciones', nombre: 'Presentaciones', descripcion: 'Formas de venta o recepción con factor respecto de la unidad base y precio propio.', administracion: 'productos' },
  { codigo: 'codigos_barras', nombre: 'Códigos de barras', descripcion: 'Códigos de texto únicos en el negocio para productos y presentaciones; conservan ceros iniciales.', administracion: 'productos' },
  { codigo: 'imagenes', nombre: 'Imágenes', descripcion: 'Imágenes privadas JPEG, PNG o WebP de hasta 5 MiB asociadas al producto.', administracion: 'productos' },
  { codigo: 'documentos', nombre: 'Documentos', descripcion: 'Documentos PDF privados de hasta 10 MiB asociados al producto.', administracion: 'productos' },
  { codigo: 'lotes', nombre: 'Lotes', descripcion: 'Trazabilidad del stock por lote en recepciones, salidas, ajustes y ventas.', administracion: 'existencias' },
  { codigo: 'vencimientos', nombre: 'Vencimientos', descripcion: 'Fecha de vencimiento por lote, alertas y bloqueo de venta de lotes vencidos.', requiere: 'lotes', administracion: 'existencias' },
]

export const CODIGOS_CAPACIDAD = CAPACIDADES.map((c) => c.codigo)
export const DIMENSIONES: Record<DimensionUnidad, string> = {
  conteo: 'Conteo', masa: 'Masa', volumen: 'Volumen', longitud: 'Longitud', superficie: 'Superficie',
}

// Permisos solo administrativos: no habilitan la lectura de configuración (B1, conjunto C).
const SOLO_ADMINISTRATIVOS = new Set(['listar_roles', 'crear_rol', 'listar_membresias', 'crear_membresia', 'asignar_rol'])
export function puedeLeerConfiguracion(permisos: readonly string[] | undefined): boolean {
  return permisos?.some((codigo) => !SOLO_ADMINISTRATIVOS.has(codigo)) ?? false
}

export interface BorradorConfiguracion extends CapacidadesProductos {
  unidades_habilitadas: Unidad[]
  // Texto: conserva exactamente lo escrito aunque sea inválido.
  dias_alerta_vencimiento: string
}

export function crearBorrador(configuracion: ConfiguracionProductos): BorradorConfiguracion {
  const borrador = { unidades_habilitadas: [...configuracion.unidades_habilitadas], dias_alerta_vencimiento: String(configuracion.dias_alerta_vencimiento) } as BorradorConfiguracion
  for (const codigo of CODIGOS_CAPACIDAD) borrador[codigo] = configuracion[codigo]
  return borrador
}

function ordenarUnidades(configuracion: ConfiguracionProductos, unidades: readonly Unidad[]): Unidad[] {
  const elegidas = new Set(unidades)
  return configuracion.unidades_disponibles.map((u) => u.codigo).filter((codigo) => elegidas.has(codigo))
}

export function alternarUnidad(configuracion: ConfiguracionProductos, unidades: readonly Unidad[], codigo: Unidad): Unidad[] {
  const siguiente = unidades.includes(codigo) ? unidades.filter((u) => u !== codigo) : [...unidades, codigo]
  return ordenarUnidades(configuracion, siguiente)
}

const ENTERO = /^\d{1,3}$/
export function validarBorrador(borrador: BorradorConfiguracion): Record<string, string[]> {
  const errores: Record<string, string[]> = {}
  if (borrador.unidades_habilitadas.length === 0) errores.unidades_habilitadas = ['Habilita al menos una unidad.']
  if (borrador.vencimientos && !borrador.lotes) errores.vencimientos = ['Para controlar vencimientos habilita también lotes.']
  const dias = borrador.dias_alerta_vencimiento.trim()
  if (!ENTERO.test(dias) || Number(dias) > 365) errores.dias_alerta_vencimiento = ['Escribe un número entero de días entre 0 y 365.']
  return errores
}

// PATCH mínimo: solo lo modificado respecto de la versión leída. Omitir un
// campo conserva el valor del servidor; nunca se envía un estado completo
// supuesto que pueda pisar otra decisión.
export function construirCambios(configuracion: ConfiguracionProductos, borrador: BorradorConfiguracion): ActualizarConfiguracionProductosSolicitud {
  const cambios: ActualizarConfiguracionProductosSolicitud = { version_esperada: configuracion.version }
  const unidades = ordenarUnidades(configuracion, borrador.unidades_habilitadas)
  const actuales = ordenarUnidades(configuracion, configuracion.unidades_habilitadas)
  if (unidades.join() !== actuales.join()) cambios.unidades_habilitadas = unidades
  for (const codigo of CODIGOS_CAPACIDAD) if (borrador[codigo] !== configuracion[codigo]) cambios[codigo] = borrador[codigo]
  const dias = Number(borrador.dias_alerta_vencimiento.trim())
  if (dias !== configuracion.dias_alerta_vencimiento) cambios.dias_alerta_vencimiento = dias
  return cambios
}

export function hayCambios(cambios: ActualizarConfiguracionProductosSolicitud): boolean {
  return Object.keys(cambios).some((clave) => clave !== 'version_esperada')
}

// Reaplica cambios no guardados sobre una versión más reciente, solo cuando el
// usuario lo pide de forma explícita tras revisar un conflicto 409.
export function aplicarCambios(configuracion: ConfiguracionProductos, borrador: BorradorConfiguracion, cambios: ActualizarConfiguracionProductosSolicitud): BorradorConfiguracion {
  const siguiente = { ...borrador }
  if (cambios.unidades_habilitadas) siguiente.unidades_habilitadas = ordenarUnidades(configuracion, cambios.unidades_habilitadas)
  for (const codigo of CODIGOS_CAPACIDAD) if (cambios[codigo] !== undefined) siguiente[codigo] = cambios[codigo]
  if (cambios.dias_alerta_vencimiento !== undefined) siguiente.dias_alerta_vencimiento = String(cambios.dias_alerta_vencimiento)
  return siguiente
}

export function describirCambios(configuracion: ConfiguracionProductos, cambios: ActualizarConfiguracionProductosSolicitud): string[] {
  const lineas: string[] = []
  if (cambios.unidades_habilitadas) {
    const nombre = (codigo: Unidad) => configuracion.unidades_disponibles.find((u) => u.codigo === codigo)?.nombre ?? codigo
    lineas.push('Unidades habilitadas: ' + cambios.unidades_habilitadas.map(nombre).join(', '))
  }
  for (const capacidad of CAPACIDADES) {
    const valor = cambios[capacidad.codigo]
    if (valor !== undefined) lineas.push(capacidad.nombre + ': ' + (valor ? 'habilitar' : 'deshabilitar'))
  }
  if (cambios.dias_alerta_vencimiento !== undefined) lineas.push('Días de alerta de vencimiento: ' + cambios.dias_alerta_vencimiento)
  return lineas
}

export function claveConfiguracion(configuracion: Pick<ConfiguracionProductos, 'negocio_id' | 'version'>): string {
  return configuracion.negocio_id + ':' + configuracion.version
}
