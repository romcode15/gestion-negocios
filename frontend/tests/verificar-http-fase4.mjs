import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { readFile, readdir } from 'node:fs/promises'
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const originalFetch = globalThis.fetch
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
const originalCreate = URL.createObjectURL, originalRevoke = URL.revokeObjectURL
let cookie = 'csrftoken=inicial', failure = null, calls = []
Object.defineProperty(globalThis, 'document', { configurable: true, value: { get cookie() { return cookie } } })
try {
  const load = (feature) => server.ssrLoadModule('/src/features/' + feature + '/api.ts')
  const config = await load('configuracion'), marcas = await load('marcas'), fabricantes = await load('fabricantes')
  const categorias = await load('categorias'), productos = await load('productos'), stock = await load('existencias')
  const ventas = await load('ventas'), movimientos = await load('movimientos')
  const { request } = await server.ssrLoadModule('/src/api/client.ts')
  const response = { id: 19, negocio_id: 7, precio_venta: '0.00', cantidad: '0.125' }
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, ...init })
    if (url.endsWith('/auth/csrf/')) { cookie = 'csrftoken=renovado'; return new Response(null, { status: 204 }) }
    if (failure === 'network') throw new TypeError('offline')
    if (failure) return Response.json({ code: failure, detail: 'Prueba', errors: { 'lotes.0.cantidad': ['Inválido'] } }, { status: failure === 'conflict' ? 409 : 403 })
    if (url.endsWith('/contenido/')) return new Response(new Blob(['contenido'], { type: 'image/png' }))
    return Response.json(response)
  }
  const signal = new AbortController().signal, options = { signal }
  async function check(action, method, path, body) {
    const start = calls.length, result = await action()
    const call = calls.at(-1)
    assert.equal(calls.length, start + 1)
    assert.equal(call.url, '/api/v1/negocios/7/' + path + (method === 'GET' && /[?&]page=/.test(path) ? '&page_size=40' : ''))
    assert.equal(call.method, method); assert.equal(call.credentials, 'include'); assert.equal(call.signal, signal)
    if (body !== undefined) assert.deepEqual(JSON.parse(call.body), body)
    assert.deepEqual(result, response)
  }
  await check(() => config.obtenerConfiguracionProductos(7, options), 'GET', 'configuracion/productos/')
  const patch = { version_esperada: 0, imagenes: false, unidades_habilitadas: ['unidad', 'm3'] }
  await check(() => config.actualizarConfiguracionProductos(7, patch, options), 'PATCH', 'configuracion/productos/', patch)
  for (const [api, plural, singular] of [[marcas, 'Marcas', 'Marca'], [fabricantes, 'Fabricantes', 'Fabricante']]) {
    const route = plural.toLowerCase() + '/'
    await check(() => api['listar' + plural](7, { ...options, page: 2, search: 'A & B', activo: false }), 'GET', route + '?page=2&search=A+%26+B&activo=false')
    await check(() => api['listar' + plural + 'Opciones'](7, { ...options, page: 2 }), 'GET', route + 'opciones/?page=2')
    await check(() => api['obtener' + singular](7, 19, options), 'GET', route + '19/')
    await check(() => api['crear' + singular](7, { nombre: 'Prueba' }, options), 'POST', route, { nombre: 'Prueba' })
    await check(() => api['actualizar' + singular](7, 19, { activo: false }, options), 'PATCH', route + '19/', { activo: false })
  }
  const definition = { codigo: 'fragil', etiqueta: 'Frágil', tipo: 'booleano' }
  await check(() => categorias.crearAtributo(7, 8, definition, options), 'POST', 'categorias/8/atributos/', definition)
  await check(() => categorias.actualizarAtributo(7, 8, 19, { obligatorio: false }, options), 'PATCH', 'categorias/8/atributos/19/', { obligatorio: false })
  await check(() => categorias.obtenerAtributo(7, 8, 19, options), 'GET', 'categorias/8/atributos/19/')
  await check(() => categorias.listarAtributos(7, 8, { ...options, page: 2, obligatorio: false }), 'GET', 'categorias/8/atributos/?page=2&obligatorio=false')
  await check(() => categorias.listarAtributosOpciones(7, 8, options), 'GET', 'categorias/8/atributos/opciones/?page=1')
  await check(() => productos.obtenerProductoOperacion(7, 19, options), 'GET', 'productos/opciones/19/')
  const presentation = { nombre: 'Caja', factor: '12.000000', precio_venta: '0.00', codigo_barras: '001Ab' }
  await check(() => productos.crearPresentacion(7, 19, presentation, options), 'POST', 'productos/19/presentaciones/', presentation)
  await check(() => productos.actualizarPresentacion(7, 19, 20, { activo: false }, options), 'PATCH', 'productos/19/presentaciones/20/', { activo: false })
  await check(() => productos.obtenerPresentacion(7, 19, 20, options), 'GET', 'productos/19/presentaciones/20/')
  await check(() => productos.listarPresentaciones(7, 19, options), 'GET', 'productos/19/presentaciones/?page=1')
  await check(() => productos.listarPresentacionesOpciones(7, 19, options), 'GET', 'productos/19/presentaciones/opciones/?page=1')
  await check(() => productos.listarArchivosProducto(7, 19, options), 'GET', 'productos/19/archivos/?page=1')
  await check(() => productos.obtenerArchivoProducto(7, 19, 20, options), 'GET', 'productos/19/archivos/20/')
  await check(() => productos.actualizarArchivoProducto(7, 19, 20, { activo: false }, options), 'PATCH', 'productos/19/archivos/20/', { activo: false })
  const archivo = new File(['png'], 'imagen.png', { type: 'image/png' }), clave = crypto.randomUUID()
  await productos.subirArchivoProducto(7, 19, { archivo, tipo: 'imagen', clave_operacion: clave }, options)
  const upload = calls.at(-1)
  assert.ok(upload.body instanceof FormData); assert.equal(upload.headers['Content-Type'], undefined)
  assert.deepEqual([...upload.body.keys()], ['archivo', 'tipo', 'clave_operacion'])
  assert.equal(upload.body.get('clave_operacion'), clave); assert.equal(upload.headers['X-CSRFToken'], 'inicial')
  assert.equal(await upload.body.get('archivo').text(), 'png')
  const blob = await productos.descargarArchivoProducto(7, 19, 20, options)
  assert.equal(await blob.text(), 'contenido'); assert.equal(blob.type, 'image/png')
  assert.equal(calls.at(-1).credentials, 'include'); assert.equal(calls.at(-1).signal, signal)
  await check(() => stock.listarLotes(7, 19, { ...options, con_stock: false, estado: 'vencido' }), 'GET', 'productos/19/lotes/?page=1&con_stock=false&estado=vencido')
  await check(() => stock.obtenerLote(7, 19, 20, options), 'GET', 'productos/19/lotes/20/')
  await check(() => stock.listarVencimientos(7, { ...options, producto_id: 19 }), 'GET', 'vencimientos/?page=1&producto_id=19')
  await check(() => stock.obtenerTransicionLotes(7, 19, options), 'GET', 'productos/19/transicion-lotes/')
  const transicion = { clave_operacion: clave, motivo: 'Inventario', version_esperada: 0, configuracion_version_esperada: 2, unidad_esperada: 'unidad', control_vencimiento: false, lotes: [] }
  await check(() => stock.transicionarLotes(7, 19, transicion, options), 'POST', 'productos/19/transicion-lotes/', transicion)
  await check(() => ventas.listarLotesDevolucionOpciones(7, 21, 22, { ...options, page: 2 }), 'GET', 'ventas/21/lotes-devolucion/opciones/?detalle_id=22&page=2')
  const sale = { clave_operacion: clave, configuracion_version_esperada: 2, detalles: [{ producto_id: 19, cantidad: '0.500', precio_unitario_esperado: '0.00', presentacion_id: 20, factor_esperado: '12.000000', unidad_esperada: 'unidad' }] }
  await check(() => ventas.registrarVenta(7, sale, options), 'POST', 'ventas/', sale)
  const entry = { producto_id: 19, tipo: 'entrada', cantidad: '0.125', motivo: 'Ingreso', clave_operacion: clave, configuracion_version_esperada: 2, unidad_esperada: 'kg', lotes: [{ codigo: '001', fecha_vencimiento: null, cantidad: '0.125' }] }
  await check(() => movimientos.registrarMovimiento(7, entry, options), 'POST', 'movimientos/', entry)
  console.log('OK F4 HTTP: contratos públicos, rutas, filtros codificados, strings decimales, false/null y multipart sin Content-Type JSON.')
  for (const code of ['csrf_failed', 'permission_denied', 'not_authenticated', 'not_found', 'conflict']) {
    failure = code; const start = calls.length
    await assert.rejects(productos.descargarArchivoProducto(7, 19, 20), (e) => e.code === code && e.errors['lotes.0.cantidad'][0] === 'Inválido')
    assert.equal(calls.length - start, code === 'csrf_failed' ? 2 : 1)
  }
  failure = 'csrf_failed'
  const startUpload = calls.length
  const retryInput = { archivo, tipo: 'imagen', clave_operacion: clave }
  await assert.rejects(productos.subirArchivoProducto(7, 19, retryInput), (e) => e.code === 'csrf_failed')
  assert.equal(calls.length, startUpload + 2)
  assert.equal(calls[startUpload].method, 'POST')
  assert.ok(calls.at(-1).url.endsWith('/auth/csrf/'))
  failure = null
  await productos.subirArchivoProducto(7, 19, retryInput)
  assert.equal(calls.at(-1).body.get('clave_operacion'), clave)
  assert.equal(calls.at(-1).headers['X-CSRFToken'], 'renovado')
  await config.actualizarConfiguracionProductos(7, patch)
  assert.equal(calls.at(-1).headers['Content-Type'], 'application/json')
  assert.equal(calls.at(-1).redirect, 'error')
  failure = 'network'
  await assert.rejects(config.obtenerConfiguracionProductos(7), (e) => e.code === 'network_error')
  failure = null
  const abort = new AbortController(); abort.abort()
  await assert.rejects(config.obtenerConfiguracionProductos(7, { signal: abort.signal }), (e) => e.name === 'AbortError')
  for (const path of ['//externo', '/%2e%2e/privado', '/%5cexterno', '/%zz/', '/auth/../csrf/'])
    await assert.rejects(request({ method: 'GET', path }), (e) => e.code === 'invalid_path')
  const { crearArchivoTemporal } = await server.ssrLoadModule('/src/api/archivos.ts')
  let revoked = 0; URL.createObjectURL = () => 'blob:prueba'; URL.revokeObjectURL = () => revoked++
  const context = new AbortController(), temporal = crearArchivoTemporal(blob, { signal: context.signal })
  context.abort(); temporal.liberar(); assert.equal(revoked, 1)
  await assert.rejects(async () => crearArchivoTemporal(blob, { signal: context.signal }), (e) => e.name === 'AbortError')
  console.log('OK F4 seguridad: errores binarios estructurados, renovación CSRF sin replay, red sin fallback, cancelación y ObjectURL revocada por contexto.')
  async function inspect(dir) {
    for (const item of await readdir(dir, { withFileTypes: true })) {
      const path = dir + '/' + item.name
      if (item.isDirectory()) await inspect(path)
      else if (/\.(ts|tsx)$/.test(path)) assert.doesNotMatch(await readFile(path, 'utf8'), /VITE_API_MODE|reiniciarMocks|mockTransport|Demo-12345!/)
    }
  }
  await inspect('src')
} finally {
  globalThis.fetch = originalFetch; URL.createObjectURL = originalCreate; URL.revokeObjectURL = originalRevoke
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument); else delete globalThis.document
  await server.close()
}
