import assert from 'node:assert/strict'
import React, { act } from 'react'
import { JSDOM } from 'jsdom'
import { createServer } from './helpers/vite.mjs'
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/negocio/ventas' })
const originals = new Map()
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'MutationObserver', 'getComputedStyle', 'sessionStorage', 'localStorage']) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
  Object.defineProperty(globalThis, name, { configurable: true, value: name === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : dom.window[name] })
}
originals.set('requestAnimationFrame', Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame'))
Object.defineProperty(globalThis, 'requestAnimationFrame', { configurable: true, value: (fn) => setTimeout(fn, 0) })
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = await import('react-dom/client')
const root = createRoot(document.getElementById('root')), h = React.createElement
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const dialog = () => document.querySelector('[role="dialog"]')
async function until(check) { const end = Date.now() + 5000; while (!check()) { assert.ok(Date.now() < end, document.body.textContent); await act(async () => { await new Promise((r) => setTimeout(r, 10)) }) } }
async function click(text) { const b = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === text || b.getAttribute('aria-label') === text); assert.ok(b, text); await act(async () => b.click()) }
async function change(value) { const e = dialog().querySelector('[name="motivo"]'); await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(e, value); e.dispatchEvent(new Event('input', { bubbles: true })) }) }
async function submit(twice = false) { const form = dialog().querySelector('form'); await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); if (twice) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }) }
let mock, original, intercept = null, calls = []
try {
  const load = (p) => server.ssrLoadModule('/src/' + p)
  mock = await load('mocks/services/transport.ts'); original = mock.mockTransport.request
  const auth = await load('features/auth/api.ts'), ventas = await load('features/ventas/api.ts')
  const { ApiException } = await load('api/errors.ts')
  const { crearSessionStore } = await load('app/providers/sessionStore.ts')
  const { SessionContext } = await load('app/providers/SessionContext.ts')
  const { VentasPage } = await load('features/ventas/pages/VentasPage.tsx')
  mock.mockTransport.request = async (request) => {
    calls.push(request)
    if (intercept && request.method === 'POST' && request.path.endsWith('/anulacion/')) return intercept(request)
    return original(request)
  }
  let store
  async function preparar(codes = ['anular_venta']) {
    await act(async () => root.render(null))
    mock.reiniciarMocks(); mock.configurarMocks({ latencia: 0 }); intercept = null; calls = []
    const session = await auth.iniciarSesion({ username: 'admin_ferreteria', password: 'Demo-12345!' })
    session.negocios[0].permisos = codes
    session.negocios.push({ id: 1, nombre: 'Otro negocio', rol_id: 1, permisos: codes })
    store = crearSessionStore({ obtenerSesion: async () => session, iniciarSesion: async () => session, cerrarSesion: async () => {} })
    await store.restaurar()
    function Harness() { const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot); return state.sesion ? h(SessionContext.Provider, { value: { ...state, store } }, h(VentasPage)) : null }
    await act(async () => root.render(h(Harness)))
    const id = document.querySelector('[name="venta_id"]')
    if (id) {
      await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(id, '1'); id.dispatchEvent(new Event('input', { bubbles: true })) })
      await act(async () => id.closest('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
      await until(() => document.querySelector('[aria-label="Detalle de la venta 1"]')?.textContent.includes('Total'))
    }
  }
  const posts = () => calls.filter((r) => r.method === 'POST' && r.path.endsWith('/anulacion/'))
  await preparar(); await click('Solicitar anulación')
  assert.equal(document.querySelectorAll('[role="dialog"]').length, 1)
  assert.equal(document.querySelectorAll('form form').length, 0)
  assert.equal(document.activeElement.name, 'motivo')
  await submit(); assert.equal(posts().length, 0)
  assert.equal(dialog().querySelector('[aria-invalid="true"]').name, 'motivo')
  await change('x'.repeat(256)); await submit(); assert.equal(posts().length, 0)
  await change(' Devolución permitida ')
  mock.configurarMocks({ latencia: 30 })
  await submit(true)
  assert.equal(dialog().querySelector('button[aria-label="Cerrar diálogo"]').disabled, true)
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  assert.ok(dialog())
  await until(() => !dialog())
  assert.equal(posts().length, 1); assert.equal(posts()[0].body.motivo, 'Devolución permitida')
  await until(() => document.querySelector('[aria-label="Anulación auditada"]'))
  assert.equal(calls.some((r) => r.method === 'GET' && /\/ventas\/\?/.test(r.path)), false)
  assert.equal(document.body.style.overflow, '')
  console.log('OK F9: motivo, foco, envío único/busy/Escape, auditoría/vínculos y mínimo sin listar ventas.')
  await preparar(); await click('Solicitar anulación'); await change('Respuesta perdida')
  let first = true
  intercept = async (request) => { const value = await original(request); if (first) { first = false; throw new ApiException('network_error', 'Entrega perdida') } return value }
  await submit(); await until(() => dialog()?.textContent.includes('El resultado puede'))
  assert.equal(dialog().querySelector('[name="motivo"]').value, 'Respuesta perdida')
  await submit(); await until(() => !dialog())
  assert.equal(posts().length, 2); assert.deepEqual(posts()[0].body, posts()[1].body)
  assert.equal((await ventas.listarMovimientosVenta(2, 1)).count, 2)
  await preparar(); await click('Solicitar anulación'); await change('Conflicto')
  await ventas.anularVenta(2, 1, { motivo: 'Otra operación', clave_operacion: crypto.randomUUID() })
  await submit(); await until(() => dialog()?.textContent.includes('Actualizar detalle'))
  const before = posts().length
  await submit(); assert.equal(posts().length, before)
  await click('Actualizar detalle'); await until(() => !dialog())
  await until(() => document.querySelector('[aria-label="Anulación auditada"]'))
  console.log('OK F9: respuesta perdida conserva UUID, devolución única y 409 consulta sin reenviar.')
  for (const escenario of ['csrf_failed', 'validation_error', 'permission_denied']) {
    await preparar(); await click('Solicitar anulación'); await change('Conservar motivo')
    const before = await ventas.obtenerVenta(2, 1)
    mock.configurarMocks({ escenario })
    await submit(); await until(() => dialog()?.querySelector('[role="alert"]'))
    assert.equal(dialog().querySelector('[name="motivo"]').value, 'Conservar motivo')
    assert.deepEqual(await ventas.obtenerVenta(2, 1), before)
    assert.equal(posts().length, 1)
  }
  await preparar(['registrar_venta'])
  assert.equal([...document.querySelectorAll('button')].some((b) => b.textContent === 'Solicitar anulación'), false)
  await preparar(); await click('Solicitar anulación'); await change('Pendiente')
  let release
  intercept = () => new Promise((resolve) => { release = resolve })
  await submit(); await until(() => release)
  const response = await ventas.obtenerVenta(2, 1)
  await act(async () => store.cambiarNegocio(1))
  await until(() => !dialog())
  await act(async () => release({ ...response, estado: 'anulada' }))
  assert.equal(dialog(), null); assert.equal(document.body.style.overflow, '')
  await preparar(); await click('Solicitar anulación')
  await act(async () => store.expirar())
  assert.equal(dialog(), null)
  console.log('OK F9: errores conservan datos/estado, permiso denegado y limpieza por negocio/sesión sin aceptar respuestas tardías.')
} finally {
  if (mock) mock.mockTransport.request = original
  await act(async () => root.unmount())
  await server.close(); dom.window.close()
  for (const [name, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name] }
  delete globalThis.IS_REACT_ACT_ENVIRONMENT
}
