import type { ApiRequest } from './contracts'
import { httpTransport } from './http'
import { ApiException } from './errors'
import { notificarErrorApi } from './events'
export async function request<T>(options: ApiRequest): Promise<T> {
  try {
    const result = await httpTransport.request<T>(options)
    options.signal?.throwIfAborted()
    return result
  } catch (error) {
    options.signal?.throwIfAborted()
    if (error instanceof ApiException) notificarErrorApi(error)
    throw error
  }
}
export function rutaPagina(path: string, page = 1): string {
  if (!Number.isInteger(page) || page < 1) throw new ApiException('validation_error', 'Página inválida.', { page: ['Usa un entero positivo.'] }, 400)
  return path + '?page=' + page
}
export function contextoNegocio(id: number): string {
  if (!Number.isSafeInteger(id) || id <= 0) throw new ApiException('validation_error', 'Negocio inválido.', { negocio_id: ['Usa un ID positivo.'] }, 400)
  return '/negocios/' + id
}
