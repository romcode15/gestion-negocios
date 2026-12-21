// Ejecutar desde backend/tools/verificar_postgres.py tests.integration.http_sucursales.
// App y transporte de producción. Todas las respuestas vienen de Django real.
import assert from 'node:assert/strict'
import React, { act } from 'react'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'

const target = process.env.INTEGRACION_API_URL
const password = process.env.SUCURSALES_PASSWORD
const matriz = Number(process.env.SUCURSALES_MATRIZ), otra = Number(process.env.SUCURSALES_OTRA)
assert.ok(target && password && matriz && otra, 'Usar el verificador temporal del backend.')
const server = await createServer({ envDir: false, appType: 'custom', server: {
  host: '127.0.0.1', port: 0, hmr: false, ws: false, proxy: { '/api': { target, changeOrigin: false } },
} })
await server.listen()
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: origin })
const originals = new Map()
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'Event', 'MouseEvent', 'PopStateEvent', 'sessionStorage', 'localStorage', 'Node', 'KeyboardEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle']) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
  Object.defineProperty(globalThis, name, { configurable: true, value: name === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : dom.window[name] })
}
originals.set('requestAnimationFrame', Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame'))
Object.defineProperty(globalThis, 'requestAnimationFrame', { configurable: true, value: (fn) => setTimeout(fn, 0) })
const nativeFetch = globalThis.fetch
const requests = []
const llamadas = []
let perder = false, retener = null
globalThis.fetch = async (path, options = {}) => {
  if (typeof path !== 'string' || !path.startsWith('/api/')) return nativeFetch(path, options)
  llamadas.push({ method: options.method ?? 'GET', path })
  const headers = new Headers(options.headers)
  headers.set('Cookie', dom.cookieJar.getCookieStringSync(origin)); headers.set('Origin', origin)
  const response = await nativeFetch(origin + path, { ...options, headers })
  for (const cookie of response.headers.getSetCookie()) dom.cookieJar.setCookieSync(cookie, origin)
  const escritura = options.method === 'POST' && path.includes('/sucursales/')
  if (escritura) {
    const body = JSON.parse(options.body)
    requests.push({ clave: body.clave_operacion, nombre: body.nombre, status: response.status })
    if (response.status === 201 && perder) { perder = false; await response.arrayBuffer(); throw new TypeError('Entrega de respuesta perdida después de confirmar.') }
    if (response.status === 201 && retener) {
      const current = retener; retener = null
      const bytes = await response.arrayBuffer(); current.recibida()
      await current.espera
      return new Response(bytes, { status: response.status, headers: response.headers })
    }
  }
  return response
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = await import('react-dom/client')
const root = createRoot(document.getElementById('root'))
const load = (p) => server.ssrLoadModule('/src/' + p)
const q = (s) => document.querySelector(s)
async function inAct(fn) { let result; await act(async () => { result = await fn() }); return result }
async function until(fn, label) {
  const deadline = Date.now() + 15000
  while (!fn()) {
    assert.ok(Date.now() < deadline, 'Tiempo agotado: ' + label + '\n' + document.body.textContent)
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
  }
}
async function change(name, value) {
  const el = document.getElementsByName(name)[0] ?? document.getElementById(name)
  assert.ok(el, name)
  await act(async () => {
    Object.getOwnPropertyDescriptor(el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}
async function click(text, container = document) {
  const button = [...container.querySelectorAll('button, a')].find((b) => b.textContent.trim() === text)
  assert.ok(button, text); assert.ok(!button.disabled, text)
  await inAct(() => button.click())
}
async function submit(container = document, twice = false) {
  await act(async () => {
    const form = container.querySelector('form')
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
    if (twice) form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
  })
}
async function login(user) {
  await until(() => q('.login-form'), 'login')
  await change('username', user); await change('password', password); await submit()
  await until(() => q('#negocio-activo'), 'sesión')
}
async function logout() {
  await inAct(() => q('[aria-label="Cerrar sesión"]').click())
  await until(() => q('.login-form'), 'cierre de sesión')
}
const nav = () => [...document.querySelectorAll('.workspace-sidebar nav a')].map((a) => a.textContent.trim())
const dialog = () => q('[role="dialog"]')
const options = () => [...q('#negocio-activo').options]
const rows = () => [...document.querySelectorAll('tbody tr')]
let liberar
try {
  const App = (await load('App.tsx')).default
  const { navegar } = await load('app/routes/navigation.ts')
  const sucursales = await load('features/sucursales/api.ts')
  await inAct(() => root.render(React.createElement(App)))
  await login('suc_http_general')
  assert.ok(nav().includes('Sucursales')); assert.equal(nav().includes('Plataforma'), false)
  await click('Membresías y planes')
  await until(() => q('.plan-card'), 'catálogo de planes real')
  assert.ok(document.body.textContent.includes('$40'))
  await click('Solicitar Pro')
  const solicitudesAntes = llamadas.filter((r) => r.method === 'POST' && r.path.includes('/suscripcion/')).length
  await submit(dialog(), true)
  await until(() => !dialog() && document.body.textContent.includes('Solicitud pendiente:'), 'solicitud de plan persistida')
  assert.equal(llamadas.filter((r) => r.method === 'POST' && r.path.includes('/suscripcion/')).length, solicitudesAntes + 1)
  const planesApi = await load('features/suscripciones/api.ts')
  const planGuardado = await inAct(() => planesApi.obtenerPlanes(matriz))
  assert.equal(planGuardado.solicitud.plan.nombre, 'Pro')
  assert.equal(planGuardado.solicitud.estado, 'pendiente')
  await click('Sucursales')
  await until(() => rows().length === 1, 'sede principal conservada')
  await click('Crear sucursal')
  assert.equal(document.activeElement.name, 'nombre')
  await submit(dialog())
  assert.equal(q('[name="nombre"]').getAttribute('aria-invalid'), 'true')
  await change('nombre', 'Tienda Hugo 2'); await change('direccion', 'Dirección ficticia 2'); await change('username', 'no_existe')
  await submit(dialog())
  await until(() => q('[name="username"][aria-invalid="true"]'), 'cuenta inexistente')
  assert.equal(q('[name="nombre"]').value, 'Tienda Hugo 2')
  await change('username', 'suc_http_local')
  perder = true
  const start = requests.length
  await submit(dialog(), true)
  await until(() => dialog()?.querySelector('[aria-label="Errores del formulario"]'), 'respuesta perdida')
  assert.equal(requests.length - start, 1)
  assert.equal(q('[name="username"]').value, 'suc_http_local')
  await submit(dialog(), true)
  await until(() => !dialog() && options().some((o) => o.text.includes('Tienda Hugo 2')), 'replay y selector actualizado')
  assert.equal(requests.length - start, 2)
  assert.equal(requests[start].clave, requests[start + 1].clave)
  assert.equal(q('#negocio-activo').value, String(matriz), 'actualizar accesos conserva sede activa')
  const local1 = Number(options().find((o) => o.text.includes('Tienda Hugo 2')).value)
  await until(() => rows().length === 2, 'listado de locales')
  await click('Abrir local', rows().find((r) => r.textContent.includes('Tienda Hugo 2')))
  assert.equal(q('#negocio-activo').value, String(local1))
  assert.equal(nav().includes('Sucursales'), false)
  assert.ok(document.body.textContent.includes('Sucursal de Tienda Hugo'))
  await change('negocio-activo', String(matriz)); await click('Sucursales')
  await until(() => rows().length === 2, 'volver a principal')
  await click('Crear sucursal')
  await change('nombre', 'Tienda Hugo 3')
  await inAct(() => dialog().querySelectorAll('[type="radio"]')[1].click())
  await change('username', 'suc_http_nuevo'); await change('password', password)
  await submit(dialog(), true)
  await until(() => !dialog() && options().some((o) => o.text.includes('Tienda Hugo 3')), 'cuenta nueva y sucursal')
  const local2 = Number(options().find((o) => o.text.includes('Tienda Hugo 3')).value)
  await until(() => rows().length === 3 && rows().some((r) => r.textContent.includes('Tienda Hugo 3')), 'locales disponibles en el bloque de 40')
  assert.ok(llamadas.some((r) => r.path.includes('/sucursales/') && r.path.includes('page_size=40')))
  assert.ok(rows().length <= 10)

  // Una creación confirmada cuya entrega llega después de cambiar de negocio
  // no cambia el contexto ni muestra un éxito en el negocio nuevo.
  await click('Crear sucursal'); await change('nombre', 'Tienda Hugo 4'); await change('username', 'suc_http_local')
  let recibida
  const recibidaPromise = new Promise((r) => { recibida = r })
  const espera = new Promise((r) => { liberar = r })
  retener = { recibida, espera }
  await submit(dialog())
  await inAct(() => recibidaPromise)
  await change('negocio-activo', String(otra))
  await inAct(() => liberar())
  await until(() => rows().length === 1 && rows()[0].textContent.includes('Otro negocio'), 'respuesta tardía descartada')
  assert.equal(q('#negocio-activo').value, String(otra)); assert.equal(dialog(), null)
  assert.equal(document.querySelectorAll('tbody tr').length, 1)
  await logout()

  await login('suc_http_local')
  const auth = await load('features/auth/api.ts')
  const sesionLocal = await inAct(() => auth.obtenerSesion())
  const localTardio = sesionLocal.negocios.find((n) => n.nombre === 'Tienda Hugo 4').id
  assert.deepEqual(new Set(options().map((o) => Number(o.value))), new Set([local1, localTardio]))
  assert.equal(nav().includes('Sucursales'), false); assert.equal(nav().includes('Plataforma'), false)
  await inAct(() => navegar('/negocio/sucursales'))
  await until(() => document.body.textContent.includes('Acceso denegado'), 'ruta de sucursales denegada')
  await inAct(() => assert.rejects(() => sucursales.listarSucursales(local1), (e) => e.status === 403))
  await inAct(() => assert.rejects(() => sucursales.crearSucursal(matriz, { nombre: 'Prohibida', direccion: '', username: 'suc_http_local', crear_cuenta: false, clave_operacion: crypto.randomUUID() }), (e) => e.status === 403))
  await logout(); await login('suc_http_nuevo')
  assert.deepEqual(options().map((o) => Number(o.value)), [local2])
  assert.equal(nav().includes('Sucursales'), false)
  assert.ok(nav().includes('Productos') && nav().includes('Configuración') && nav().includes('Equipo y accesos'))
  console.log('OK sucursales HTTP real: modal, permisos, cuenta existente/nueva, doble envío, replay tras respuesta perdida, paginación, acceso al local, selector sin relogin y descarte de respuesta tardía.')
} finally {
  liberar?.()
  await act(async () => root.unmount())
  globalThis.fetch = nativeFetch
  delete globalThis.IS_REACT_ACT_ENVIRONMENT
  for (const [name, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name] }
  dom.window.close(); await server.close()
}
