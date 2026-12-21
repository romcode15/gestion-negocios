import assert from 'node:assert/strict'
import React, { act } from 'react'
import { JSDOM } from 'jsdom'
import { createServer } from './helpers/vite.mjs'

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost:5173/negocio/nueva-venta' })
const originals = new Map()
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement',
  'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle',
  'sessionStorage', 'localStorage']) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: name === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : dom.window[name],
  })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = await import('react-dom/client')
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const root = createRoot(document.getElementById('root'))
const h = React.createElement
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function flush(ms = 10, veces = 5) {
  for (let i = 0; i < veces; i++) await act(async () => { await pause(ms) })
}
async function render(component) { await act(async () => root.render(component)) }
async function click(element) { assert.ok(element); await act(async () => element.click()); await flush() }
async function change(element, value) {
  assert.ok(element)
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(element, value)
    element.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await flush()
}
async function submit(formulario) {
  assert.ok(formulario)
  await act(async () => {
    formulario.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
}
function boton(etiqueta, exigir = true) {
  const encontrado = [...document.querySelectorAll('button')]
    .find((item) => item.textContent.trim() === etiqueta || item.getAttribute('aria-label') === etiqueta)
  if (exigir) assert.ok(encontrado, 'No existe el botón ' + etiqueta)
  return encontrado ?? null
}
const FORM = 'form[aria-label="Buscar productos"]'
function formBusqueda() { const f = document.querySelector(FORM); assert.ok(f, 'No existe el formulario de búsqueda'); return f }
function campoBusqueda() { const c = document.querySelector(FORM + ' [name="search"]'); assert.ok(c, 'No existe el campo search'); return c }
async function buscar(texto) { await change(campoBusqueda(), texto); await submit(formBusqueda()) }
function items() { return [...document.querySelectorAll('section[aria-label="Productos para vender"] li')] }
function carrito() { return document.querySelector('#carrito-prueba')?.textContent }
function params(item) { return new URL(item.path, 'http://mock.local').searchParams }
function consultas(negocio) {
  return peticiones.filter((item) => item.method === 'GET' &&
    new URL(item.path, 'http://mock.local').pathname === '/negocios/' + negocio + '/ventas/productos/opciones/')
}

let mock
let originalTransportRequest
let peticiones = []
let manipulador = null
let agregadas = []
let controlDraft

try {
  const load = (path) => server.ssrLoadModule('/src/' + path)
  mock = await load('mocks/services/transport.ts')
  const auth = await load('features/auth/api.ts')
  const prods = await load('features/productos/api.ts')
  const { ApiException } = await load('api/errors.ts')
  const { crearSessionStore } = await load('app/providers/sessionStore.ts')
  const { SessionContext } = await load('app/providers/SessionContext.ts')
  const { ToastContext } = await load('components/feedback/ToastContext.ts')
  const { VentaDraftProvider, useVentaDraft } = await load('features/ventas/draft/index.ts')
  const { SelectorProductosVenta } = await load('features/ventas/components/nueva/SelectorProductosVenta.tsx')

  originalTransportRequest = mock.mockTransport.request

  async function preparar({ permisos = ['registrar_venta'], negocio = 1, otroNegocio = null, antes = null } = {}) {
    mock.reiniciarMocks()
    mock.configurarMocks({ latencia: 0 })
    await auth.iniciarSesion({ username: 'admin_tienda', password: 'Demo-12345!' })
    for (const [sku, nombre] of [['dom-alfa', 'Dom Alfa'], ['dom-beta', 'Dom Beta'], ['dom-gamma', 'Dom Gamma']]) {
      await prods.crearProducto(1, { categoria_id: 1, sku, nombre, unidad: 'kg', precio_venta: '2.50' })
    }
    const base = await auth.obtenerSesion()
    const session = { ...base, negocios: base.negocios.map((item) => ({ ...item })) }
    if (otroNegocio !== null && !session.negocios.some((item) => item.id === otroNegocio)) {
      session.negocios.push({ id: otroNegocio, nombre: 'Negocio adicional', rol_id: 2, permisos: ['registrar_venta'] })
    }
    session.negocios = session.negocios.map((item) => item.id === negocio ? { ...item, permisos } : item)
    const store = crearSessionStore({
      obtenerSesion: async () => session,
      iniciarSesion: async () => session,
      cerrarSesion: async () => {},
    })
    await store.restaurar()
    if (store.getSnapshot().negocioId !== negocio) store.cambiarNegocio(negocio)
    peticiones = []
    agregadas = []
    manipulador = antes
    mock.mockTransport.request = async (request) => {
      peticiones.push({ method: request.method, path: request.path, body: request.body, signal: request.signal })
      return manipulador ? manipulador(request, originalTransportRequest) : originalTransportRequest(request)
    }
    function Arnes() {
      const venta = useVentaDraft()
      controlDraft = venta
      return h('div', null,
        h('span', { id: 'carrito-prueba' }, String(venta.draft.lineas.length)),
        h(SelectorProductosVenta, {
          busy: venta.busy,
          productosEnCarrito: venta.draft.lineas.map((linea) => linea.producto.id),
          onAgregar: (producto, presentacion) => { agregadas.push(producto.id); venta.agregar(producto, '1', presentacion ?? null) },
        }))
    }
    function Proveedor() {
      const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
      return h(ToastContext.Provider, { value: { notify: () => {} } },
        h(SessionContext.Provider, { value: { ...state, store } },
          h(VentaDraftProvider, { key: state.revision }, h(Arnes))))
    }
    await render(h(Proveedor))
    await flush()
    return store
  }

  // 1. Montaje: solo opciones de venta, búsqueda en servidor y cero explícito.
  await preparar()
  assert.ok(consultas(1).length >= 1, 'Falta la consulta inicial de opciones.')
  assert.equal(peticiones.every((item) => item.method === 'GET' && /\/ventas\/productos\/opciones\//.test(item.path)), true,
    'El selector solo consulta opciones de venta: ni listado de productos, ni categorías, ni escrituras.')
  assert.ok(document.querySelector('section[aria-label="Productos para vender"]'))
  assert.equal(document.querySelector(FORM).getAttribute('role'), 'search')
  assert.match(document.querySelector(FORM).textContent, /Buscar por nombre.*SKU/)
  await buscar('dom-')
  assert.equal(params(consultas(1).at(-1)).get('search'), 'dom-')
  assert.equal(params(consultas(1).at(-1)).get('page'), '1')
  assert.equal(items().length, 2, 'El tamaño de página del contrato es 2.')
  const texto1 = items()[0].textContent
  assert.match(texto1, /2\.50/)
  assert.match(texto1, /kg/)
  assert.match(texto1, /Sin existencias \(0\)/, 'La disponibilidad cero es explícita.')
  console.log('OK DOM montaje: solo opciones de venta, búsqueda enviada al servidor, precio, unidad y cero explícito.')

  // 2. Selección entre páginas sin perder el carrito; duplicado en una sola línea.
  assert.equal(carrito(), '0')
  const nombre1 = items()[0].querySelector('.nv-product-name').textContent
  await click(boton('Añadir ' + nombre1 + ' al carrito'))
  assert.equal(agregadas.length, 1, 'Añadir llama a onAgregar.')
  assert.equal(carrito(), '1')
  await click(boton('Siguiente'))
  assert.equal(params(consultas(1).at(-1)).get('page'), '2')
  assert.equal(params(consultas(1).at(-1)).get('search'), 'dom-', 'Paginar conserva la búsqueda.')
  assert.equal(items().length, 1)
  assert.equal(carrito(), '1', 'Cambiar de página no pierde el carrito.')
  const nombre2 = items()[0].querySelector('.nv-product-name').textContent
  await click(boton('Añadir ' + nombre2 + ' al carrito'))
  assert.equal(carrito(), '2')
  await click(boton('Añadir ' + nombre2 + ' al carrito'))
  assert.equal(agregadas.length, 3)
  assert.equal(carrito(), '2', 'El mismo producto no crea otra línea.')
  await click(boton('Anterior'))
  assert.equal(params(consultas(1).at(-1)).get('page'), '1')
  assert.equal(carrito(), '2')
  console.log('OK DOM selección: entre páginas, búsqueda conservada, carrito intacto y duplicado en una sola línea.')

  // 3. Teclado y foco: controles nativos, etiqueta visible y foco estable al añadir.
  assert.ok([...document.querySelectorAll('input, button')].every((el) => !el.hasAttribute('tabindex') || el.tabIndex >= 0))
  const anadir = items()[0].querySelector('button')
  anadir.focus()
  assert.equal(document.activeElement, anadir)
  await click(anadir)
  assert.equal(document.activeElement, anadir, 'Añadir no hace perder el foco.')
  assert.match(anadir.getAttribute('aria-label'), /^Añadir .+ al carrito$/)
  console.log('OK DOM teclado/foco: botones nativos con nombre accesible y foco estable al añadir.')

  // 4. Vacío, error y reintento.
  await buscar('no-existe-xyz')
  assert.match(document.body.textContent, /Ningún producto coincide/)
  assert.equal(boton('Siguiente', false), null)
  manipulador = () => { throw new ApiException('network_error', 'Error de red simulado.', {}, 0) }
  await buscar('dom-')
  assert.ok(document.querySelector('[role="alert"]'), 'El error se anuncia.')
  assert.equal(items().length, 0)
  manipulador = null
  await click(boton('Reintentar'))
  assert.equal(items().length, 2, 'Reintentar recupera la lista.')
  console.log('OK DOM estados: vacío, error anunciado y reintento.')

  // 5. Respuesta tardía: una búsqueda lenta no pisa a la más reciente.
  manipulador = async (request, original) => {
    if (params(request).get('search') === 'dom-alfa') await pause(250)
    return original(request)
  }
  await change(campoBusqueda(), 'dom-alfa')
  await submit(formBusqueda())
  await change(campoBusqueda(), 'dom-beta')
  await submit(formBusqueda())
  await flush(60, 8)
  assert.ok(items().length >= 1)
  assert.ok(items().every((item) => /Dom Beta/.test(item.textContent)), 'Solo se ve la búsqueda más reciente.')
  assert.equal(items().some((item) => /Dom Alfa/.test(item.textContent)), false, 'La respuesta tardía se descarta.')
  const lenta = peticiones.find((item) => params(item).get('search') === 'dom-alfa')
  assert.equal(lenta.signal?.aborted, true, 'La búsqueda anterior se cancela.')
  manipulador = null
  console.log('OK DOM respuesta tardía: la búsqueda anterior se cancela y su respuesta se descarta.')

  // 6. Cambio de negocio con el selector activo: se limpian opciones y carrito.
  let store = await preparar({ otroNegocio: 2 })
  await buscar('dom-')
  await click(boton('Añadir ' + items()[0].querySelector('.nv-product-name').textContent + ' al carrito'))
  assert.equal(carrito(), '1')
  await act(async () => store.cambiarNegocio(2))
  await flush(20, 4)
  assert.equal(carrito(), '0', 'Cambiar de negocio limpia el carrito.')
  assert.equal(items().some((item) => /Dom /.test(item.textContent)), false, 'No quedan opciones del negocio anterior.')
  assert.ok(consultas(2).length >= 1, 'Se consultan las opciones del negocio nuevo.')

  store = await preparar({ otroNegocio: 2, antes: async (request, original) => { await pause(150); return original(request) } })
  await act(async () => store.cambiarNegocio(2))
  await flush(60, 6)
  assert.equal(items().some((item) => /Dom /.test(item.textContent)), false, 'La respuesta tardía del negocio anterior se descarta.')
  console.log('OK DOM contexto: cambio de negocio limpia opciones y carrito y descarta respuestas tardías.')

  // El aviso depende del carrito actual, no del historial de clics del selector.
  await preparar()
  await buscar('dom-')
  const productoAviso = items()[0]
  await click(productoAviso.querySelector('button'))
  assert.ok(productoAviso.querySelector('[aria-label="Ya en carrito"]'))
  const productoId = controlDraft.draft.lineas[0].producto.id
  await act(async () => controlDraft.quitar(productoId)); await flush()
  assert.ok(!productoAviso.querySelector('[aria-label="Ya en carrito"]'))
  await click(productoAviso.querySelector('button'))
  await act(async () => controlDraft.vaciar()); await flush()
  assert.ok(!productoAviso.querySelector('[aria-label="Ya en carrito"]'))
  await click(productoAviso.querySelector('button'))
  await act(async () => { controlDraft.iniciarEnvio(); controlDraft.terminarEnvio(true) }); await flush()
  assert.ok(!productoAviso.querySelector('[aria-label="Ya en carrito"]'))
  console.log('OK revisión: quitar, vaciar y confirmar limpian el aviso del selector.')

  // 7. Sin permiso: ni se muestra el selector ni se consulta.
  await preparar({ permisos: [] })
  assert.equal(document.querySelector('section[aria-label="Productos para vender"]'), null)
  assert.equal(consultas(1).length, 0, 'Sin registrar_venta no se consultan opciones.')
  console.log('OK DOM permiso: sin registrar_venta no hay selector ni consultas.')
} finally {
  mock.mockTransport.request = originalTransportRequest
  await act(async () => root.unmount())
  await server.close()
  dom.window.close()
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else delete globalThis[name]
  }
  delete globalThis.IS_REACT_ACT_ENVIRONMENT
}
