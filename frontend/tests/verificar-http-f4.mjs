import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', define: { 'import.meta.env.VITE_API_MODE': JSON.stringify('http') } })
const originalFetch = globalThis.fetch
const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document')
Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: 'csrftoken=actual' } })
try {
  const load = (module) => server.ssrLoadModule('/src/features/' + module + '/api.ts')
  const p = await load('productos'), m = await load('movimientos')
  const calls = []
  let queue = []
  globalThis.fetch = async (url, options) => {
    calls.push({ url, ...options })
    const next = queue.shift()
    assert.ok(next, 'Respuesta no prevista.')
    if (next instanceof Error) throw next
    return next
  }
  const response = (status = 200, value = {}) => status === 204 ? new Response(null, { status }) : new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
  const controller = new AbortController(), options = { signal: controller.signal }
  const entrada = {
    producto_id: 1,
    tipo: 'entrada',
    cantidad: '2.000',
    presentacion_id: 9,
    factor_esperado: '12.000000',
    unidad_esperada: 'unidad',
    configuracion_version_esperada: 3,
    version_esperada: 5,
    motivo: 'Recepción',
    lotes: [
      { lote_id: 201, cantidad: '20.000' },
      { codigo: 'F-03', fecha_vencimiento: '2029-12-31', cantidad: '4.000' },
    ],
    clave_operacion: crypto.randomUUID(),
  }
  const salida = {
    producto_id: 2,
    tipo: 'salida',
    cantidad: '500.000',
    unidad_operacion: 'g',
    unidad_esperada: 'kg',
    configuracion_version_esperada: 3,
    version_esperada: 7,
    motivo: 'Entrega',
    lotes: [{ lote_id: 301, cantidad: '0.500' }],
    clave_operacion: crypto.randomUUID(),
  }
  const ajuste = {
    producto_id: 1,
    stock_objetivo: '98.000',
    version_esperada: 5,
    configuracion_version_esperada: 3,
    unidad_esperada: 'unidad',
    motivo: 'Conteo',
    lotes: [
      { lote_id: 201, stock_objetivo: '16.000' },
      { codigo: 'F-04', fecha_vencimiento: '2030-01-01', stock_objetivo: '2.000' },
    ],
    clave_operacion: crypto.randomUUID(),
  }
  const cases = [
    [() => p.obtenerConfiguracionProductos(1, options), 'GET', '/configuracion/productos/'],
    [() => p.listarPresentacionesOpciones(1, 2, { search: 'Caja 12', ...options }), 'GET', '/productos/2/presentaciones/opciones/', undefined, { page: '1', search: 'Caja 12' }],
    [() => p.listarLotes(1, 2, { estado: 'vigente', con_stock: true, ...options }), 'GET', '/productos/2/lotes/', undefined, { page: '1', estado: 'vigente', con_stock: 'true' }],
    [() => m.registrarMovimiento(1, entrada, options), 'POST', '/movimientos/', entrada],
    [() => m.registrarMovimiento(1, salida, options), 'POST', '/movimientos/', salida],
    [() => m.registrarAjuste(1, ajuste, options), 'POST', '/ajustes/', ajuste],
  ]
  for (const [action, method, path, payload, query = {}] of cases) {
    queue = [response(method === 'POST' ? 201 : 200)]
    await action()
    const call = calls.at(-1), url = new URL(call.url, 'http://localhost')
    assert.equal(url.pathname, '/api/v1/negocios/1' + path)
    assert.deepEqual(Object.fromEntries(url.searchParams), query)
    assert.equal(call.method, method)
    assert.equal(call.credentials, 'include')
    assert.equal(call.signal, controller.signal)
    assert.deepEqual(call.body === undefined ? undefined : JSON.parse(call.body), payload)
    if (method !== 'GET') assert.equal(call.headers['X-CSRFToken'], 'actual')
  }
  let count = calls.length
  queue = [response(409, {
    code: 'conflict',
    detail: 'La operación o el saldo cambió.',
    errors: { 'lotes.0.cantidad': ['El lote cambió.'], version_esperada: ['Actualiza los datos.'] },
  })]
  await assert.rejects(
    () => m.registrarMovimiento(1, entrada),
    (e) => e.status === 409 && e.code === 'conflict' && e.errors['lotes.0.cantidad'][0] === 'El lote cambió.',
  )
  assert.equal(calls.length, count + 1)
  count = calls.length
  queue = [response(403, { code: 'csrf_failed', detail: 'CSRF', errors: {} }), response(204)]
  await assert.rejects(() => m.registrarAjuste(1, ajuste), (e) => e.code === 'csrf_failed')
  assert.equal(calls.length, count + 2)
  assert.equal(calls.at(-1).url, '/api/v1/auth/csrf/')
  assert.deepEqual(JSON.parse(calls.at(-2).body), ajuste)
  queue = [response(201, { id: 9, cantidad: '-2.000' })]
  assert.equal((await m.registrarAjuste(1, ajuste)).cantidad, '-2.000')
  assert.deepEqual(JSON.parse(calls.at(-1).body), ajuste, 'El reenvío manual conserva la clave y los objetivos.')
  console.log('OK HTTP F4: configuración, presentaciones, lotes por producto y payloads de entrada/salida/ajuste con conflictos y CSRF.')
} finally {
  globalThis.fetch = originalFetch
  if (documentDescriptor) Object.defineProperty(globalThis, 'document', documentDescriptor)
  else delete globalThis.document
  await server.close()
}
