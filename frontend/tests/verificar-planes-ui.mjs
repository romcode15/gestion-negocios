import assert from 'node:assert/strict'
import React, { act, useState } from 'react'
import { JSDOM } from 'jsdom'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', { url: 'http://localhost/' })
const originals = new Map()
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'KeyboardEvent', 'MutationObserver', 'getComputedStyle']) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
  Object.defineProperty(globalThis, name, { configurable: true, value: name === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : dom.window[name] })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', plugins: [{ name: 'planes-test', enforce: 'pre', resolveId(source, importer) {
  if (source === './http' && importer?.replaceAll('\\', '/').endsWith('/src/api/client.ts')) return fileURLToPath(new URL('./doubles/transporteControlado.ts', import.meta.url))
} }] })
const { createRoot } = await import('react-dom/client')
const root = createRoot(document.getElementById('root'))
const h = React.createElement
const click = async (label) => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent === label); assert.ok(b, label); await act(async () => b.click()) }
const until = async (f) => { const end = Date.now() + 4000; while (!f()) { assert.ok(Date.now() < end, document.body.textContent); await act(async () => { await new Promise((r) => setTimeout(r, 5)) }) } }
try {
  const load = (path) => server.ssrLoadModule('/src/' + path)
  const qty = await load('features/ventas/components/nueva/cantidadCarrito.ts')
  assert.equal(qty.mostrarCantidadCarrito('1.000'), '1')
  assert.equal(qty.validarCantidadCarrito('12'), '12.000')
  for (const value of ['0', '-1', '1.5', '1.000', '1e3', '1,5', 'abc']) assert.throws(() => qty.validarCantidadCarrito(value))
  const { CarritoVenta } = await load('features/ventas/components/nueva/CarritoVenta.tsx')
  const draft = { lineas: [{ producto: { id: 1, nombre: 'Artículo', sku: 'A', unidad: 'unidad', disponible: '20.000' }, presentacion: null, cantidad: '1.000', precio_unitario_esperado: '2.00' }] }
  await act(async () => root.render(h(CarritoVenta, { draft, onCambiarCantidad() {}, onQuitar() {}, onVaciar() {} })))
  assert.equal(document.querySelector('[name="cantidad-1"]').value, '1')
  assert.equal([...document.querySelectorAll('th')].some((t) => t.textContent === 'Unidad'), false)
  const { PaginatedTable } = await load('components/ui/PaginatedTable.tsx')
  const block = { count: 45, next: '?page=2&page_size=40', previous: null, results: Array.from({ length: 40 }, (_, i) => ({ id: i + 1 })) }
  const calls = []
  function Table() { const [page, setPage] = useState(1); return h(PaginatedTable, { title: 'Registros', loadingLabel: 'Cargando', emptyTitle: 'Vacío', page, pagina: block, pending: false, error: null, onPage: (p) => { calls.push(p); setPage(p) }, onRetry() {}, rowKey: (r) => r.id, columns: [{ key: 'id', header: 'Número', render: (r) => r.id }] }) }
  await act(async () => root.render(h(Table)))
  assert.equal(document.querySelectorAll('tbody tr').length, 10)
  for (const first of [11, 21, 31]) { await click('Siguiente'); assert.equal(document.querySelector('tbody tr td').textContent, String(first)) }
  assert.deepEqual(calls, [])
  await click('Siguiente'); assert.deepEqual(calls, [2])
  const transport = await server.ssrLoadModule('/tests/doubles/transporteControlado.ts')
  const { SessionContext } = await load('app/providers/SessionContext.ts')
  const { crearSessionStore } = await load('app/providers/sessionStore.ts')
  const { ToastContext } = await load('components/feedback/ToastContext.ts')
  const { SuscripcionesPage } = await load('features/suscripciones/pages/index.tsx')
  const planes = [{ id: 12, codigo: 'pro', nombre: 'Pro', precio_mensual: '40.00', moneda: 'USD', descripcion: 'Para tu negocio', beneficios: ['Inventario', 'Sucursales'] }]
  let liberar, solicitud = null
  transport.responderCon(async (request) => request.method === 'GET' ? { planes, solicitud } : new Promise((resolve) => { liberar = () => { solicitud = { id: 1, plan: planes[0], negocio_id: 7, estado: 'pendiente', creada_en: '' }; resolve(solicitud) } }))
  const session = { usuario: { id: 1, username: 'admin', is_active: true }, permisos_globales: [], negocios: [{ id: 7, nombre: 'Negocio', rol_id: 3, permisos: ['consultar_suscripcion', 'solicitar_suscripcion'] }] }
  const store = crearSessionStore({ obtenerSesion: async () => session })
  await store.restaurar()
  const notices = []
  function App() { const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot); return h(ToastContext.Provider, { value: { notify: (n) => notices.push(n) } }, h(SessionContext.Provider, { value: { ...state, store } }, h(SuscripcionesPage))) }
  await act(async () => root.render(h(App)))
  await until(() => document.querySelector('.plan-card'))
  assert.match(document.body.textContent, /\$40/)
  assert.match(document.body.textContent, /Inventario/)
  assert.equal(document.querySelector('form') === null, true)
  await click('Solicitar Pro')
  await act(async () => { const form = document.querySelector('[role="dialog"] form'); form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  await until(() => liberar)
  assert.equal(transport.solicitudes.filter((r) => r.method === 'POST').length, 1)
  assert.equal(document.querySelector('[aria-label="Cerrar diálogo"]').disabled, true)
  await act(async () => liberar())
  await until(() => !document.querySelector('[role="dialog"]'))
  assert.match(notices[0].message, /No se realizó ningún cobro/)
  await until(() => document.body.textContent.includes('Solicitud pendiente:'))
  console.log('OK carrito entero/sin unidad, 40 registros con páginas de 10 y planes con beneficios, modal, envío único y solicitud pendiente sin cobros.')
} finally {
  await act(async () => root.unmount()); await server.close(); dom.window.close()
  for (const [name, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name] }
  delete globalThis.IS_REACT_ACT_ENVIRONMENT
}
