import assert from 'node:assert/strict'
import React, { act } from 'react'
import { JSDOM } from 'jsdom'
import { createServer } from './helpers/vite.mjs'

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost:5173/' })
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
originals.set('requestAnimationFrame', Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame'))
Object.defineProperty(globalThis, 'requestAnimationFrame', { configurable: true, value: (fn) => setTimeout(fn, 0) })
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = await import('react-dom/client')
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const root = createRoot(document.getElementById('root'))
const h = React.createElement
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function flush() { for (let i = 0; i < 8; i++) await act(async () => { await pause(10) }) }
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
async function submit(twice = false) {
  const form = document.querySelector('[role="dialog"] form')
  assert.ok(form, 'No hay formulario en el diálogo.')
  await act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
    if (twice) form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
}
function boton(etiqueta, exigir = true) {
  const encontrado = [...document.querySelectorAll('button')]
    .find((item) => item.textContent.trim() === etiqueta || item.getAttribute('aria-label') === etiqueta)
  if (exigir) assert.ok(encontrado, 'No existe el botón ' + etiqueta)
  return encontrado ?? null
}
function campo(name) {
  const elemento = document.querySelector('[role="dialog"] [name="' + name + '"]')
  assert.ok(elemento, 'No existe el campo ' + name)
  return elemento
}
function dialogo() { return document.querySelector('[role="dialog"]') }
function titulo(dialog) { return document.getElementById(dialog.getAttribute('aria-labelledby')).textContent }
function pagina(items) { return { count: items.length, next: null, previous: null, results: items } }
function productoResumen(id, sku, nombre, unidad) {
  return { id, negocio_id: 1, sku, nombre, unidad, activo: true, categoria_id: 1, categoria_nombre: 'General' }
}

let mock
let originalTransportRequest
let ApiException
let peticiones = []
let manipulador = null
let notificaciones = []
let f4

function crearEstadoF4() {
  return {
    config: {
      negocio_id: 1,
      version: 1,
      unidades_habilitadas: ['unidad', 'kg', 'g'],
      marcas: false,
      fabricantes: false,
      atributos: false,
      presentaciones: true,
      codigos_barras: true,
      imagenes: false,
      documentos: false,
      lotes: true,
      vencimientos: true,
      dias_alerta_vencimiento: 30,
      unidades_disponibles: [
        { codigo: 'unidad', nombre: 'Unidad', dimension: 'conteo', factor_referencia: '1.000000' },
        { codigo: 'kg', nombre: 'Kilogramo', dimension: 'masa', factor_referencia: '1.000000' },
        { codigo: 'g', nombre: 'Gramo', dimension: 'masa', factor_referencia: '0.001000' },
      ],
    },
    productos: {
      1: {
        id: 1, negocio_id: 1, categoria_id: 1, categoria_nombre: 'General', sku: 'COMUN-01',
        nombre: 'Artículo común', descripcion: '', unidad: 'unidad', precio_venta: '3.00', stock_minimo: '0.000',
        activo: true, control_lotes: true, control_vencimiento: true,
      },
      2: {
        id: 2, negocio_id: 1, categoria_id: 1, categoria_nombre: 'General', sku: 'PESO-01',
        nombre: 'Producto por peso', descripcion: '', unidad: 'kg', precio_venta: '2.00', stock_minimo: '0.000',
        activo: true, control_lotes: true, control_vencimiento: false,
      },
    },
    existencias: {
      1: {
        id: 11, negocio_id: 1, producto: productoResumen(1, 'COMUN-01', 'Artículo común', 'unidad'),
        cantidad: '100.000', stock_minimo: '0.000', bajo_minimo: false, version: 5,
        vendible: '100.000', no_vendible: '0.000', control_lotes: true,
      },
      2: {
        id: 12, negocio_id: 1, producto: productoResumen(2, 'PESO-01', 'Producto por peso', 'kg'),
        cantidad: '10.000', stock_minimo: '0.000', bajo_minimo: false, version: 3,
        vendible: '10.000', no_vendible: '0.000', control_lotes: true,
      },
    },
    presentaciones: {
      1: [{
        id: 9, negocio_id: 1, producto_id: 1, nombre: 'Caja de 12', factor: '12.000000',
        precio_venta: '30.00', codigo_barras: null, activo: true,
      }],
      2: [],
    },
    lotes: {
      1: [
        { id: 201, negocio_id: 1, producto_id: 1, codigo: 'F-01', fecha_vencimiento: '2027-12-31', cantidad: '20.000', version: 1, estado: 'vigente', vendible: '20.000' },
        { id: 202, negocio_id: 1, producto_id: 1, codigo: 'F-02', fecha_vencimiento: '2028-12-31', cantidad: '80.000', version: 1, estado: 'vigente', vendible: '80.000' },
      ],
      2: [
        { id: 301, negocio_id: 1, producto_id: 2, codigo: 'KG-01', fecha_vencimiento: null, cantidad: '10.000', version: 1, estado: 'sin_fecha', vendible: '10.000' },
      ],
    },
    conflictoMovimiento: null,
    conflictoAjuste: null,
  }
}

function respuestaMovimiento(body, cantidad = body.cantidad ?? '0.000') {
  return {
    id: 900, negocio_id: 1, producto: productoResumen(body.producto_id, 'COMUN-01', 'Artículo común', 'unidad'),
    usuario: { id: 1, username: 'admin_tienda', is_active: true }, tipo: body.tipo, cantidad,
    saldo_anterior: '100.000', saldo_posterior: '101.000', motivo: body.motivo,
    clave_operacion: body.clave_operacion, creado_en: new Date().toISOString(),
  }
}

function manejadorF4(estado) {
  return async (request, original) => {
    const url = new URL(request.path, 'http://mock.local')
    const ruta = url.pathname
    if (request.method === 'GET' && ruta === '/negocios/1/configuracion/productos/') {
      return structuredClone(estado.config)
    }
    const producto = /^\/negocios\/1\/productos\/opciones\/(\d+)\/$/.exec(ruta)
    if (request.method === 'GET' && producto) {
      const id = Number(producto[1])
      const { negocio_id, sku, nombre, unidad, control_lotes, control_vencimiento } = estado.productos[id]
      const { cantidad, vendible, no_vendible, version } = estado.existencias[id]
      const presentaciones = estado.presentaciones[id].filter(({ activo }) => activo)
        .map(({ id, nombre, factor, codigo_barras }) => ({ id, nombre, factor, codigo_barras }))
      return {
        id, negocio_id, sku, nombre, unidad, control_lotes, control_vencimiento, codigo_barras: null,
        configuracion_version: estado.config.version, presentaciones,
        unidades_operacion: unidad === 'kg' ? ['kg', 'g'] : ['unidad'],
        existencia: { cantidad, vendible, no_vendible, version },
      }
    }
    const lotes = /^\/negocios\/1\/productos\/(\d+)\/lotes\/$/.exec(ruta)
    if (request.method === 'GET' && lotes) {
      return pagina(structuredClone(estado.lotes[Number(lotes[1])] ?? []))
    }
    if (request.method === 'GET' && /^\/negocios\/1\/(existencias|productos)\/\d+\/$/.test(ruta)) {
      throw new ApiException('permission_denied', 'La consulta requiere otro permiso.', {}, 403)
    }
    if (request.method === 'POST' && ruta === '/negocios/1/movimientos/') {
      if (estado.conflictoMovimiento) {
        const error = estado.conflictoMovimiento
        estado.conflictoMovimiento = null
        throw new ApiException('conflict', 'La operación o el saldo cambió. Revisa los datos antes de volver a enviar.', error)
      }
      return respuestaMovimiento(request.body)
    }
    if (request.method === 'POST' && ruta === '/negocios/1/ajustes/') {
      if (estado.conflictoAjuste) {
        const error = estado.conflictoAjuste
        estado.conflictoAjuste = null
        throw new ApiException('conflict', 'La operación o el saldo cambió. Revisa los datos antes de volver a enviar.', error)
      }
      return respuestaMovimiento({ ...request.body, tipo: 'ajuste' }, '-2.000')
    }
    return original(request)
  }
}

try {
  const load = (path) => server.ssrLoadModule('/src/' + path)
  mock = await load('mocks/services/transport.ts')
  const auth = await load('features/auth/api.ts')
  const { ApiException: ApiExceptionCargada } = await load('api/errors.ts')
  ApiException = ApiExceptionCargada
  const { crearSessionStore } = await load('app/providers/sessionStore.ts')
  const { SessionContext } = await load('app/providers/SessionContext.ts')
  const { ToastContext } = await load('components/feedback/ToastContext.ts')
  const { MovimientosPage } = await load('features/movimientos/pages/index.tsx')

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  originalTransportRequest = mock.mockTransport.request

  function posts(ruta = '/movimientos/') {
    return peticiones.filter((item) => item.method === 'POST' && item.path.endsWith(ruta))
  }
  async function abrir(etiqueta) {
    await click(boton(etiqueta))
    const dialog = dialogo()
    assert.ok(dialog, 'El botón no abrió el modal.')
    assert.equal(document.activeElement.id, 'producto_id', 'El foco inicial debe estar en el producto.')
    return dialog
  }
  async function preparar({ permisos, estado = crearEstadoF4() } = {}) {
    mock.reiniciarMocks()
    mock.configurarMocks({ latencia: 0 })
    await auth.iniciarSesion({ username: 'admin_tienda', password: 'Demo-12345!' })
    const base = await auth.obtenerSesion()
    const session = {
      ...base,
      negocios: base.negocios.map((item) => item.id === 1 ? { ...item, permisos } : item),
    }
    const store = crearSessionStore({
      obtenerSesion: async () => session,
      iniciarSesion: async () => session,
      cerrarSesion: async () => {},
    })
    await store.restaurar()
    if (store.getSnapshot().negocioId !== 1) store.cambiarNegocio(1)
    peticiones = []
    notificaciones = []
    f4 = estado
    manipulador = manejadorF4(estado)
    mock.mockTransport.request = async (request) => {
      peticiones.push({ method: request.method, path: request.path, body: request.body })
      return manipulador(request, originalTransportRequest)
    }
    function Proveedor() {
      const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
      return h(ToastContext.Provider, { value: { notify: (notice) => notificaciones.push(notice) } },
        h(SessionContext.Provider, { value: { ...state, store } }, h(MovimientosPage, { key: state.revision })))
    }
    await render(h(Proveedor))
    return store
  }

  // 1. Entrada F4: presentación convertida a base, lote existente y lote nuevo.
  await preparar({ permisos: ['registrar_entrada'] })
  let dialog = await abrir('Entrada')
  await change(campo('producto_id'), '1')
  assert.ok(peticiones.some((item) => item.method === 'GET' && item.path === '/negocios/1/configuracion/productos/'))
  assert.ok(peticiones.some((item) => item.path === '/negocios/1/productos/opciones/1/'))
  assert.ok(!peticiones.some((item) => /\/(existencias|productos)\/\d+\/$/.test(item.path)))
  assert.ok(peticiones.some((item) => item.path === '/negocios/1/productos/1/lotes/?page=1'))
  assert.match(dialog.textContent, /Saldo actual: 100\.000 unidad\. Versión: 5\./)
  assert.match(dialog.textContent, /Vendible: 100\.000 unidad/)
  assert.equal(campo('modo_cantidad').value, 'base')
  assert.ok([...campo('modo_cantidad').options].some((option) => option.value === 'p:9'))
  await change(campo('modo_cantidad'), 'p:9')
  await change(campo('cantidad'), '2')
  assert.match(dialog.textContent, /Equivale a 24\.000 unidad base/)
  await change(campo('lote_1_lote_id'), '201')
  await change(campo('lote_1_cantidad'), '20.000')
  await click(boton('Añadir lote nuevo'))
  await change(campo('lote_2_codigo'), 'F-03')
  await change(campo('lote_2_fecha_vencimiento'), '2029-12-31')
  await change(campo('lote_2_cantidad'), '3.000')
  await change(campo('motivo'), 'Recepción F4')
  await submit()
  assert.match(dialog.textContent, /La suma de los lotes \(23\.000\) debe coincidir con la cantidad base \(24\.000\)/)
  assert.equal(posts().length, 0)
  await change(campo('lote_2_cantidad'), '4.000')
  await submit(true)
  assert.equal(posts().length, 1, 'El bloqueo síncrono evita el doble envío.')
  const entrada = posts()[0].body
  assert.deepEqual(entrada, {
    producto_id: 1,
    tipo: 'entrada',
    cantidad: '2.000',
    presentacion_id: 9,
    factor_esperado: '12.000000',
    unidad_esperada: 'unidad',
    configuracion_version_esperada: 1,
    version_esperada: 5,
    motivo: 'Recepción F4',
    lotes: [
      { lote_id: 201, cantidad: '20.000' },
      { codigo: 'F-03', fecha_vencimiento: '2029-12-31', cantidad: '4.000' },
    ],
    clave_operacion: entrada.clave_operacion,
  })
  assert.match(entrada.clave_operacion, UUID)
  assert.equal(dialogo(), null)
  assert.match(document.body.textContent, /Entrada registrada correctamente/)
  assert.equal(notificaciones.length, 1)
  console.log('OK F9 entrada: presentación, conversión base, lote existente/nuevo, suma y payload F4.')

  // 2. Salida F4: solo lotes existentes, presentación y validación contra el saldo del lote.
  await preparar({ permisos: ['registrar_salida'] })
  dialog = await abrir('Salida')
  await change(campo('producto_id'), '1')
  assert.equal(boton('Añadir lote nuevo', false), null, 'La salida no ofrece lotes nuevos.')
  assert.equal(campo('lote_1_lote_id').options.length, 3, 'Solo se listan lote vacío + existentes.')
  await change(campo('lote_1_lote_id'), '201')
  await change(campo('lote_1_cantidad'), '21')
  await change(campo('motivo'), 'Retiro F4')
  await submit()
  assert.match(dialog.textContent, /La cantidad supera el saldo del lote/)
  assert.equal(posts().length, 0)
  await change(campo('modo_cantidad'), 'p:9')
  await change(campo('cantidad'), '0.5')
  await change(campo('lote_1_cantidad'), '6.000')
  await submit()
  assert.equal(posts().length, 1)
  const salida = posts()[0].body
  assert.equal(salida.producto_id, 1)
  assert.equal(salida.tipo, 'salida')
  assert.equal(salida.cantidad, '0.500')
  assert.equal(salida.presentacion_id, 9)
  assert.equal(salida.factor_esperado, '12.000000')
  assert.equal(salida.unidad_operacion, undefined)
  assert.equal(salida.configuracion_version_esperada, 1)
  assert.equal(salida.version_esperada, 5)
  assert.deepEqual(salida.lotes, [{ lote_id: 201, cantidad: '6.000' }])
  assert.match(salida.clave_operacion, UUID)
  assert.equal(dialogo(), null)
  console.log('OK F9 salida: solo lotes existentes, saldo por lote y presentación convertida.')

  // 3. Salida por unidad de operación compatible (g sobre kg).
  await preparar({ permisos: ['registrar_salida'] })
  dialog = await abrir('Salida')
  await change(campo('producto_id'), '2')
  assert.ok([...campo('modo_cantidad').options].some((option) => option.value === 'u:g'))
  await change(campo('modo_cantidad'), 'u:g')
  await change(campo('cantidad'), '500')
  await change(campo('lote_1_lote_id'), '301')
  await change(campo('lote_1_cantidad'), '0.5')
  await change(campo('motivo'), 'Retiro en gramos')
  await submit()
  assert.equal(posts().length, 1)
  const salidaUnidad = posts()[0].body
  assert.equal(salidaUnidad.cantidad, '500.000')
  assert.equal(salidaUnidad.unidad_operacion, 'g')
  assert.equal(salidaUnidad.presentacion_id, undefined)
  assert.equal(salidaUnidad.factor_esperado, undefined)
  assert.equal(salidaUnidad.unidad_esperada, 'kg')
  assert.equal(salidaUnidad.version_esperada, 3)
  assert.deepEqual(salidaUnidad.lotes, [{ lote_id: 301, cantidad: '0.500' }])
  console.log('OK F9 salida por unidad: g convertido a kg base y lotes en base.')

  // 4. Ajuste F4: objetivo total, lote modificado y lote nuevo; los no mencionados conservan saldo.
  await preparar({ permisos: ['ajustar_inventario'] })
  dialog = await abrir('Ajustar')
  assert.equal(titulo(dialog), 'Ajustar inventario')
  await change(campo('producto_id'), '1')
  assert.match(dialog.textContent, /Saldo actual: 100\.000 unidad\. Versión: 5\./)
  assert.equal(campo('lote_1_stock_objetivo').value, '20.000')
  assert.equal(campo('lote_2_stock_objetivo').value, '80.000')
  await change(campo('stock_objetivo'), '100')
  await change(campo('lote_1_stock_objetivo'), '10.000')
  await change(campo('lote_2_stock_objetivo'), '90.000')
  await change(campo('motivo'), 'Traslado no permitido')
  await submit()
  assert.match(dialog.textContent, /El objetivo debe cambiar el saldo/)
  assert.equal(posts('/ajustes/').length, 0)
  await change(campo('stock_objetivo'), '98')
  await change(campo('lote_1_stock_objetivo'), '19.000')
  await change(campo('lote_2_stock_objetivo'), '80.000')
  await submit()
  assert.match(dialog.textContent, /La suma de los objetivos por lote \(99\.000\) debe coincidir con el objetivo total \(98\.000\)/)
  await click(boton('Añadir lote nuevo'))
  await change(campo('lote_3_codigo'), 'F-04')
  await change(campo('lote_3_fecha_vencimiento'), '2030-01-01')
  await change(campo('lote_3_stock_objetivo'), '2.000')
  await change(campo('lote_1_stock_objetivo'), '16.000')
  await submit(true)
  assert.equal(posts('/ajustes/').length, 1, 'El bloqueo síncrono evita el doble envío.')
  const ajuste = posts('/ajustes/')[0].body
  assert.deepEqual(ajuste, {
    producto_id: 1,
    stock_objetivo: '98.000',
    version_esperada: 5,
    configuracion_version_esperada: 1,
    unidad_esperada: 'unidad',
    motivo: 'Traslado no permitido',
    lotes: [
      { lote_id: 201, stock_objetivo: '16.000' },
      { codigo: 'F-04', fecha_vencimiento: '2030-01-01', stock_objetivo: '2.000' },
    ],
    clave_operacion: ajuste.clave_operacion,
  })
  assert.match(ajuste.clave_operacion, UUID)
  assert.equal(dialogo(), null)
  assert.match(document.body.textContent, /Ajuste registrado correctamente/)
  console.log('OK F9 ajuste: objetivos por lote, lote nuevo, suma y omisión de lotes no modificados.')

  // 5. Conflicto F4 de ajuste: conserva datos, exige recarga, renueva configuración/versión y clave.
  await preparar({ permisos: ['ajustar_inventario'] })
  dialog = await abrir('Ajustar')
  await change(campo('producto_id'), '1')
  await change(campo('stock_objetivo'), '98')
  await change(campo('lote_1_stock_objetivo'), '18.000')
  await change(campo('motivo'), 'Conteo F4')
  const claveAjuste = (() => {
    f4.conflictoAjuste = { 'lotes.0.stock_objetivo': ['El lote cambió.'] }
    return null
  })()
  assert.equal(claveAjuste, null)
  await submit()
  assert.match(dialog.textContent, /La operación o el saldo cambió/)
  assert.match(dialog.textContent, /Actualiza el saldo/)
  assert.match(dialog.textContent, /El lote cambió/)
  assert.equal(campo('lote_1_stock_objetivo').getAttribute('aria-invalid'), 'true')
  assert.equal(boton('Reintentar', false), null, 'Un conflicto no ofrece reenvío ciego.')
  assert.ok(boton('Actualizar saldo'))
  assert.equal(posts('/ajustes/').length, 1)
  const primeraClave = posts('/ajustes/')[0].body.clave_operacion
  const ajustesConfigAntes = peticiones.filter((item) => item.path === '/negocios/1/configuracion/productos/').length
  f4.config.version = 2
  f4.existencias[1].version = 6
  f4.existencias[1].cantidad = '101.000'
  f4.existencias[1].vendible = '101.000'
  f4.lotes[1][1].cantidad = '81.000'
  f4.lotes[1][1].vendible = '81.000'
  await click(boton('Actualizar saldo'))
  assert.ok(peticiones.filter((item) => item.path === '/negocios/1/configuracion/productos/').length > ajustesConfigAntes,
    'Actualizar saldo recarga la configuración esperada.')
  assert.match(dialog.textContent, /Saldo actual: 101\.000 unidad\. Versión: 6\./)
  assert.equal(campo('lote_1_stock_objetivo').value, '18.000', 'El objetivo escrito se conserva al recargar.')
  assert.equal(campo('lote_2_stock_objetivo').value, '81.000', 'El lote sin editar conserva el saldo actualizado.')
  assert.equal(campo('stock_objetivo').value, '98')
  assert.equal(campo('motivo').value, 'Conteo F4')
  await submit()
  assert.equal(posts('/ajustes/').length, 1, 'El objetivo total se debe conciliar antes de otro envío.')
  assert.match(dialog.textContent, /La suma de los objetivos por lote \(99\.000\)/)
  await change(campo('stock_objetivo'), '99')
  await submit()
  assert.equal(posts('/ajustes/').length, 2)
  const reintentoAjuste = posts('/ajustes/')[1].body
  assert.notEqual(reintentoAjuste.clave_operacion, primeraClave, 'La nueva operación usa otra clave.')
  assert.equal(reintentoAjuste.version_esperada, 6)
  assert.equal(reintentoAjuste.configuracion_version_esperada, 2)
  assert.deepEqual(reintentoAjuste.lotes, [{ lote_id: 201, stock_objetivo: '18.000' }])
  assert.equal(dialogo(), null)
  console.log('OK F9 conflicto de ajuste: datos conservados, recarga de saldo/configuración y nueva clave.')

  // 6. Conflicto F4 de movimiento: sin reintento ciego, recarga F4 y clave nueva.
  await preparar({ permisos: ['registrar_entrada'] })
  dialog = await abrir('Entrada')
  await change(campo('producto_id'), '1')
  await change(campo('cantidad'), '1')
  await change(campo('lote_1_lote_id'), '201')
  await change(campo('lote_1_cantidad'), '1.000')
  await change(campo('motivo'), 'Recepción con conflicto')
  f4.conflictoMovimiento = { 'lotes.0.cantidad': ['La cantidad del lote cambió.'] }
  await submit()
  assert.match(dialog.textContent, /La operación o el saldo cambió/)
  assert.match(dialog.textContent, /La cantidad del lote cambió/)
  assert.equal(campo('lote_1_cantidad').getAttribute('aria-invalid'), 'true')
  assert.equal(campo('cantidad').value, '1')
  assert.equal(campo('lote_1_cantidad').value, '1.000')
  assert.equal(boton('Reintentar', false), null, 'Un conflicto no ofrece reenvío ciego.')
  assert.ok(boton('Actualizar datos'))
  assert.equal(posts().length, 1)
  const claveMovimiento = posts()[0].body.clave_operacion
  f4.config.version = 2
  f4.existencias[1].version = 6
  f4.existencias[1].cantidad = '101.000'
  f4.lotes[1][0].cantidad = '21.000'
  await click(boton('Actualizar datos'))
  assert.match(dialog.textContent, /Saldo actual: 101\.000 unidad\. Versión: 6\./)
  assert.equal(campo('cantidad').value, '1')
  assert.equal(campo('lote_1_lote_id').value, '201')
  assert.equal(campo('lote_1_cantidad').value, '1.000')
  await submit()
  assert.equal(posts().length, 2)
  const reintentoEntrada = posts()[1].body
  assert.notEqual(reintentoEntrada.clave_operacion, claveMovimiento)
  assert.equal(reintentoEntrada.configuracion_version_esperada, 2)
  assert.equal(reintentoEntrada.version_esperada, 6)
  assert.deepEqual(reintentoEntrada.lotes, [{ lote_id: 201, cantidad: '1.000' }])
  assert.equal(dialogo(), null)
  console.log('OK F9 conflicto de movimiento: datos conservados, recarga F4 y nueva clave.')

  const sinLotes = crearEstadoF4()
  sinLotes.productos[1].control_lotes = false
  sinLotes.productos[1].control_vencimiento = false
  sinLotes.lotes[1] = []
  await preparar({ permisos: ['registrar_entrada'], estado: sinLotes })
  dialog = await abrir('Entrada')
  await change(campo('producto_id'), '1')
  await change(campo('modo_cantidad'), 'p:9')
  await change(campo('cantidad'), '2')
  await change(campo('motivo'), 'Recepción en cajas')
  f4.conflictoMovimiento = { presentacion_id: ['La presentación cambió.'] }
  await submit()
  assert.equal(posts()[0].body.presentacion_id, 9)
  f4.presentaciones[1][0].activo = false
  await click(boton('Actualizar datos'))
  assert.equal(campo('modo_cantidad').value, '')
  assert.equal(campo('cantidad').value, '2')
  await submit()
  assert.equal(posts().length, 1, 'Dos cajas no se reinterpretan como dos unidades.')
  assert.match(dialog.textContent, /La presentación o unidad ya no está disponible/)
  await change(campo('modo_cantidad'), 'base')
  await submit()
  assert.equal(posts()[1].body.cantidad, '2.000')
  assert.equal(posts()[1].body.presentacion_id, undefined)
  console.log('OK F9 presentación desactivada: conserva los datos y requiere elegir explícitamente la unidad.')

  await render(null)
} finally {
  await act(async () => root.unmount())
  await server.close()
  if (originalTransportRequest) mock.mockTransport.request = originalTransportRequest
  dom.window.close()
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else delete globalThis[name]
  }
  delete globalThis.IS_REACT_ACT_ENVIRONMENT
}
