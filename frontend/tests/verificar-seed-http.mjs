// Ejecutar mediante backend/tools/verificar_postgres.py --seed-desarrollo.
// Cliente de producción + proxy Vite + Django/PostgreSQL reales; sin respuestas simuladas.
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'

const target = process.env.INTEGRACION_API_URL
const password = process.env.SEED_DESARROLLO_PASSWORD
assert.ok(target && password && process.env.SEED_DESARROLLO_MANIFIESTO, 'Usa el verificador PostgreSQL con --seed-desarrollo.')

const manifest = JSON.parse(process.env.SEED_DESARROLLO_MANIFIESTO)
const fase4 = manifest.ampliaciones
const productosF4 = new Set(fase4?.productos.referencias['catalogo.Producto'] ?? [])
const ventasF4 = new Set(fase4?.inventario.referencias['ventas.Venta'] ?? [])
const productosNuevosVistos = new Set(), ventasNuevasVistas = new Set()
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
async function paginasRuta(request, path) {
  return allPages((_negocio, { page }) => request({ method: 'GET', path: path + '?page=' + page }), null)
}
function fijo(value, escala) {
  assert.match(value, /^-?\d+(\.\d+)?$/)
  const negativo = value.startsWith('-')
  const [entero, decimal = ''] = value.replace(/^-/, '').split('.')
  assert.ok(decimal.length <= escala)
  return BigInt(entero + decimal.padEnd(escala, '0')) * (negativo ? -1n : 1n)
}
async function verificarAmpliacion(request, tipo, negocio, rows, sales) {
  const load = (name) => server.ssrLoadModule('/src/features/' + name + '/api.ts')
  const configApi = await load('configuracion'), stockApi = await load('existencias'), productoApi = await load('productos')
  const ventasApi = await load('ventas')

  const base = '/negocios/' + negocio.id + '/'
  const configuracion = await configApi.obtenerConfiguracionProductos(negocio.id)
  assert.equal(configuracion.lotes, true)
  assert.equal(configuracion.vencimientos, true)
  for (const producto of rows.filter((p) => productosF4.has(p.id))) {
    const archivos = await allPages((_id, opts) => productoApi.listarArchivosProducto(negocio.id, producto.id, opts), negocio.id)
    for (const archivo of archivos) {
      const blob = await productoApi.descargarArchivoProducto(negocio.id, producto.id, archivo.id)
      assert.equal(blob.size, archivo.tamano)
      const hash = Buffer.from(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())).toString('hex')
      assert.equal(hash, archivo.sha256)
    }
  }
  let lotes = 0
  for (const producto of rows.filter((p) => p.control_lotes)) {
    const filas = await allPages((_id, opts) => stockApi.listarLotes(negocio.id, producto.id, opts), negocio.id)
    const stock = await stockApi.obtenerExistencia(negocio.id, producto.id)
    assert.ok(filas.every((l) => l.negocio_id === negocio.id && l.producto_id === producto.id))
    assert.equal(filas.reduce((s, l) => s + fijo(l.cantidad, 3), 0n), fijo(stock.cantidad, 3))
    assert.equal(filas.reduce((s, l) => s + fijo(l.vendible, 3), 0n), fijo(stock.vendible, 3))
    assert.equal(fijo(stock.cantidad, 3) - fijo(stock.vendible, 3), fijo(stock.no_vendible, 3))
    assert.ok(filas.every((l) => fijo(l.cantidad, 3) >= 0n && (l.estado !== 'vencido' || fijo(l.vendible, 3) === 0n)))
    lotes += filas.length
  }
  assert.equal(lotes, { tienda: 20, ferreteria: 30, farmacia: 30 }[tipo])
  const nuevas = sales.filter((v) => ventasF4.has(v.id))
  assert.equal(nuevas.length, 3)
  for (const resumen of nuevas) {
    const venta = await ventasApi.obtenerVenta(negocio.id, resumen.id)
    let total = 0n
    for (const detalle of venta.detalles) {
      const cantidad = fijo(detalle.cantidad, 3), factor = fijo(detalle.factor_conversion, 6)
      assert.equal((cantidad * factor) % 1000000n, 0n)
      assert.equal(cantidad * factor / 1000000n, fijo(detalle.cantidad_base, 3))
      const subtotal = (cantidad * fijo(detalle.precio_unitario, 2) + 500n) / 1000n
      assert.equal(subtotal, fijo(detalle.subtotal, 2))
      total += subtotal
      if (detalle.origen_stock === 'con_lotes') {
        assert.equal(detalle.lotes.reduce((s, l) => s + fijo(l.cantidad, 3), 0n), fijo(detalle.cantidad_base, 3))
      }
    }
    assert.equal(total, fijo(venta.total, 2))
    if (venta.estado === 'anulada') {
      const movimientos = await paginasRuta(request, base + 'ventas/' + venta.id + '/movimientos/')
      const origenes = new Map(movimientos.filter((m) => m.operacion === 'venta').flatMap((m) => m.movimiento.lotes).map((a) => [a.id, a]))
      const devueltos = movimientos.filter((m) => m.operacion === 'anulacion').flatMap((m) => m.movimiento.lotes)
      assert.equal(devueltos.length, origenes.size)
      for (const asignacion of devueltos) {
        const origen = origenes.get(asignacion.origen_asignacion_id)
        assert.ok(origen)
        assert.equal(asignacion.lote_id, origen.lote_id)
        assert.equal(fijo(asignacion.cantidad, 3), -fijo(origen.cantidad, 3))
      }
    }
  }
  if (tipo === 'tienda') {
    const editable = rows.find((p) => productosF4.has(p.id))
    assert.ok(editable)
    // El verificador repetirá el comando después y exigirá conservar esta edición,
    // las credenciales, los saldos y los contenidos privados sin ninguna escritura.
    const editado = await productoApi.actualizarProducto(negocio.id, editable.id, { nombre: 'Edición local preservada · cierre F4' })
    assert.equal(editado.nombre, 'Edición local preservada · cierre F4')
  }
}
try {
  const auth = await server.ssrLoadModule('/src/features/auth/api.ts')
  const productos = await server.ssrLoadModule('/src/features/productos/api.ts')
  const ventas = await server.ssrLoadModule('/src/features/ventas/api.ts')
  const { request } = await server.ssrLoadModule('/src/api/client.ts')
  let totalProducts = 0, totalSales = 0, cancelled = 0
  for (const [tipo, negocio] of Object.entries(manifest.negocios)) {
    const session = await auth.iniciarSesion({ username: 'seed_admin_' + tipo, password })
    assert.equal(session.negocios.length, 1)
    assert.equal(session.negocios[0].id, negocio.id)
    const rows = await allPages(productos.listarProductos, negocio.id)
    const idsV1 = new Set(Object.values(negocio.productos))
    assert.ok([...idsV1].every((id) => rows.some((p) => p.id === id)))
    for (const row of rows) {
      assert.equal(row.negocio_id, negocio.id)
      if (!idsV1.has(row.id)) { assert.ok(productosF4.has(row.id)); productosNuevosVistos.add(row.id) }
    }
    assert.ok(rows.some((row) => !row.activo))
    const sales = await allPages(ventas.listarVentas, negocio.id)
    assert.ok(negocio.ventas.every((id) => sales.some((v) => v.id === id)))
    for (const sale of sales) {
      assert.equal(sale.negocio_id, negocio.id)
      if (!negocio.ventas.includes(sale.id)) { assert.ok(ventasF4.has(sale.id)); ventasNuevasVistas.add(sale.id) }
    }
    if (fase4) await verificarAmpliacion(request, tipo, negocio, rows, sales)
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
    assert.equal((await ventas.listarVentas(negocio.id)).count, negocio.ventas.length + (fase4 ? 3 : 0))
    await assert.rejects(ventas.listarProductosVentaOpciones(negocio.id), (error) => error.status === 403)
    await auth.cerrarSesion()
  }
  assert.deepEqual([totalProducts, totalSales, cancelled], fase4 ? [214, 49, 13] : [200, 40, 10])
  assert.deepEqual(productosNuevosVistos, productosF4)
  assert.deepEqual(ventasNuevasVistas, ventasF4)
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
  console.log(`OK seeder HTTP${fase4 ? ' F4' : ''}: ${totalProducts} productos, ${totalSales} ventas/${cancelled} anuladas, ${fase4 ? '80 lotes, ' : ''}12 cuentas, paginación, roles y aislamiento; ${requests} peticiones reales.`)
} finally {
  globalThis.fetch = nativeFetch
  if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument)
  else delete globalThis.document
  dom.window.close()
  await server.close()
}
