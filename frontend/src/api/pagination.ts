import type { Pagina } from './types'
import { ApiException } from './errors'
export async function leerTodasLasPaginas<T>(cargar: (page: number) => Promise<Pagina<T>>, signal?: AbortSignal): Promise<T[]> {
  const results: T[] = [], enlaces = new Set<string>()
  for (let page = 1; ; page++) {
    signal?.throwIfAborted()
    const pagina = await cargar(page)
    signal?.throwIfAborted()
    results.push(...pagina.results)
    if (pagina.next === null) return results
    if (!pagina.results.length || enlaces.has(pagina.next)) throw new ApiException('invalid_response', 'La paginación no avanza.')
    enlaces.add(pagina.next)
  }
}
