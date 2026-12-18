import { ApiException } from '../../../../src/api/errors'

interface NombradoMock { id: number; negocio_id: number; nombre: string; activo: boolean }
interface ContextoCatalogos { autorizar: (codes: string[], negocioId: number) => void }

const estado = {
  marcas: [] as NombradoMock[],
  fabricantes: [] as NombradoMock[],
  capacidadMarcas: true,
}

export function reiniciarCatalogos() {
  estado.marcas = []
  estado.fabricantes = []
  estado.capacidadMarcas = true
}

export function configurarCapacidadMarcas(habilitada: boolean) {
  estado.capacidadMarcas = habilitada
}

function fail(code: string, detail: string, status: number, errors: Record<string, string[]> = {}): never {
  throw new ApiException(code, detail, errors, status)
}

function invalidField(field: string, message: string): never {
  return fail('validation_error', 'Revisa los campos indicados.', 400, { [field]: [message] })
}

function nombreDe(body: unknown): string {
  const nombre = (body as { nombre?: unknown } | undefined)?.nombre
  if (typeof nombre !== 'string' || !nombre.trim() || nombre.trim().length > 150) return invalidField('nombre', 'Texto requerido o longitud fuera de rango.')
  return nombre.trim()
}

function pagina<T>(results: T[]) {
  return { count: results.length, next: null, previous: null, results }
}

// Simula las rutas de marcas y fabricantes del backend; devuelve handled=false si la ruta no es suya.
export function resolverCatalogos(method: string, body: unknown, pathname: string, ctx: ContextoCatalogos): { handled: boolean; value?: unknown } {
  const match = pathname.match(/^\/negocios\/(\d+)\/(marcas|fabricantes)\/(?:(\d+)\/|(opciones)\/)?$/)
  if (!match) return { handled: false }
  const negocioId = Number(match[1])
  const recurso = match[2] as 'marcas' | 'fabricantes'
  const singular = recurso === 'marcas' ? 'marca' : 'fabricante'
  const lista = recurso === 'marcas' ? estado.marcas : estado.fabricantes
  const detalle = match[3] ? Number(match[3]) : undefined
  const handled = (value: unknown) => ({ handled: true, value })

  if (match[4]) {
    ctx.autorizar(['crear_producto', 'editar_producto', 'crear_' + singular, 'editar_' + singular], negocioId)
    if (method !== 'GET') fail('method_not_allowed', 'Método no permitido.', 405)
    return handled(pagina(lista.filter((i) => i.negocio_id === negocioId && i.activo).map(({ id, negocio_id, nombre }) => ({ id, negocio_id, nombre }))))
  }

  if (detalle === undefined) {
    if (method === 'GET') {
      ctx.autorizar(['listar_' + recurso], negocioId)
      return handled(pagina(lista.filter((i) => i.negocio_id === negocioId).sort((a, b) => a.id - b.id)))
    }
    if (method === 'POST') {
      ctx.autorizar(['crear_' + singular], negocioId)
      if (recurso === 'marcas' && !estado.capacidadMarcas) {
        fail('validation_error', 'Revisa los campos indicados.', 400, { non_field_errors: ['La capacidad de marcas está deshabilitada. Habilítala en Configuración antes de crear registros.'] })
      }
      const nombre = nombreDe(body)
      if (lista.some((i) => i.negocio_id === negocioId && i.nombre === nombre)) {
        invalidField('nombre', `Ya existe una ${singular} con ese nombre en este negocio, incluso entre los inactivos.`)
      }
      const nuevo: NombradoMock = { id: Math.max(0, ...lista.map((i) => i.id)) + 1, negocio_id: negocioId, nombre, activo: true }
      lista.push(nuevo)
      return handled(nuevo)
    }
    fail('method_not_allowed', 'Método no permitido.', 405)
  }

  const existente = lista.find((i) => i.negocio_id === negocioId && i.id === detalle)
  if (!existente) fail('not_found', 'Recurso no disponible en este contexto.', 404)
  if (method === 'GET') {
    ctx.autorizar(['listar_' + recurso, 'editar_' + singular], negocioId)
    return handled(existente)
  }
  if (method === 'PATCH') {
    ctx.autorizar(['editar_' + singular], negocioId)
    const input = (body ?? {}) as { nombre?: unknown; activo?: unknown }
    if (input.nombre !== undefined) {
      const nombre = nombreDe(input)
      if (lista.some((i) => i.negocio_id === negocioId && i.id !== existente.id && i.nombre === nombre)) {
        invalidField('nombre', `Ya existe una ${singular} con ese nombre en este negocio, incluso entre los inactivos.`)
      }
      existente.nombre = nombre
    }
    if (input.activo !== undefined) {
      if (typeof input.activo !== 'boolean') invalidField('activo', 'Envía un booleano.')
      existente.activo = input.activo as boolean
    }
    return handled(existente)
  }
  fail('method_not_allowed', 'Método no permitido.', 405)
}
