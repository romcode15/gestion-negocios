// Doble exclusivo de pruebas: cada test decide la respuesta de cada solicitud.
// Producción siempre importa src/api/http.ts.
import type { ApiRequest, Transport } from '../../src/api/contracts'

type Manejador = (request: ApiRequest) => Promise<unknown>
let manejador: Manejador = async (request) => { throw new Error('Sin respuesta preparada para ' + request.method + ' ' + request.path) }
export const solicitudes: ApiRequest[] = []

export function responderCon(siguiente: Manejador) { manejador = siguiente }

export const httpTransport: Transport = {
  async request<T>(request: ApiRequest): Promise<T> {
    solicitudes.push(request)
    request.signal?.throwIfAborted()
    return structuredClone(await manejador(request)) as T
  },
}
