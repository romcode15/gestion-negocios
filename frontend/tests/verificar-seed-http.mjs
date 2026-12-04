// Ejecutar mediante backend/tools/verificar_postgres.py --seed-desarrollo.
// Cliente de producción + proxy Vite + Django/PostgreSQL reales; sin respuestas simuladas.
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'

const target = process.env.INTEGRACION_API_URL
const password = process.env.SEED_DESARROLLO_PASSWORD
assert.ok(target && password && process.env.SEED_DESARROLLO_MANIFIESTO, 'Usa el verificador PostgreSQL con --seed-desarrollo.')
assert.equal(process.env.VITE_API_MODE, 'http')
const manifest = JSON.parse(process.env.SEED_DESARROLLO_MANIFIESTO)
const server = await createServer({
  envDir: false, appType: 'custom',
  server: { host: '127.0.0.1', port: 0, hmr: false, ws: false, proxy: { '/api': { target, changeOrigin: false } } },
})
await server.listen()
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
const dom = new JSDOM('', { url: origin })
const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
Object.defineProperty(globalThis, 'document', { configurable: true, value: dom.window.document })
const nativeFetch = globalThis.fetch
let requests = 0
globalThis.fetch = async (path, options = {}) => {
  assert.ok(typeof path === 'string' && path.startsWith('/api/v1/'))
  const headers = new Headers(options.headers)
  headers.set('Cookie', dom.cookieJar.getCookieStringSync(origin))
  headers.set('Origin', origin)
  const response = await nativeFetch(origin + path, { ...options, headers })
  for (const cookie of response.headers.getSetCookie()) dom.cookieJar.setCookieSync(cookie, origin)
  requests++
  return response
}
async function allPages(list, negocioId) {
  const rows = []
  for (let page = 1; ; page++) {
    const response = await list(negocioId, { page })
    rows.push(...response.results)
    if (!response.next) { assert.equal(rows.length, response.count); return rows }
    assert.ok(page < 100, 'La paginación no termina.')
  }
}
try {
  const auth = await server.ssrLoadModule('/src/features/auth/api.ts')
  const productos = await server.ssrLoadModule('/src/features/productos/api.ts')
  const ventas = await server.ssrLoadModule('/src/features/ventas/api.ts')
  let totalProducts = 0, totalSales = 0, cancelled = 0
  for (const [tipo, negocio] of Object.entries(manifest.negocios)) {
    const session = await auth.iniciarSesion({ username: 'seed_admin_' + tipo, password })
    assert.equal(session.negocios.length, 1)
    assert.equal(session.negocios[0].id, negocio.id)
    const rows = await allPages(productos.listarProductos, negocio.id)
    assert.deepEqual(rows.map((row) => row.id).sort((a, b) => a - b), Object.values(negocio.productos).sort((a, b) => a - b))
    assert.ok(rows.some((row) => !row.activo))
    const sales = await allPages(ventas.listarVentas, negocio.id)
    assert.deepEqual(sales.map((sale) => sale.id).sort((a, b) => a - b), [...negocio.ventas].sort((a, b) => a - b))
    totalProducts += rows.length; totalSales += sales.length
    cancelled += sales.filter((sale) => sale.estado === 'anulada').length
    const foreign = Object.values(manifest.negocios).find((other) => other.id !== negocio.id)
    await assert.rejects(productos.obtenerProducto(negocio.id, Object.values(foreign.productos)[0]), (error) => error.status === 404)
    await auth.cerrarSesion()
    await auth.iniciarSesion({ username: 'seed_vendedor_' + tipo, password })
    assert.ok((await ventas.listarProductosVentaOpciones(negocio.id)).results.length > 0)
    await assert.rejects(ventas.listarVentas(negocio.id), (error) => error.status === 403)
    await auth.cerrarSesion()
    await auth.iniciarSesion({ username: 'seed_consulta_' + tipo, password })
    assert.equal((await ventas.listarVentas(negocio.id)).count, negocio.ventas.length)
    await assert.rejects(ventas.listarProductosVentaOpciones(negocio.id), (error) => error.status === 403)
    await auth.cerrarSesion()
  }
  assert.deepEqual([totalProducts, totalSales, cancelled], [200, 40, 10])
  const shared = await auth.iniciarSesion({ username: 'seed_compartido', password })
  assert.equal(shared.negocios.length, 3)
  const expected = { tienda: 'registrar_venta', ferreteria: 'listar_ventas', farmacia: 'anular_venta' }
  for (const [tipo, negocio] of Object.entries(manifest.negocios)) {
    assert.deepEqual(shared.negocios.find((item) => item.id === negocio.id).permisos, [expected[tipo]])
  }
  await auth.cerrarSesion()
  const platform = await auth.iniciarSesion({ username: 'seed_plataforma', password })
  assert.equal(platform.negocios.length, 0)
  await auth.cerrarSesion()
  await assert.rejects(auth.iniciarSesion({ username: 'seed_inactivo', password }), (error) => error.status === 400)
  console.log(`OK seeder HTTP: 200 productos, 40 ventas/10 anuladas, 12 cuentas, paginación, roles y aislamiento; ${requests} peticiones reales.`)
} finally {
  globalThis.fetch = nativeFetch
  if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument)
  else delete globalThis.document
  dom.window.close()
  await server.close()
}
