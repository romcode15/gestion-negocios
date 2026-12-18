import { ApiException } from '../../../../src/api/errors'

// Mock de archivos privados de producto (#139). Reproduce las reglas de #126:
// MIME y tamaño por tipo, máximo 5 activos por tipo, idempotencia por clave y permisos.
type Tipo = 'imagen' | 'documento'
interface ArchivoMock { id: number; negocio_id: number; producto_id: number; nombre_original: string; tipo: Tipo; mime: string; tamano: number; sha256: string; activo: boolean; creado_en: string; huella: string; contenido: Blob }
export interface ArchivoPublico { id: number; negocio_id: number; producto_id: number; nombre_original: string; tipo: Tipo; mime: string; tamano: number; sha256: string; activo: boolean; creado_en: string }

const REGLAS: Record<Tipo, { mimes: string[]; maximo: number }> = {
  imagen: { mimes: ['image/jpeg', 'image/png', 'image/webp'], maximo: 5 * 1024 * 1024 },
  documento: { mimes: ['application/pdf'], maximo: 10 * 1024 * 1024 },
}
const MAXIMO_ACTIVOS = 5
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

let archivos: ArchivoMock[] = []
let siguiente = 1
const claves = new Map<string, number>()

export function reiniciarArchivosProducto() {
  archivos = []; siguiente = 1; claves.clear()
}

function fail(code: string, detail: string, status: number, errors: Record<string, string[]> = {}): never {
  throw new ApiException(code, detail, errors, status)
}
const invalido = (campo: string, mensaje: string): never => fail('validation_error', 'Revisa los campos indicados.', 400, { [campo]: [mensaje] })
const publico = ({ contenido: _c, huella: _h, ...resto }: ArchivoMock): ArchivoPublico => resto

interface Contexto {
  autorizar(codigos: string[], negocioId: number): void
  productoExiste(negocioId: number, productoId: number): boolean
}

export function resolverArchivosProducto(method: string, body: unknown, pathname: string, ctx: Contexto): { handled: boolean; value?: unknown } {
  const lista = pathname.match(/^\/negocios\/(\d+)\/productos\/(\d+)\/archivos\/$/)
  const detalle = pathname.match(/^\/negocios\/(\d+)\/productos\/(\d+)\/archivos\/(\d+)\/(contenido\/)?$/)
  if (!lista && !detalle) return { handled: false }
  const m = lista ?? detalle!
  const negocioId = Number(m[1]), productoId = Number(m[2])
  const lectura = ['listar_productos', 'editar_producto']
  ctx.autorizar(method === 'GET' ? lectura : ['editar_producto'], negocioId)
  if (!ctx.productoExiste(negocioId, productoId)) fail('not_found', 'Producto no disponible.', 404)
  const delNegocio = (a: ArchivoMock) => a.negocio_id === negocioId && a.producto_id === productoId

  if (lista && method === 'GET') {
    return { handled: true, value: { count: archivos.filter(delNegocio).length, next: null, previous: null, results: archivos.filter(delNegocio).map(publico) } }
  }
  if (lista && method === 'POST') {
    const form = body as FormData
    const tipo = form.get('tipo'), archivo = form.get('archivo'), clave = form.get('clave_operacion')
    if (tipo !== 'imagen' && tipo !== 'documento') return invalido('tipo', 'Selecciona un tipo válido.')
    if (typeof clave !== 'string' || !UUID.test(clave)) return invalido('clave_operacion', 'Envía una clave UUID válida.')
    if (!(archivo instanceof File)) return invalido('archivo', 'Selecciona un archivo.')
    const reglas = REGLAS[tipo]
    if (!reglas.mimes.includes(archivo.type)) return invalido('archivo', 'Formato no permitido para este tipo.')
    if (archivo.size === 0) return invalido('archivo', 'El archivo está vacío.')
    if (archivo.size > reglas.maximo) return invalido('archivo', 'El archivo supera el tamaño máximo permitido.')
    const huella = [tipo, archivo.name, archivo.type, archivo.size].join('|')
    const previo = claves.get(clave)
    if (previo !== undefined) {
      const existente = archivos.find((a) => a.id === previo)
      if (existente && existente.huella === huella && existente.producto_id === productoId) return { handled: true, value: publico(existente) }
      return fail('conflict', 'La clave de operación ya se usó con otro contenido.', 409)
    }
    const activos = archivos.filter((a) => delNegocio(a) && a.tipo === tipo && a.activo).length
    if (activos >= MAXIMO_ACTIVOS) return invalido('tipo', 'Ya hay 5 archivos activos de este tipo.')
    const nuevo: ArchivoMock = {
      id: siguiente++, negocio_id: negocioId, producto_id: productoId, nombre_original: archivo.name, tipo, mime: archivo.type,
      tamano: archivo.size, sha256: 'mock'.padEnd(64, '0'), activo: true, creado_en: '2026-12-18T10:00:00Z', huella, contenido: archivo,
    }
    archivos.push(nuevo); claves.set(clave, nuevo.id)
    return { handled: true, value: publico(nuevo) }
  }

  const id = detalle ? Number(detalle[3]) : NaN
  const archivo = archivos.find((a) => a.id === id && delNegocio(a))
  if (!archivo) return fail('not_found', 'Archivo no disponible.', 404)
  if (detalle && detalle[4] && method === 'GET') {
    if (!archivo.activo) ctx.autorizar(['editar_producto'], negocioId)
    return { handled: true, value: archivo.contenido }
  }
  if (detalle && !detalle[4] && method === 'GET') return { handled: true, value: publico(archivo) }
  if (detalle && !detalle[4] && method === 'PATCH') {
    const input = body as Record<string, unknown>
    if (typeof input?.activo !== 'boolean' || Object.keys(input).some((k) => k !== 'activo')) return invalido('activo', 'Solo se puede cambiar el estado activo.')
    if (input.activo && !archivo.activo) {
      const activos = archivos.filter((a) => delNegocio(a) && a.tipo === archivo.tipo && a.activo).length
      if (activos >= MAXIMO_ACTIVOS) return invalido('activo', 'Ya hay 5 archivos activos de este tipo.')
    }
    archivo.activo = input.activo
    return { handled: true, value: publico(archivo) }
  }
  return fail('not_found', 'Recurso no disponible.', 404)
}
