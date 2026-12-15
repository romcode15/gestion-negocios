import { createServer as viteServer } from 'vite'
import { fileURLToPath } from 'node:url'
export const createHttpServer = viteServer
// Inyección exclusiva de pruebas: producción siempre importa el transporte HTTP.
export async function createServer(options = {}) {
  const server = await viteServer({ ...options, plugins: [...(options.plugins ?? []), {
    name: 'test-transport', enforce: 'pre',
    resolveId(source, importer) {
      if (source === './http' && importer?.replaceAll('\\', '/').endsWith('/src/api/client.ts'))
        return fileURLToPath(new URL('../doubles/transport.ts', import.meta.url))
    },
  }] })
  const load = server.ssrLoadModule.bind(server)
  server.ssrLoadModule = (path, ...args) => load(path.replace('/src/mocks/', '/tests/doubles/mocks/'), ...args)
  return server
}
