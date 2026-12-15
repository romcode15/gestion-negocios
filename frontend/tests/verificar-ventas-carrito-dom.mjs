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
async function flush(ms = 10, veces = 4) {
  for (let i = 0; i < veces; i++) await act(async () => { await pause(ms) })
}
async function render(component) { await act(async () => root.render(component)) }
async function click(element) { assert.ok(element, 'Falta el elemento a pulsar'); await act(async () => element.click()); await flush() }
async function change(element, value) {
  assert.ok(element)
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(element, value)
    element.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await flush()
}
function boton(etiqueta, exigir = true) {
  const encontrado = [...document.querySelectorAll('button')]
    .find((item) => item.textContent.trim() === etiqueta || item.getAttribute('aria-label') === etiqueta)
  if (exigir) assert.ok(encontrado, 'No existe el botón ' + etiqueta)
  return encontrado ?? null
}

const SECCION = 'section[aria-label="Carrito de venta"]'
const filas = () => [...document.querySelectorAll(SECCION + ' tbody tr')]
const campo = (id) => document.querySelector('input[name="cantidad-' + id + '"]')
const total = () => document.querySelector(SECCION + ' p[aria-live="polite"]')?.textContent
const alerta = () => document.querySelector(SECCION + ' [role="alert"]')?.textContent ?? null
const producto = (id, extra = {}) => ({
  id, negocio_id: 1, sku: 'SKU-' + id, nombre: 'Producto ' + id, unidad: 'kg', precio_venta: '3.25', disponible: '10.000', ...extra,
})

let ctl = null
let mock

async function editar(id, texto, como = 'enter') {
  const el = campo(id)
  assert.ok(el, 'No existe el campo de cantidad ' + id)
  await act(async () => el.focus())
  await change(el, texto)
  if (como === 'enter') {
    await act(async () => el.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
  } else {
    await act(async () => el.blur())
  }
  await flush()
}

try {
  const load = (path) => server.ssrLoadModule('/src/' + path)
  mock = await load('mocks/services/transport.ts')
  const auth = await load('features/auth/api.ts')
  const { crearSessionStore } = await load('app/providers/sessionStore.ts')
  const { SessionContext } = await load('app/providers/SessionContext.ts')
  const { ToastContext } = await load('components/feedback/ToastContext.ts')
  const { VentaDraftProvider, useVentaDraft } = await load('features/ventas/draft/index.ts')
  const { CarritoVenta } = await load('features/ventas/components/nueva/CarritoVenta.tsx')

  async function preparar({ permisos = ['registrar_venta'], otroNegocio = null } = {}) {
    mock.reiniciarMocks()
    mock.configurarMocks({ latencia: 0 })
    await auth.iniciarSesion({ username: 'admin_tienda', password: 'Demo-12345!' })
    const base = await auth.obtenerSesion()
    const session = { ...base, negocios: base.negocios.map((item) => ({ ...item })) }
    if (otroNegocio !== null && !session.negocios.some((item) => item.id === otroNegocio)) {
      session.negocios.push({ id: otroNegocio, nombre: 'Negocio adicional', rol_id: 2, permisos: ['registrar_venta'] })
    }
    session.negocios = session.negocios.map((item) => item.id === 1 ? { ...item, permisos } : item)
    const store = crearSessionStore({
      obtenerSesion: async () => session,
      iniciarSesion: async () => session,
      cerrarSesion: async () => {},
    })
    await store.restaurar()
    if (store.getSnapshot().negocioId !== 1) store.cambiarNegocio(1)
    ctl = null
    function Arnes() {
      const venta = useVentaDraft()
      ctl = venta
      return h(CarritoVenta, {
        draft: venta.draft, busy: venta.busy,
        onCambiarCantidad: venta.cambiarCantidad, onQuitar: venta.quitar, onVaciar: venta.vaciar,
      })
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
  const agregar = async (p, cantidad) => { await act(async () => ctl.agregar(p, cantidad)); await flush() }

  // 1. Carrito vacío.
  await preparar()
  assert.ok(document.querySelector(SECCION))
  assert.match(document.body.textContent, /El carrito está vacío/)
  assert.equal(filas().length, 0)
  assert.equal(boton('Vaciar carrito', false), null, 'Vacío no ofrece vaciar.')
  console.log('OK DOM vacío: mensaje claro y sin tabla ni botón de vaciar.')

  // 2. Una fila por producto, subtotal HALF_UP y total.
  await agregar(producto(1), '0.002')
  assert.equal(filas().length, 1)
  assert.match(filas()[0].textContent, /Producto 1/)
  assert.match(filas()[0].textContent, /SKU-1/)
  assert.match(filas()[0].textContent, /3\.25/)
  assert.equal(campo(1).value, '0.002')
  assert.match(filas()[0].textContent, /0\.01/, '0.002 x 3.25 = 0.0065 sube a 0.01.')
  assert.equal(total(), 'Total: 0.01')
  await agregar(producto(1), '0.750')
  assert.equal(filas().length, 1, 'Repetir no crea otra fila.')
  assert.equal(campo(1).value, '0.752', 'El campo refleja la cantidad sumada desde fuera.')
  assert.match(filas()[0].textContent, /2\.44/)
  assert.equal(total(), 'Total: 2.44')
  console.log('OK DOM líneas: una fila por producto, cantidad sumada, subtotal HALF_UP y total.')

  // 3. Editar con Enter.
  await editar(1, '2.5')
  assert.equal(campo(1).value, '2.500')
  assert.equal(ctl.draft.lineas[0].cantidad, '2.500')
  assert.match(filas()[0].textContent, /8\.13/, '2.5 x 3.25 = 8.125 sube a 8.13.')
  assert.equal(total(), 'Total: 8.13')
  assert.equal(alerta(), null)
  console.log('OK DOM edición: Enter aplica, formatea a 3 decimales y recalcula.')

  // 4. Cantidad inválida: aviso, vuelve a la anterior y el borrador no cambia.
  await editar(1, 'abc', 'blur')
  assert.match(alerta() ?? '', /No se aplicó/)
  assert.equal(campo(1).value, '2.500')
  assert.equal(ctl.draft.lineas[0].cantidad, '2.500')
  assert.equal(total(), 'Total: 8.13')
  assert.equal(campo(1).getAttribute('aria-invalid'), 'true')
  for (const malo of ['0', '-1', '1,5', '1e3', '1.0005']) {
    await editar(1, malo, 'blur')
    assert.ok(alerta(), 'Se esperaba aviso para ' + malo)
    assert.equal(ctl.draft.lineas[0].cantidad, '2.500', 'Sin cambios para ' + malo)
  }
  console.log('OK DOM inválidos: aviso por campo, última cantidad válida conservada y borrador intacto.')

  // 5. Unidad entera.
  await agregar(producto(2, { unidad: 'unidad', precio_venta: '0.10' }), '3')
  assert.equal(filas().length, 2)
  assert.equal(total(), 'Total: 8.43')
  await editar(2, '1.5')
  assert.match(document.getElementById('cantidad-aviso-2')?.textContent ?? '', /enteras/)
  assert.equal(campo(2).value, '3.000')
  assert.equal(ctl.draft.lineas.find((l) => l.producto.id === 2).cantidad, '3.000')
  console.log('OK DOM unidad entera: 1.5 se rechaza con motivo y conserva la cantidad.')

  // 6. Teclado y móvil: controles nativos y tabla con desplazamiento propio.
  assert.equal(campo(1).tagName, 'INPUT')
  assert.match(campo(1).getAttribute('aria-label'), /^Cantidad de Producto 1$/)
  assert.equal(campo(1).getAttribute('inputmode'), 'decimal')
  assert.equal(campo(2).getAttribute('inputmode'), 'numeric')
  assert.ok(boton('Quitar Producto 1 del carrito'))
  const region = document.querySelector('[aria-label="Líneas del carrito"]')
  assert.equal(region.style.overflowX, 'auto', 'La tabla se desplaza dentro de su contenedor.')
  assert.equal(region.tabIndex, 0, 'El contenedor se puede recorrer con teclado.')
  console.log('OK DOM teclado/móvil: etiquetas, inputmode por unidad y contenedor desplazable.')

  // 7. Quitar una línea.
  await click(boton('Quitar Producto 2 del carrito'))
  assert.equal(filas().length, 1)
  assert.equal(total(), 'Total: 8.13')
  console.log('OK DOM quitar: la línea desaparece y el total se recalcula.')

  // 8. Vaciar con confirmación.
  await click(boton('Vaciar carrito'))
  assert.match(document.body.textContent, /¿Quitar los 1 productos del carrito\?/)
  await click(boton('Cancelar'))
  assert.equal(filas().length, 1, 'Cancelar no borra nada.')
  await click(boton('Vaciar carrito'))
  await click(boton('Sí, vaciar'))
  assert.equal(filas().length, 0)
  assert.match(document.body.textContent, /El carrito está vacío/)
  console.log('OK DOM vaciar: pide confirmación, cancelar conserva y confirmar vacía.')

  // 9. Máximo de 100 productos.
  await act(async () => { for (let id = 1; id <= 100; id++) ctl.agregar(producto(id, { unidad: 'unidad' }), '1') })
  await flush()
  assert.equal(filas().length, 100)
  assert.match(document.body.textContent, /100 de 100 productos distintos/)
  assert.match(document.body.textContent, /Llegaste al máximo de 100/)
  console.log('OK DOM máximo: 100 líneas y aviso de límite.')

  // 10. Envío en curso: se bloquea la edición.
  await preparar()
  await agregar(producto(1), '1')
  await act(async () => { ctl.iniciarEnvio() })
  await flush()
  assert.equal(campo(1).disabled, true, 'Durante el envío no se edita la cantidad.')
  assert.equal(boton('Quitar Producto 1 del carrito').disabled, true)
  assert.equal(boton('Vaciar carrito').disabled, true)
  await act(async () => { ctl.terminarEnvio(false) })
  await flush()
  assert.equal(campo(1).disabled, false)
  console.log('OK DOM envío: editar, quitar y vaciar se bloquean mientras se envía.')

  // 11. Cambio de negocio limpia el carrito.
  const store = await preparar({ otroNegocio: 2 })
  await agregar(producto(1), '1')
  assert.equal(filas().length, 1)
  await act(async () => store.cambiarNegocio(2))
  await flush(20, 4)
  assert.equal(filas().length, 0, 'Cambiar de negocio limpia el carrito.')
  console.log('OK DOM contexto: cambiar de negocio deja el carrito vacío.')

  // 12. Sin permiso: no hay carrito.
  await preparar({ permisos: [] })
  assert.equal(document.querySelector(SECCION), null)
  assert.equal(ctl, null)
  console.log('OK DOM permiso: sin registrar_venta no se muestra el carrito.')
} finally {
  await act(async () => root.unmount())
  await server.close()
  dom.window.close()
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else delete globalThis[name]
  }
  delete globalThis.IS_REACT_ACT_ENVIRONMENT
}