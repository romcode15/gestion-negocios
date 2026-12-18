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
    { id: 5, negocio_id: 1, categoria_id: 4, codigo: 'lote_proveedor', etiqueta: 'Lote del proveedor', tipo: 'texto', obligatorio: false, activo: true, opciones: [] },
  ],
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
  const cfg = pathname.match(/^\/negocios\/(\d+)\/configuracion\/productos\/$/)
  // Solo responde si la prueba configuró el negocio; sin eso la ruta sigue sin existir, como antes.
  if (cfg && method === 'GET' && porNegocio.has(Number(cfg[1]))) {
    const negocioId = Number(cfg[1])
    return { handled: true, value: { negocio_id: negocioId, version: 1, unidades_habilitadas: ['unidad', 'kg', 'litro'], dias_alerta_vencimiento: 30, unidades_disponibles: [], ...capacidades(negocioId) } }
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
