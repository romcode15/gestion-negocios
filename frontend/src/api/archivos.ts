import type { RequestOptions } from './contracts'

export interface ArchivoTemporal { url: string; liberar: () => void }
// El consumidor libera al cerrar/reemplazar/desmontar. El contexto también
// puede revocar automáticamente su URL pasando el AbortSignal de la consulta.
export function crearArchivoTemporal(blob: Blob, { signal }: RequestOptions = {}): ArchivoTemporal {
  signal?.throwIfAborted()
  const url = URL.createObjectURL(blob)
  let liberado = false
  function liberar() {
    if (liberado) return
    liberado = true
    URL.revokeObjectURL(url)
    signal?.removeEventListener('abort', liberar)
  }
  signal?.addEventListener('abort', liberar, { once: true })
  return { url, liberar }
}
