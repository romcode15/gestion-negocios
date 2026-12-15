import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import React, { act } from 'react'
import { JSDOM } from 'jsdom'
import { createServer } from './helpers/vite.mjs'

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost:5173/negocio/ventas' })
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
  const prototype = element.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value)
    element.dispatchEvent(new window.Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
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
function boton(etiqueta, exigir = true, raiz = document) {
  const encontrado = [...raiz.querySelectorAll('button')]
    .find((item) => item.textContent.trim() === etiqueta || item.getAttribute('aria-label') === etiqueta)
  if (exigir) assert.ok(encontrado, 'No existe el botón ' + etiqueta)
  return encontrado ?? null
}
function campo(name, formulario = null) {
  const elemento = document.querySelector((formulario ? formulario + ' ' : '') + '[name="' + name + '"]')
  assert.ok(elemento, 'No existe el campo ' + name)
  return elemento
}
function formulario(etiqueta, exigir = true) {
  const elemento = document.querySelector('form[aria-label="' + etiqueta + '"]')
  if (exigir) assert.ok(elemento, 'No existe el formulario ' + etiqueta)
  return elemento
}
function regionDetalle(id, exigir = true) {
  const elemento = document.querySelector('[role="region"][aria-label="Detalle de la venta ' + id + '"]')
  if (exigir) assert.ok(elemento, 'No se montó el panel de la venta ' + id)
  return elemento
}
function movimientos() { return document.querySelector('[aria-label="Trazabilidad de movimientos"]') }
function tarjetaMovimientos() {
  return [...document.querySelectorAll('section.collection-card')]
    .find((item) => item.querySelector('h2')?.textContent === 'Trazabilidad de movimientos') ?? null
}
function filasMovimientos() { return [...document.querySelectorAll('[aria-label="Trazabilidad de movimientos"] table tbody tr')] }
function textoDetalle() { return document.querySelector('#root').textContent }

let mock
let originalTransportRequest
let peticiones = []
let manipulador = null
let ventaMultilineaId = null

try {
  const load = (path) => server.ssrLoadModule('/src/' + path)
  mock = await load('mocks/services/transport.ts')
  const auth = await load('features/auth/api.ts')
  const ventas = await load('features/ventas/api.ts')
  const productos = await load('features/productos/api.ts')
  const movimientosApi = await load('features/movimientos/api.ts')
  const { ApiException } = await load('api/errors.ts')
  const { crearSessionStore } = await load('app/providers/sessionStore.ts')
  const { SessionContext } = await load('app/providers/SessionContext.ts')
  const { ToastContext } = await load('components/feedback/ToastContext.ts')
  const { VentasPage } = await load('features/ventas/pages/index.ts')
  const { DetalleVentaPanel } = await load('features/ventas/components/consulta/DetalleVentaPanel.tsx')

  originalTransportRequest = mock.mockTransport.request

  function ruta(item) { return new URL(item.path, 'http://mock.local').pathname }
  function params(item) { return new URL(item.path, 'http://mock.local').searchParams }
  function consultasDetalle(id) {
    return peticiones.filter((item) => item.method === 'GET' && new RegExp('/ventas/' + id + '/$').test(ruta(item)))
  }
  function consultasMovimientos() {
    return peticiones.filter((item) => item.method === 'GET' && /\/ventas\/[1-9]\d*\/movimientos\/$/.test(ruta(item)))
  }
  function consultasListado() {
    return peticiones.filter((item) => item.method === 'GET' && /\/ventas\/$/.test(ruta(item)))
  }
  function escriturasVenta() {
    return peticiones.filter((item) => item.method !== 'GET' && /\/ventas\//.test(ruta(item)))
  }

  async function preparar({ permisos = ['listar_ventas'], negocio = 2, username = 'admin_ferreteria',
    otroNegocio = null, desactivarProducto = false, multilinea = false } = {}) {
    mock.reiniciarMocks()
    mock.configurarMocks({ latencia: 0 })
    await auth.iniciarSesion({ username, password: 'Demo-12345!' })
    if (desactivarProducto) await productos.actualizarProducto(2, 4, { activo: false })
    ventaMultilineaId = null
    if (multilinea) {
      const auxiliares = []
      for (const [sku, nombre] of [['F8-AUX-1', 'Auxiliar F8 uno'], ['F8-AUX-2', 'Auxiliar F8 dos']]) {
        const producto = await productos.crearProducto(2, { categoria_id: 3, sku, nombre, unidad: 'kg', precio_venta: '8.00' })
        await movimientosApi.registrarMovimiento(2, { producto_id: producto.id, tipo: 'entrada', cantidad: '1.000',
          motivo: 'Carga para verificar trazabilidad F8', clave_operacion: randomUUID() })
        auxiliares.push(producto.id)
      }
      const detalles = [4, ...auxiliares].map((producto_id) => ({ producto_id, cantidad: '0.100', precio_unitario_esperado: '8.00' }))
      const creada = await ventas.registrarVenta(2, { clave_operacion: randomUUID(), observaciones: 'Venta multilínea F8', detalles })
      ventaMultilineaId = creada.id
    }
    const base = await auth.obtenerSesion()
    const session = { ...base, negocios: base.negocios.map((item) => ({ ...item })) }
    if (otroNegocio !== null && !session.negocios.some((item) => item.id === otroNegocio)) {
      session.negocios.push({ id: otroNegocio, nombre: 'Negocio adicional', rol_id: 2, permisos: [] })
    }
    if (permisos !== null && session.negocios.some((item) => item.id === negocio)) {
      session.negocios = session.negocios.map((item) => item.id === negocio ? { ...item, permisos } : item)
    }
    const store = crearSessionStore({
      obtenerSesion: async () => session,
      iniciarSesion: async () => session,
      cerrarSesion: async () => {},
    })
    await store.restaurar()
    if (store.getSnapshot().negocioId !== negocio) store.cambiarNegocio(negocio)
    peticiones = []
    manipulador = null
    mock.mockTransport.request = async (request) => {
      peticiones.push({ method: request.method, path: request.path, body: request.body, signal: request.signal })
      return manipulador ? manipulador(request, originalTransportRequest) : originalTransportRequest(request)
    }
    function Proveedor() {
      const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
      return h(ToastContext.Provider, { value: { notify: () => {} } },
        h(SessionContext.Provider, { value: { ...state, store } }, h(VentasPage, { key: state.revision })))
    }
    await render(h(Proveedor))
    await flush()
    return store
  }

  // 1. Selección desde el listado: snapshot canónico, anulación auditada y vínculos paginados.
  await preparar({ permisos: ['listar_ventas'] })
  await click(boton('Abrir detalle de la venta 2'))
  assert.ok(regionDetalle(2))
  assert.equal(document.querySelector('[role="dialog"]'), null, 'F8 no abre modales.')
  assert.ok(consultasDetalle(2).length >= 1, 'Falta GET de detalle autorizado.')
  assert.ok(consultasMovimientos().length >= 1, 'Falta GET de vínculos.')
  const lineas = regionDetalle(2).querySelector('[aria-label="Líneas históricas de la venta 2"]')
  assert.deepEqual([...lineas.querySelectorAll('table th')].map((item) => item.textContent),
    ['SKU', 'Nombre', 'Unidad', 'Cantidad', 'Precio unitario', 'Subtotal'])
  let detalle = regionDetalle(2).textContent
  for (const valor of ['COMUN-01', 'Artículo común', 'kg', '0.500', '8.00', '4.00', 'admin_ferreteria',
    'Venta de demostración 2', 'anulada', '10000000-0000-4000-8000-000000000002',
    'Anulación de demostración', '10000000-0000-4000-8000-000000000003']) {
    assert.match(detalle, new RegExp(valor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'Falta el dato histórico ' + valor)
  }
  assert.ok(regionDetalle(2).querySelector('time[datetime="2025-12-31T12:00:00.000Z"]'))
  assert.ok(regionDetalle(2).querySelector('[aria-label="Anulación auditada"] time[datetime="2025-12-31T13:00:00.000Z"]'))
  assert.equal(boton('Solicitar anulación', false), null, 'Una venta anulada no ofrece anulación.')
  assert.ok(movimientos(), 'Falta la región de trazabilidad.')
  assert.deepEqual([...movimientos().querySelectorAll('table th')].map((item) => item.textContent),
    ['Línea', 'Operación', 'Movimiento', 'Actor', 'Fecha', 'Saldo anterior', 'Delta', 'Saldo posterior'])
  assert.equal(filasMovimientos().length, 2)
  const trazas = filasMovimientos().map((fila) => fila.textContent)
  assert.match(trazas[0], /Detalle #2/)
  assert.match(trazas[0], /Salida por venta · salida/)
  assert.match(trazas[0], /-0\.500/)
  assert.match(trazas[0], /0\.500/)
  assert.match(trazas[0], /2025-12-31 12:00 UTC/)
  assert.match(trazas[1], /Reposición por anulación · entrada/)
  assert.match(trazas[1], /0\.500/)
  assert.match(trazas[1], /2025-12-31 13:00 UTC/)
  assert.equal(escriturasVenta().length, 0, 'F8 solo lee.')
  assert.equal(peticiones.some((item) => /\/existencias\/|\/productos\/?\?/.test(ruta(item))), false,
    'El detalle no consulta existencias ni catálogo general.')
  await click(boton('Cerrar detalle'))
  assert.equal(regionDetalle(2, false), null)
  console.log('OK F8 detalle: selección, snapshot, auditoría, trazabilidad paginada y solo lectura.')

  // 2. Permissions alternativos: detalle por ID sin listado y sin permisos ajenos.
  for (const permiso of ['registrar_venta', 'anular_venta']) {
    await preparar({ permisos: [permiso] })
    assert.equal(formulario('Filtrar ventas', false), null)
    assert.equal(consultasListado().length, 0, 'Sin listar_ventas no se consulta el listado.')
    await change(campo('venta_id', 'form[aria-label="Abrir venta por ID"]'), '1')
    await submit(formulario('Abrir venta por ID'))
    assert.ok(regionDetalle(1))
    assert.ok(consultasDetalle(1).length >= 1)
    assert.ok(consultasMovimientos().length >= 1)
    assert.equal(consultasListado().length, 0)
    assert.equal(boton('Solicitar anulación', false) !== null, permiso === 'anular_venta')
    if (permiso === 'anular_venta') {
      await click(boton('Solicitar anulación'))
      assert.equal(document.querySelectorAll('[role="dialog"]').length, 1, 'F9 abre un único diálogo desde el panel.')
      assert.equal(regionDetalle(1).querySelector('[role="dialog"]'), null, 'El diálogo no se anida en el panel.')
      assert.match(document.querySelector('[role="dialog"]').textContent, /Anular venta #1/)
      await click(boton('Cancelar'))
    }
  }
  console.log('OK F8 permisos: registrar/anular por ID, sin listado y un único modal F9 fuera del panel.')

  // 3. Un registrador sin listado tampoco necesita listar_movimientos ni catálogo.
  await preparar({ permisos: ['registrar_venta'] })
  await change(campo('venta_id', 'form[aria-label="Abrir venta por ID"]'), '2')
  await submit(formulario('Abrir venta por ID'))
  assert.ok(consultasMovimientos().length >= 1)
  assert.equal(peticiones.some((item) => /\/movimientos\/$/.test(ruta(item)) && !/ventas\/\d+\/movimientos\/$/.test(ruta(item))), false)
  assert.equal(peticiones.some((item) => /\/productos\/opciones\//.test(ruta(item))), false)
  console.log('OK F8 sin catálogo: vínculos autorizados sin listar_movimientos ni opciones.')

  // 4. Cambios posteriores del catálogo no alteran el snapshot histórico.
  await preparar({ permisos: ['listar_ventas'], desactivarProducto: true })
  await click(boton('Abrir detalle de la venta 2'))
  detalle = regionDetalle(2).textContent
  for (const valor of ['COMUN-01', 'Artículo común', 'kg', '0.500', '8.00', '4.00']) {
    assert.match(detalle, new RegExp(valor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  }
  assert.match(filasMovimientos().map((fila) => fila.textContent).join(' '), /-0\.500/)
  assert.equal((await productos.obtenerProducto(2, 4)).activo, false)
  console.log('OK F8 snapshot: producto inactivo, detalle y vínculos históricos intactos.')

  // 5. Paginación de vínculos, 404 de página inválida y conservación de la selección.
  await preparar({ permisos: ['listar_ventas'], multilinea: true })
  assert.ok(ventaMultilineaId)
  await click(boton('Abrir detalle de la venta ' + ventaMultilineaId))
  assert.match(tarjetaMovimientos().textContent, /3 registros/)
  assert.equal(filasMovimientos().length, 2)
  await click(boton('Siguiente', true, tarjetaMovimientos()))
  assert.equal(params(consultasMovimientos().at(-1)).get('page'), '2')
  assert.equal(filasMovimientos().length, 1)
  manipulador = (request, original) => {
    if (params(request).get('page') === '2') {
      manipulador = null
      throw new ApiException('not_found', 'La página ya no existe.', {}, 404)
    }
    return original(request)
  }
  await click(boton('Anterior', true, tarjetaMovimientos()))
  await click(boton('Siguiente', true, tarjetaMovimientos()))
  const recuperada = consultasMovimientos().at(-1)
  assert.equal(params(recuperada).get('page'), '1', 'Una página inválida recupera la primera.')
  assert.ok(regionDetalle(ventaMultilineaId), 'La recuperación conserva la venta seleccionada.')
  console.log('OK F8 paginación: vínculos page=2, 404 y recuperación sin perder la selección.')

  // 6. Error/reintento del detalle y de los vínculos, sin datos parciales.
  await preparar({ permisos: ['listar_ventas'] })
  manipulador = () => { throw new ApiException('network_error', 'Error de red simulado.', {}, 0) }
  await click(boton('Abrir detalle de la venta 1'))
  assert.ok(document.querySelector('[role="alert"]'))
  assert.equal(regionDetalle(1, false)?.textContent.includes('Venta de demostración'), false)
  manipulador = null
  await click(boton('Reintentar'))
  assert.ok(regionDetalle(1))
  manipulador = (request, original) => {
    if (/\/ventas\/1\/movimientos\/$/.test(ruta(request))) throw new ApiException('network_error', 'Error de red simulado.', {}, 0)
    return original(request)
  }
  await click(boton('Abrir detalle de la venta 2'))
  await click(boton('Abrir detalle de la venta 1'))
  manipulador = null
  assert.ok(tarjetaMovimientos().querySelector('[role="alert"]'))
  await click(boton('Reintentar', true, tarjetaMovimientos()))
  assert.equal(filasMovimientos().length, 1)
  console.log('OK F8 errores: detalle y vínculos muestran error, reintentan y no filtran datos parciales.')

  // 7. Tenant ajeno, sin permiso e inactivos: 404 sin información filtrada.
  await preparar({ permisos: ['registrar_venta'], negocio: 1, otroNegocio: 1 })
  await change(campo('venta_id', 'form[aria-label="Abrir venta por ID"]'), '1')
  await submit(formulario('Abrir venta por ID'))
  assert.ok(document.querySelector('[role="alert"]'))
  assert.equal(movimientos(), null, 'Un 404 ajeno no consulta vínculos.')
  assert.doesNotMatch(textoDetalle(), /Artículo común|Venta de demostración/)
  await preparar({ username: 'compartido', permisos: null })
  assert.match(textoDetalle(), /No tienes permiso para listar ventas/)
  assert.equal(formulario('Abrir venta por ID', false), null)
  assert.equal(consultasDetalle(1).length, 0)
  await auth.iniciarSesion({ username: 'admin_ferreteria', password: 'Demo-12345!' })
  mock.configurarMocks({ usuariosInactivos: [3] })
  await assert.rejects(() => auth.obtenerSesion(), (error) => error.code === 'not_authenticated')
  mock.configurarMocks({ usuariosInactivos: [] })
  console.log('OK F8 contexto: tenant ajeno, sin permiso y cuenta inactiva sin filtrar datos.')

  // 8. Cambio rápido de selección/negocio y refresco tras anulación (simula F9).
  await preparar({ permisos: ['listar_ventas'] })
  manipulador = async (request, original) => {
    if (/\/ventas\/2\/$/.test(ruta(request))) { await pause(180); manipulador = null }
    return original(request)
  }
  await click(boton('Abrir detalle de la venta 2'))
  await click(boton('Abrir detalle de la venta 1'))
  await flush(60, 4)
  assert.ok(regionDetalle(1))
  assert.equal(regionDetalle(2, false), null)
  assert.doesNotMatch(textoDetalle(), /Venta de demostración 2/)
  assert.match(textoDetalle(), /Venta de demostración 1/)
  const store = await preparar({ permisos: ['listar_ventas'], otroNegocio: 1 })
  manipulador = async (request, original) => {
    if (/\/ventas\/1\/$/.test(ruta(request))) { await pause(180); manipulador = null }
    return original(request)
  }
  await click(boton('Abrir detalle de la venta 1'))
  await act(async () => store.cambiarNegocio(1))
  await flush(60, 4)
  assert.equal(regionDetalle(1, false), null)
  assert.equal(document.querySelector('[aria-label="Trazabilidad de movimientos"]'), null)

  await preparar({ permisos: ['listar_ventas'] })
  function HarnessRefresco({ store: sesionStore }) {
    const [refresco, setRefresco] = React.useState(0)
    const state = React.useSyncExternalStore(sesionStore.subscribe, sesionStore.getSnapshot, sesionStore.getSnapshot)
    return h(ToastContext.Provider, { value: { notify: () => {} } },
      h(SessionContext.Provider, { value: { ...state, store: sesionStore } },
        h('div', null,
          h(DetalleVentaPanel, {
            ventaId: 1, refreshKey: refresco, onCargada: () => {}, onSolicitarAnulacion: () => {},
          }),
          h('button', { onClick: () => setRefresco((valor) => valor + 1) }, 'Refrescar externo'))))
  }
  const storeRefresco = await preparar({ permisos: ['listar_ventas'] })
  await render(h(HarnessRefresco, { store: storeRefresco }))
  await flush()
  assert.match(regionDetalle(1).textContent, /confirmada/)
  await ventas.anularVenta(2, 1, { clave_operacion: randomUUID(), motivo: 'Anulación para verificar F8' })
  await click(boton('Refrescar externo'))
  assert.match(regionDetalle(1).textContent, /anulada/)
  assert.match(regionDetalle(1).textContent, /Anulación para verificar F8/)
  assert.match(filasMovimientos().map((fila) => fila.textContent).join(' '), /Reposición por anulación/)
  assert.equal(filasMovimientos().length, 2)
  console.log('OK F8 contexto/refresco: selección y negocio cambian sin datos previos; anulación refresca detalle y vínculos.')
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
