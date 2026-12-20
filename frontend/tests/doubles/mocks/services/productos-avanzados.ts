import { ApiException } from '../../../../src/api/errors'

// Mock de configuración de capacidades, atributos por categoría y registro de escrituras de productos (#137).
const CLAVES = ['marcas', 'fabricantes', 'atributos', 'presentaciones', 'codigos_barras', 'imagenes', 'documentos', 'lotes', 'vencimientos'] as const

const DEFINICIONES: Record<number, Array<Record<string, unknown>>> = {
  1: [
    { id: 1, negocio_id: 1, categoria_id: 1, codigo: 'fragil', etiqueta: 'Frágil', tipo: 'booleano', obligatorio: false, activo: true, opciones: [] },
    { id: 2, negocio_id: 1, categoria_id: 1, codigo: 'medida', etiqueta: 'Medida', tipo: 'decimal', obligatorio: false, activo: true, opciones: [] },
    { id: 3, negocio_id: 1, categoria_id: 1, codigo: 'material', etiqueta: 'Material', tipo: 'texto', obligatorio: false, activo: true, opciones: [] },
    {
      id: 4, negocio_id: 1, categoria_id: 1, codigo: 'color', etiqueta: 'Color', tipo: 'seleccion', obligatorio: false, activo: true,
      opciones: [{ id: 1, codigo: 'azul', etiqueta: 'Azul', activo: true }, { id: 2, codigo: 'rojo', etiqueta: 'Rojo', activo: false }],
    },
  ],
  4: [
    { id: 5, negocio_id: 1, categoria_id: 4, codigo: 'lote_proveedor', etiqueta: 'Lote del proveedor', tipo: 'texto', obligatorio: true, activo: true, opciones: [] },
  ],
}

interface PresentacionMock { id: number; negocio_id: number; producto_id: number; nombre: string; factor: string; precio_venta: string; codigo_barras: string | null; activo: boolean; usada: boolean }
const presentacionesSemilla = (): PresentacionMock[] => [
  { id: 1, negocio_id: 1, producto_id: 1, nombre: 'Caja', factor: '12', precio_venta: '20.00', codigo_barras: '7701', activo: true, usada: true },
]
let presentaciones: PresentacionMock[] = presentacionesSemilla()
const escriturasPresentaciones: Array<{ metodo: string; ruta: string; body: unknown }> = []

export function escriturasDePresentaciones() {
  return escriturasPresentaciones.map((e) => ({ ...e }))
}

const porNegocio = new Map<number, Record<string, boolean>>()
const escrituras: Array<{ metodo: string; ruta: string; body: unknown }> = []
let errorAtributos: string | null = null

function capacidades(negocioId: number): Record<string, boolean> {
  return porNegocio.get(negocioId) ?? Object.fromEntries(CLAVES.map((k) => [k, false]))
}

export function reiniciarProductosAvanzados() {
  porNegocio.clear()
  escrituras.length = 0
  presentaciones = presentacionesSemilla()
  escriturasPresentaciones.length = 0
  errorAtributos = null
}

export function configurarCapacidadesProductos(negocioId: number, parcial: Partial<Record<(typeof CLAVES)[number], boolean>>) {
  porNegocio.set(negocioId, { ...capacidades(negocioId), ...parcial })
}

// Hace que la siguiente escritura de producto falle con un error de atributos del servidor.
export function configurarErrorAtributos(mensaje: string | null) {
  errorAtributos = mensaje
}

export function escriturasDeProductos() {
  return escrituras.map((e) => ({ ...e }))
}

export function resolverProductosAvanzados(method: string, body: unknown, pathname: string): { handled: boolean; value?: unknown } {
  const pres = pathname.match(/^\/negocios\/(\d+)\/productos\/(\d+)\/presentaciones\/(?:(\d+)\/)?$/)
  if (pres) {
    const negocioId = Number(pres[1])
    const productoId = Number(pres[2])
    const presId = pres[3] ? Number(pres[3]) : null
    const delNegocio = presentaciones.filter((p) => p.negocio_id === negocioId && p.producto_id === productoId)
    if (method === 'GET' && presId === null) return { handled: true, value: { count: delNegocio.length, next: null, previous: null, results: delNegocio } }
    if (method === 'GET') {
      const encontrada = delNegocio.find((p) => p.id === presId)
      if (!encontrada) throw new ApiException('not_found', 'La presentación no existe.', {}, 404)
      return { handled: true, value: encontrada }
    }
    if (method === 'POST' || method === 'PATCH') {
      escriturasPresentaciones.push({ metodo: method, ruta: pathname, body: structuredClone(body ?? null) })
      const datos = (body ?? {}) as Partial<PresentacionMock>
      const codigo = datos.codigo_barras
      if (typeof codigo === 'string' && presentaciones.some((p) => p.negocio_id === negocioId && p.codigo_barras === codigo && p.id !== presId)) {
        throw new ApiException('validation_error', 'Revisa los campos indicados.', { codigo_barras: ['Ese código de barras ya existe en este negocio.'] }, 400)
      }
      if (method === 'POST') {
        const nueva: PresentacionMock = { id: Math.max(0, ...presentaciones.map((p) => p.id)) + 1, negocio_id: negocioId, producto_id: productoId, nombre: String(datos.nombre), factor: String(datos.factor), precio_venta: String(datos.precio_venta), codigo_barras: (datos.codigo_barras as string | null | undefined) ?? null, activo: true, usada: false }
        presentaciones.push(nueva)
        return { handled: true, value: nueva }
      }
      const actual = delNegocio.find((p) => p.id === presId)
      if (!actual) throw new ApiException('not_found', 'La presentación no existe.', {}, 404)
      if ('factor' in datos && actual.usada && datos.factor !== actual.factor) {
        throw new ApiException('conflict', 'El factor de esta presentación ya se usó y no puede cambiar.', {}, 409)
      }
      Object.assign(actual, datos)
      return { handled: true, value: actual }
    }
  }

  const cfg = pathname.match(/^\/negocios\/(\d+)\/configuracion\/productos\/$/)
  // Las suites F4 preparan configuración; las regresiones F2 conservan su contrato histórico.
  if (cfg && method === 'GET' && porNegocio.has(Number(cfg[1]))) {
    const negocioId = Number(cfg[1])
    const unidades_disponibles = [
      ['unidad', 'Unidad', 'conteo', '1.000000'], ['kg', 'Kilogramo', 'masa', '1.000000'], ['g', 'Gramo', 'masa', '0.001000'],
      ['litro', 'Litro', 'volumen', '1.000000'], ['ml', 'Mililitro', 'volumen', '0.001000'], ['m', 'Metro', 'longitud', '1.000000'],
      ['cm', 'Centímetro', 'longitud', '0.010000'], ['mm', 'Milímetro', 'longitud', '0.001000'], ['m2', 'Metro cuadrado', 'superficie', '1.000000'], ['m3', 'Metro cúbico', 'volumen', '1000.000000'],
    ].map(([codigo, nombre, dimension, factor_referencia]) => ({ codigo, nombre, dimension, factor_referencia }))
    return { handled: true, value: { negocio_id: negocioId, version: porNegocio.has(negocioId) ? 1 : 0, unidades_habilitadas: ['unidad', 'kg', 'litro'], dias_alerta_vencimiento: 30, unidades_disponibles, ...capacidades(negocioId) } }
  }

  const attrs = pathname.match(/^\/negocios\/(\d+)\/categorias\/(\d+)\/atributos\/opciones\/$/)
  if (attrs && method === 'GET') {
    const defs = DEFINICIONES[Number(attrs[2])] ?? []
    return { handled: true, value: { count: defs.length, next: null, previous: null, results: defs } }
  }

  if (/^\/negocios\/\d+\/productos\/(\d+\/)?$/.test(pathname) && (method === 'POST' || method === 'PATCH')) {
    escrituras.push({ metodo: method, ruta: pathname, body: structuredClone(body ?? null) })
    if (errorAtributos) {
      const mensaje = errorAtributos
      errorAtributos = null
      throw new ApiException('validation_error', 'Revisa los campos indicados.', { atributos: [mensaje] }, 400)
    }
  }
  return { handled: false }
}
