import assert from 'node:assert/strict'
import React, { act } from 'react'
import { JSDOM } from 'jsdom'
import { createServer } from './helpers/vite.mjs'

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost:5173/negocio/nueva-venta' })
const originals = new Map()
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'HTMLTextAreaElement',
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
async function click(element) { assert.ok(element, 'Falta el elemento a pulsar'); await act(async () => element.click()); await flush() }
async function escribir(element, value) {
  assert.ok(element)
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(element, value)
    element.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await flush()
}
function boton(etiqueta, exigir = true) {
  const encontrado = [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === etiqueta)
  if (exigir) assert.ok(encontrado, 'No existe el botón ' + etiqueta)
  return encontrado ?? null
}

const SEC = 'section[aria-label="Confirmación de venta"]'
const RES = 'section[aria-label="Resultado de la venta"]'
const texto = (selector) => document.querySelector(selector)?.textContent ?? ''

let ctl = null
let mock
let transporte
let original
let respaldo

try {
  const load = (path) => server.ssrLoadModule('/src/' + path)
  mock = await load('mocks/services/transport.ts')
  const auth = await load('features/auth/api.ts')
  const { ApiException } = await load('api/errors.ts')
  const ventasApi = await load('features/ventas/api.ts')
  const movApi = await load('features/movimientos/api.ts')
  const { subtotalVenta, totalVenta } = await load('lib/decimales.ts')
  const { crearSessionStore } = await load('app/providers/sessionStore.ts')
  const { SessionContext } = await load('app/providers/SessionContext.ts')
  const { ToastContext } = await load('components/feedback/ToastContext.ts')
  const { VentaDraftProvider, useVentaDraft } = await load('features/ventas/draft/index.ts')
  const { ConfirmarVenta } = await load('features/ventas/components/nueva/ConfirmarVenta.tsx')

  // Espía del transporte: cuenta los POST de venta y simula fallos.
  // modo: normal | red-antes | csrf | perdida (se confirma pero la respuesta se pierde) | lento
  transporte = mock.mockTransport
  original = transporte.request.bind(transporte)
  const espia = { posts: [], modo: 'normal' }
  respaldo = transporte.request
  transporte.request = async (options) => {
    const esVenta = options.method === 'POST' && /\/negocios\/\d+\/ventas\/$/.test(options.path)
    if (!esVenta) return original(options)
    espia.posts.push(structuredClone(options.body))
    if (espia.modo === 'red-antes') throw new ApiException('network_error', 'No se pudo conectar.', {}, 0)
    if (espia.modo === 'csrf') throw new ApiException('csrf_failed', 'CSRF.', {}, 403)
    if (espia.modo === 'error-linea') throw new ApiException('validation_error', 'Revisa las líneas.', {
      'detalles.0.cantidad': ['Cantidad rechazada por el servidor.'],
    }, 400)
    if (espia.modo === 'lento') await pause(80)
    const respuesta = await original(options)
    if (espia.modo === 'perdida') throw new ApiException('network_error', 'No se pudo conectar.', {}, 0)
    return respuesta
  }

  async function preparar({ otroNegocio = null } = {}) {
    mock.reiniciarMocks()
    mock.configurarMocks({ latencia: 0 })
    espia.posts.length = 0
    espia.modo = 'normal'
    await auth.iniciarSesion({ username: 'admin_tienda', password: 'Demo-12345!' })
    await movApi.registrarMovimiento(1, { producto_id: 2, tipo: 'entrada', cantidad: '5.000', motivo: 'Stock de prueba', clave_operacion: crypto.randomUUID() })
    const base = await auth.obtenerSesion()
    const session = { ...base, negocios: base.negocios.map((item) => ({ ...item })) }
    if (otroNegocio !== null && !session.negocios.some((item) => item.id === otroNegocio)) {
      session.negocios.push({ id: otroNegocio, nombre: 'Negocio adicional', rol_id: 2, permisos: ['registrar_venta'] })
    }
    session.negocios = session.negocios.map((item) => item.id === 1 ? { ...item, permisos: ['registrar_venta'] } : item)
    const store = crearSessionStore({
      obtenerSesion: async () => session,
      iniciarSesion: async () => session,
      cerrarSesion: async () => {},
    })
    await store.restaurar()
    if (store.getSnapshot().negocioId !== 1) store.cambiarNegocio(1)
    ctl = null
    function Arnes() {
      const v = useVentaDraft()
      ctl = v
      return h(ConfirmarVenta, {
        draft: v.draft, busy: v.busy, onCambiarObservaciones: v.cambiarObservaciones,
        onIniciarEnvio: v.iniciarEnvio, onTerminarEnvio: v.terminarEnvio, onRevisarProducto: v.revisarProducto,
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
  async function productos(n, minimo = 2) {
    const { results } = await ventasApi.listarProductosVentaOpciones(1)
    const validos = results.filter((p) => Number(p.disponible) >= minimo)
    assert.ok(validos.length >= n, 'El mock necesita ' + n + ' productos con saldo suficiente.')
    return validos.slice(0, n)
  }
  const cuenta = async () => (await ventasApi.listarVentas(1)).count
  const saldo = async (id) => (await ventasApi.obtenerProductoVenta(1, id)).disponible
  const restado = (antes, despues) => (Number(antes) - Number(despues)).toFixed(3)
  const confirmar = async () => { await click(boton('Confirmar venta')); await flush(20, 4) }
  const reintentar = async () => { await click(boton('Reintentar envío')); await flush(20, 4) }

  // 1. Éxito multilínea con payload exacto y respuesta canónica.
  await preparar()
  const [p1, p2] = await productos(2)
  await agregar(p1, '1')
  await agregar(p2, '2')
  await escribir(document.querySelector(SEC + ' textarea'), 'Venta de prueba')
  assert.equal(ctl.draft.observaciones, 'Venta de prueba')
  const antes1 = [await cuenta(), await saldo(p1.id), await saldo(p2.id)]
  const esperado = totalVenta([subtotalVenta('1.000', p1.precio_venta, p1.unidad), subtotalVenta('2.000', p2.precio_venta, p2.unidad)])
  await confirmar()
  assert.equal(espia.posts.length, 1, 'Un solo POST.')
  const { clave_operacion, ...cuerpo } = espia.posts[0]
  assert.ok(clave_operacion)
  assert.deepEqual(cuerpo, {
    observaciones: 'Venta de prueba',
    detalles: [
      { producto_id: p1.id, cantidad: '1.000', precio_unitario_esperado: p1.precio_venta },
      { producto_id: p2.id, cantidad: '2.000', precio_unitario_esperado: p2.precio_venta },
    ],
  })
  const creada = (await ventasApi.listarVentas(1)).results[0]
  assert.ok(document.querySelector(RES), 'Se muestra el resultado.')
  assert.ok(texto(RES).includes('Venta confirmada'))
  const datoResultado = (campo) => [...document.querySelectorAll(RES + ' dt')].find((dt) => dt.textContent === campo)?.nextElementSibling?.textContent
  assert.equal(datoResultado('ID de venta'), '#' + creada.id)
  assert.equal(datoResultado('Estado'), 'confirmada')
  assert.equal(datoResultado('Total'), '$' + esperado)
  assert.equal(creada.total, esperado)
  assert.equal(ctl.draft.lineas.length, 0, 'El carrito se limpia al éxito.')
  assert.equal(await cuenta(), antes1[0] + 1)
  assert.equal(restado(antes1[1], await saldo(p1.id)), '1.000')
  assert.equal(restado(antes1[2], await saldo(p2.id)), '2.000')
  await click(boton('Nueva venta'))
  assert.equal(document.querySelector(RES), null)
  assert.ok(boton('Confirmar venta'))
  console.log('OK F6 éxito multilínea: payload exacto, ID/estado/total de Django, saldos descontados y carrito limpio una vez.')

  // 2. Stock insuficiente: error en la fila, carrito conservado, sin cambios.
  await preparar()
  const [q1] = await productos(1)
  await agregar(q1, '99999999')
  const antes2 = [await cuenta(), await saldo(q1.id)]
  await confirmar()
  assert.ok(texto(SEC).includes(q1.nombre + ': Saldo insuficiente.'), 'Error en su fila: ' + texto(SEC))
  assert.equal(ctl.draft.lineas.length, 1)
  assert.equal(ctl.draft.lineas[0].cantidad, '99999999.000')
  assert.equal(ctl.busy, false)
  assert.equal(document.querySelector(RES), null)
  assert.equal(await cuenta(), antes2[0])
  assert.equal(await saldo(q1.id), antes2[1])
  assert.ok(boton('Reintentar envío'))
  console.log('OK F6 stock insuficiente: error por fila, carrito conservado y sin cambios parciales.')

  // 3. Precio 409: exige revisión explícita y nueva clave.
  await preparar()
  const [r1] = await productos(1, 1)
  const viejo = r1.precio_venta === '0.50' ? '0.60' : '0.50'
  await agregar({ ...r1, precio_venta: viejo }, '1')
  const antes3 = [await cuenta(), await saldo(r1.id)]
  await confirmar()
  const clave409 = espia.posts[0].clave_operacion
  assert.ok(document.querySelector(SEC + ' [aria-label="Precio cambiado"]'), 'Se pide revisar el precio.')
  assert.equal(boton('Confirmar venta').disabled, true, 'Bloqueado hasta revisar.')
  assert.equal(await cuenta(), antes3[0])
  assert.equal(await saldo(r1.id), antes3[1])
  assert.equal(ctl.draft.lineas[0].precio_unitario_esperado, viejo, 'No se acepta el precio nuevo solo.')
  await click(boton('Revisar precios'))
  assert.ok(texto(SEC).includes('$' + viejo + ' → $' + r1.precio_venta))
  assert.equal(ctl.draft.lineas[0].precio_unitario_esperado, viejo, 'Revisar no cambia el carrito.')
  assert.equal(boton('Confirmar venta').disabled, true, 'Sigue bloqueado hasta aceptar.')
  await click(boton('Aceptar estado actual'))
  assert.equal(ctl.draft.lineas[0].precio_unitario_esperado, r1.precio_venta)
  assert.equal(boton('Confirmar venta').disabled, false)
  await confirmar()
  assert.equal(espia.posts.length, 2)
  assert.notEqual(espia.posts[1].clave_operacion, clave409, 'Tras el conflicto, clave nueva.')
  assert.ok(document.querySelector(RES))
  assert.equal(await cuenta(), antes3[0] + 1)
  console.log('OK F6 precio 409: revisión explícita, nada cambia solo, nuevo envío con clave nueva.')

  // 4. Doble envío: un solo POST.
  await preparar()
  const [d1] = await productos(1, 1)
  await agregar(d1, '1')
  const antes4 = await cuenta()
  const botonEnviar = boton('Confirmar venta')
  await act(async () => { botonEnviar.click(); botonEnviar.click() })
  await flush(20, 6)
  assert.equal(espia.posts.length, 1, 'El segundo clic no envía.')
  assert.equal(await cuenta(), antes4 + 1)
  assert.ok(document.querySelector(RES))
  console.log('OK F6 doble envío: dos clics seguidos crean una sola venta.')

  // 5. Red caída: carrito conservado y reintento con la misma clave.
  await preparar()
  const [e1] = await productos(1, 1)
  await agregar(e1, '1')
  const antes5 = await cuenta()
  espia.modo = 'red-antes'
  await confirmar()
  assert.match(texto(SEC), /No se pudo conectar/)
  assert.equal(ctl.draft.lineas.length, 1)
  assert.equal(await cuenta(), antes5)
  espia.modo = 'normal'
  await reintentar()
  assert.equal(espia.posts.length, 2)
  assert.equal(espia.posts[1].clave_operacion, espia.posts[0].clave_operacion, 'Misma clave en el reintento.')
  assert.deepEqual(espia.posts[1].detalles, espia.posts[0].detalles)
  assert.equal(await cuenta(), antes5 + 1)
  console.log('OK F6 red: error conserva el carrito y el reintento reutiliza clave y payload.')

  // 6. CSRF: mismo tratamiento, reintento manual.
  await preparar()
  const [f1] = await productos(1, 1)
  await agregar(f1, '1')
  espia.modo = 'csrf'
  await confirmar()
  assert.match(texto(SEC), /Se renov/)
  assert.equal(ctl.draft.lineas.length, 1)
  espia.modo = 'normal'
  await reintentar()
  assert.equal(espia.posts[1].clave_operacion, espia.posts[0].clave_operacion)
  assert.ok(document.querySelector(RES))
  console.log('OK F6 CSRF: error visible, carrito intacto y reintento manual con la misma clave.')

  // 7. Pérdida de respuesta: la venta sí se confirmó; el reintento no duplica.
  await preparar()
  const [g1] = await productos(1, 1)
  await agregar(g1, '1')
  const antes7 = [await cuenta(), await saldo(g1.id)]
  espia.modo = 'perdida'
  await confirmar()
  assert.equal(document.querySelector(RES), null, 'Sin respuesta no se afirma el éxito.')
  assert.equal(ctl.draft.lineas.length, 1)
  assert.equal(await cuenta(), antes7[0] + 1, 'El servidor sí la confirmó.')
  espia.modo = 'normal'
  await reintentar()
  assert.equal(espia.posts[1].clave_operacion, espia.posts[0].clave_operacion)
  assert.equal(await cuenta(), antes7[0] + 1, 'El reintento no duplica la venta.')
  assert.equal(restado(antes7[1], await saldo(g1.id)), '1.000', 'El stock se descuenta una sola vez.')
  assert.ok(document.querySelector(RES))
  assert.equal(ctl.draft.lineas.length, 0)
  console.log('OK F6 pérdida de respuesta: el reintento devuelve la misma venta sin duplicar ni descontar dos veces.')

  // 8. Cambiar la entrada genera clave nueva.
  await preparar()
  const [h1] = await productos(1, 2)
  await agregar(h1, '1')
  espia.modo = 'red-antes'
  await confirmar()
  const claveUno = espia.posts[0].clave_operacion
  await act(async () => ctl.cambiarCantidad(h1.id, '2')); await flush()
  espia.modo = 'normal'
  await reintentar()
  assert.notEqual(espia.posts[1].clave_operacion, claveUno, 'Cambiar la cantidad genera clave nueva.')
  assert.equal(espia.posts[1].detalles[0].cantidad, '2.000')
  console.log('OK F6 clave nueva: cambiar el contenido cambia la clave.')

  // 9. Retorno de una venta ya anulada: se muestra anulada, sin afirmar confirmación.
  await preparar()
  const [i1] = await productos(1, 1)
  await agregar(i1, '1')
  espia.modo = 'perdida'
  await confirmar()
  const venta = (await ventasApi.listarVentas(1)).results[0]
  await ventasApi.anularVenta(1, venta.id, { clave_operacion: crypto.randomUUID(), motivo: 'Prueba de anulación' })
  espia.modo = 'normal'
  await reintentar()
  assert.ok(texto(RES).includes('Venta ya anulada'))
  assert.ok(texto(RES).includes('Estadoanulada'))
  assert.ok(!texto(RES).includes('Venta confirmada'), 'No afirma una nueva confirmación.')
  assert.equal(ctl.draft.lineas.length, 0)
  console.log('OK F6 venta anulada: se muestra anulada sin afirmar una confirmación nueva.')

  // El reintento conserva el cuerpo original aunque cambie el orden visible.
  await preparar()
  const [ordenA, ordenB] = await productos(2)
  await agregar(ordenA, '1'); await agregar(ordenB, '1')
  espia.modo = 'error-linea'
  await confirmar()
  await act(async () => ctl.quitar(ordenA.id))
  await agregar(ordenA, '1')
  assert.deepEqual(ctl.draft.lineas.map((l) => l.producto.id), [ordenB.id, ordenA.id])
  await reintentar()
  assert.deepEqual(espia.posts[1], espia.posts[0], 'El cuerpo congelado se conserva exactamente.')
  assert.ok(texto('[aria-label="Errores por producto"]').includes(ordenA.nombre + ': Cantidad rechazada'))
  assert.ok(!texto('[aria-label="Errores por producto"]').includes(ordenB.nombre + ': Cantidad rechazada'))
  console.log('OK revisión: errores de reintento asociados al cuerpo enviado, aunque el carrito esté reordenado.')

  // Retirar el producto cuyo precio cambió permite confirmar el resto revisado.
  await preparar()
  const [retirado, conservado] = await productos(2)
  const precioAnterior = retirado.precio_venta === '0.50' ? '0.60' : '0.50'
  await agregar({ ...retirado, precio_venta: precioAnterior }, '1')
  await agregar(conservado, '1')
  await confirmar(); await click(boton('Revisar precios'))
  assert.ok(boton('Aceptar estado actual'))
  await act(async () => ctl.quitar(retirado.id)); await flush()
  assert.equal(boton('Aceptar estado actual', false), null)
  assert.equal(boton('Confirmar venta').disabled, false)
  await confirmar()
  assert.ok(document.querySelector(RES))
  assert.deepEqual(espia.posts.at(-1).detalles.map((l) => l.producto_id), [conservado.id])
  console.log('OK revisión: quitar una línea en conflicto no bloquea la confirmación de las restantes.')

  // 10. Cambio rápido de negocio durante el envío.
  const store = await preparar({ otroNegocio: 2 })
  const [j1] = await productos(1, 1)
  await agregar(j1, '1')
  espia.modo = 'lento'
  await act(async () => boton('Confirmar venta').click())
  await act(async () => store.cambiarNegocio(2))
  await flush(30, 8)
  assert.equal(espia.posts.length, 1)
  assert.equal(document.querySelector(RES), null, 'La respuesta tardía se descarta.')
  assert.equal(ctl.draft.lineas.length, 0, 'El contexto anterior no reaparece.')
  assert.equal(ctl.busy, false)
  assert.equal(document.querySelector('[aria-label="Número de productos"]')?.textContent, '0')
  console.log('OK F6 contexto: cambiar de negocio descarta la respuesta tardía y no deja carrito ni resultado.')
} finally {
  if (transporte && respaldo) transporte.request = respaldo
  await act(async () => root.unmount())
  await server.close()
  dom.window.close()
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else delete globalThis[name]
  }
  delete globalThis.IS_REACT_ACT_ENVIRONMENT
}
