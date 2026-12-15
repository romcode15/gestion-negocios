// #134: pantalla de configuración, navegación y consumidores. Pruebas DOM con
// un transporte doble exclusivo de tests; la evidencia HTTP real está en
// verificar-configuracion-http.mjs (verificar_postgres.py --integracion-frontend).
import assert from 'node:assert/strict'
import React, { act } from 'react'
import { JSDOM } from 'jsdom'
import { fileURLToPath } from 'node:url'
import { createHttpServer } from './helpers/vite.mjs'

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/negocio/configuracion' })
const originals = new Map()
for (const name of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'PopStateEvent', 'MutationObserver', 'getComputedStyle']) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
  Object.defineProperty(globalThis, name, { configurable: true, value: name === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : dom.window[name] })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const transporte = fileURLToPath(new URL('./doubles/transporteControlado.ts', import.meta.url))
const server = await createHttpServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', plugins: [{
  name: 'transporte-controlado', enforce: 'pre',
  resolveId(source, importer) { if (source === './http' && importer?.replaceAll('\\', '/').endsWith('/src/api/client.ts')) return transporte },
}] })
const { createRoot } = await import('react-dom/client')
const root = createRoot(document.getElementById('root'))
const h = React.createElement
const q = (s) => document.querySelector(s)
const texto = () => document.getElementById('root').textContent
async function esperar(check, mensaje = 'condición') { const end = Date.now() + 4000; while (!check()) { assert.ok(Date.now() < end, mensaje + '\n' + texto()); await act(async () => { await new Promise((r) => setTimeout(r, 5)) }) } }
async function marcar(name) { const el = q(`[name="${name}"]`); assert.ok(el, name); await act(async () => el.click()) }
async function escribir(name, value) {
  const el = q(`[name="${name}"]`); assert.ok(el, name)
  await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })) })
}
async function enviar(veces = 1) { await act(async () => { for (let i = 0; i < veces; i++) q('form[aria-label="Configuración de productos"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }) }
async function boton(nombre) { const b = [...document.querySelectorAll('button')].find((n) => n.textContent.trim() === nombre); assert.ok(b, nombre); await act(async () => b.click()) }

const UNIDADES = [['unidad', 'Unidad', 'conteo', '1.000000'], ['kg', 'Kilogramo', 'masa', '1.000000'], ['g', 'Gramo', 'masa', '0.001000'], ['litro', 'Litro', 'volumen', '1.000000'], ['ml', 'Mililitro', 'volumen', '0.001000'], ['m', 'Metro', 'longitud', '1.000000'], ['cm', 'Centímetro', 'longitud', '0.010000'], ['mm', 'Milímetro', 'longitud', '0.001000'], ['m2', 'Metro cuadrado', 'superficie', '1.000000'], ['m3', 'Metro cúbico', 'volumen', '1000.000000']]
  .map(([codigo, nombre, dimension, factor_referencia]) => ({ codigo, nombre, dimension, factor_referencia }))
const CAPS = ['marcas', 'fabricantes', 'atributos', 'presentaciones', 'codigos_barras', 'imagenes', 'documentos', 'lotes', 'vencimientos']
const configuracion = (negocio_id, version, extra = {}) => ({ negocio_id, version, unidades_habilitadas: ['unidad', 'kg', 'litro'], ...Object.fromEntries(CAPS.map((c) => [c, false])), dias_alerta_vencimiento: 30, unidades_disponibles: UNIDADES, ...extra })

try {
  const load = (p) => server.ssrLoadModule(p.startsWith('/') ? p : '/src/' + p)
  const T = await load('/tests/doubles/transporteControlado.ts')
  const cap = await load('features/configuracion/capacidades.ts')
  const { crearSessionStore } = await load('app/providers/sessionStore.ts')
  const { SessionContext } = await load('app/providers/SessionContext.ts')
  const { ConfiguracionPage } = await load('features/configuracion/pages/index.tsx')
  const { useConfiguracionProductos } = await load('features/configuracion/useConfiguracionProductos.ts')
  const { modules } = await load('app/routes/modules.ts')
  const { puedeAcceder } = await load('app/routes/access.ts')
  const { ApiException } = await load('api/errors.ts')

  // --- Reglas puras: PATCH mínimo, dependencias y lectura operativa ---
  const base = configuracion(1, 4)
  const borrador = cap.crearBorrador(base)
  assert.deepEqual(cap.construirCambios(base, borrador), { version_esperada: 4 })
  assert.deepEqual(cap.construirCambios(base, { ...borrador, unidades_habilitadas: ['litro', 'kg', 'unidad'] }), { version_esperada: 4 }, 'el orden no es un cambio')
  assert.deepEqual(cap.construirCambios(base, { ...borrador, lotes: true, unidades_habilitadas: ['g', 'unidad', 'kg', 'litro'] }),
    { version_esperada: 4, unidades_habilitadas: ['unidad', 'kg', 'g', 'litro'], lotes: true })
  assert.deepEqual(cap.validarBorrador({ ...borrador, vencimientos: true }), { vencimientos: ['Para controlar vencimientos habilita también lotes.'] })
  assert.deepEqual(Object.keys(cap.validarBorrador({ ...borrador, unidades_habilitadas: [], dias_alerta_vencimiento: '366' })), ['unidades_habilitadas', 'dias_alerta_vencimiento'])
  for (const malo of ['', '-1', '1.5', '1e2', ' 3 0']) assert.ok(cap.validarBorrador({ ...borrador, dias_alerta_vencimiento: malo }).dias_alerta_vencimiento, malo)
  assert.equal(cap.puedeLeerConfiguracion(['registrar_venta']), true)
  assert.equal(cap.puedeLeerConfiguracion(['listar_roles', 'asignar_rol']), false)
  const entrada = modules.find((m) => m.id === 'configuracion')
  const sesionCon = (permisos) => ({ permisos_globales: [], negocios: [{ id: 1, permisos }] })
  assert.equal(puedeAcceder(entrada, sesionCon(['consultar_configuracion_productos']), 1), true)
  assert.equal(puedeAcceder(entrada, sesionCon(['editar_configuracion_productos']), 1), true)
  assert.equal(puedeAcceder(entrada, sesionCon(['registrar_venta', 'listar_roles']), 1), false, 'la navegación no se abre con permisos solo operativos')
  console.log('OK #134 reglas: PATCH solo con cambios, vencimientos→lotes, días 0..365, lectura operativa y navegación por permiso.')

  // --- Pantalla: tres negocios con permisos distintos en la misma cuenta ---
  const admin = ['consultar_configuracion_productos', 'editar_configuracion_productos', 'consultar_existencias', 'listar_categorias', 'listar_productos']
  const sesion = { usuario: { id: 7, username: 'fixture', is_active: true }, permisos_globales: [], negocios: [
    { id: 1, nombre: 'Negocio A', rol_id: 1, permisos: admin },
    { id: 2, nombre: 'Negocio B', rol_id: 2, permisos: ['consultar_configuracion_productos'] },
    { id: 3, nombre: 'Negocio C', rol_id: 3, permisos: ['registrar_venta'] },
  ] }
  const store = crearSessionStore({ obtenerSesion: async () => sesion, iniciarSesion: async () => sesion, cerrarSesion: async () => {} })
  await store.restaurar()
  const servidor = new Map([[1, configuracion(1, 0)], [2, configuracion(2, 5, { marcas: true, unidades_habilitadas: ['unidad', 'm', 'cm'] })], [3, configuracion(3, 2, { presentaciones: true })]])
  let patch = null, retenido = null
  T.responderCon(async ({ method, path, body }) => {
    const id = Number(path.split('/')[2])
    if (method === 'GET') {
      if (retenido?.id === id) return new Promise((resolve) => { retenido.liberar = () => resolve(servidor.get(id)) })
      return servidor.get(id)
    }
    return patch(id, body)
  })
  // Consumidor independiente (p. ej. formulario de producto) montado a la vez.
  const vistas = []
  function Consumidor() {
    const { data } = useConfiguracionProductos()
    vistas.push(data && data.negocio_id + ':' + data.version)
    return h('output', { id: 'consumidor' }, data ? `${data.negocio_id}:${data.version}:${data.lotes}` : 'sin datos')
  }
  function App() {
    const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
    return h(SessionContext.Provider, { value: { ...state, store } }, h('div', { key: state.revision }, h(ConfiguracionPage), h(Consumidor)))
  }
  await act(async () => root.render(h(App)))
  await esperar(() => q('[data-campo="version"]')?.textContent === '0', 'carga inicial')
  assert.match(texto(), /Ninguna: el formulario de producto usa solo los campos básicos/)
  assert.equal(q('[name="capacidad-lotes"]').checked, false)
  assert.doesNotMatch(texto(), /farmacia|ferreter|tienda/i, 'sin perfiles por tipo de negocio')
  assert.equal(q('button[type="submit"]').disabled, true, 'sin cambios no se guarda')

  // Dependencia local: vencimientos sin lotes no llega al servidor y conserva la selección.
  const antes = T.solicitudes.length
  await marcar('capacidad-vencimientos'); await marcar('unidad-g'); await escribir('dias_alerta_vencimiento', '15')
  assert.match(texto(), /Habilita también Lotes para poder guardar/)
  await enviar()
  assert.equal(T.solicitudes.length, antes)
  assert.match(q('#capacidad-vencimientos-errores').textContent, /habilita también lotes/)
  assert.equal(document.activeElement.name, 'capacidad-vencimientos')
  assert.equal(q('[name="capacidad-vencimientos"]').checked, true); assert.equal(q('[name="unidad-g"]').checked, true); assert.equal(q('[name="dias_alerta_vencimiento"]').value, '15')

  // Guardado: un solo PATCH mínimo pese al doble envío; consumidores actualizados sin otra lectura.
  await marcar('capacidad-lotes')
  assert.match(texto(), /transición auditada/); assert.match(texto(), /Guarda primero la configuración/)
  let liberarPatch
  patch = (id, body) => new Promise((resolve) => { liberarPatch = () => { servidor.set(id, { ...servidor.get(id), ...body, version: servidor.get(id).version + 1, unidades_habilitadas: body.unidades_habilitadas }); delete servidor.get(id).version_esperada; resolve(servidor.get(id)) } })
  const gets = () => T.solicitudes.filter((r) => r.method === 'GET').length
  const getsAntes = gets()
  await enviar(2)
  const patches = T.solicitudes.filter((r) => r.method === 'PATCH')
  assert.equal(patches.length, 1)
  assert.deepEqual(patches[0].body, { version_esperada: 0, unidades_habilitadas: ['unidad', 'kg', 'g', 'litro'], lotes: true, vencimientos: true, dias_alerta_vencimiento: 15 })
  assert.equal(q('button[type="submit"]').getAttribute('aria-busy'), 'true')
  await act(async () => liberarPatch())
  await esperar(() => q('[data-campo="version"]')?.textContent === '1', 'versión guardada')
  assert.match(texto(), /Configuración guardada. Versión 1/)
  assert.match(q('[data-campo="capacidades"]').textContent, /Lotes, Vencimientos/)
  assert.match(q('[data-campo="dias"]').textContent, /15 días/)
  assert.equal(q('#consumidor').textContent, '1:1:true')
  assert.equal(gets(), getsAntes, 'la respuesta confirmada se publica sin recargar')
  assert.ok([...document.querySelectorAll('a')].some((a) => a.textContent === 'Ir a Existencias' && a.getAttribute('href') === '/negocio/existencias'))
  assert.equal([...document.querySelectorAll('a')].some((a) => /Marcas|Fabricantes/.test(a.textContent)), false, 'no enlaza módulos todavía inexistentes')
  console.log('OK #134 guardado: dependencia local sin solicitud, PATCH único y mínimo, resumen efectivo, consumidores actualizados y enlace a transición sin ejecutarla.')

  // Desactivación incompatible: el procedimiento del servidor aparece en el campo y la selección se conserva.
  const procedimiento = 'No se puede deshabilitar: 3 productos conservan control de lotes. Desactiva esos productos y crea productos básicos.'
  patch = async () => { throw new ApiException('validation_error', 'Revisa los campos.', { lotes: [procedimiento], vencimientos: ['Para controlar vencimientos habilita también lotes.'] }, 400) }
  await marcar('capacidad-vencimientos'); await marcar('capacidad-lotes'); await marcar('capacidad-marcas')
  assert.match(texto(), /el servidor rechazará el cambio/)
  await enviar()
  await esperar(() => q('#capacidad-lotes-errores'), 'error de desactivación')
  assert.match(q('#capacidad-lotes-errores').textContent, /3 productos conservan control de lotes/)
  assert.match(texto(), /tus selecciones se conservan/)
  assert.equal(q('[name="capacidad-lotes"]').checked, false); assert.equal(q('[name="capacidad-marcas"]').checked, true)
  assert.equal(q('[data-campo="version"]').textContent, '1')
  assert.equal(document.activeElement.name, 'capacidad-lotes')
  await boton('Descartar cambios')
  assert.equal(q('[name="capacidad-lotes"]').checked, true); assert.equal(q('#capacidad-lotes-errores'), null)

  // Conflicto 409: se recarga para revisar, sin reenviar; reaplicar es explícito.
  servidor.set(1, { ...servidor.get(1), version: 3, documentos: true })
  patch = async () => { throw new ApiException('conflict', 'La configuración cambió.', {}, 409) }
  await marcar('capacidad-marcas')
  await enviar()
  await esperar(() => q('[data-campo="version"]')?.textContent === '3', 'recarga tras 409')
  assert.match(texto(), /Otra persona guardó una versión más reciente/); assert.match(texto(), /Marcas: habilitar/)
  assert.equal(q('[name="capacidad-marcas"]').checked, false, 'no se sobrescribe la decisión ajena automáticamente')
  assert.equal(q('[name="capacidad-documentos"]').checked, true)
  assert.equal(T.solicitudes.filter((r) => r.method === 'PATCH').length, 3)
  await boton('Volver a aplicar mis cambios')
  assert.equal(q('[name="capacidad-marcas"]').checked, true); assert.equal(q('[name="capacidad-documentos"]').checked, true)
  patch = async (id, body) => { servidor.set(id, { ...servidor.get(id), marcas: body.marcas, version: 4 }); return servidor.get(id) }
  await enviar()
  await esperar(() => q('[data-campo="version"]')?.textContent === '4', 'guardado tras revisar')
  assert.deepEqual(T.solicitudes.at(-1).body, { version_esperada: 3, marcas: true })
  console.log('OK #134 errores: procedimiento de desactivación en su campo, entradas conservadas, 409 recarga sin sobrescribir y reaplicación explícita.')

  // Cambio rápido de negocio: respuesta tardía del anterior nunca se muestra.
  retenido = { id: 2 }
  await act(async () => store.cambiarNegocio(2))
  await esperar(() => retenido.liberar, 'lectura retenida')
  await act(async () => store.cambiarNegocio(3))
  await esperar(() => q('[data-campo="version"]')?.textContent === '2', 'negocio C')
  await act(async () => retenido.liberar())
  await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
  assert.equal(q('[data-campo="version"]').textContent, '2'); assert.doesNotMatch(q('[data-campo="capacidades"]').textContent, /Marcas/)
  assert.equal(q('#consumidor').textContent, '3:2:false')
  assert.ok(!vistas.slice(vistas.lastIndexOf('3:2')).some((v) => v?.startsWith('2:')))
  // Negocio C: solo registrar_venta. La navegación no ofrece la pantalla, pero los consumidores leen sin permiso extra.
  assert.match(texto(), /solo lectura/); assert.equal(q('button[type="submit"]'), null)
  retenido = null
  await act(async () => store.cambiarNegocio(2))
  await esperar(() => q('[data-campo="version"]')?.textContent === '5', 'negocio B')
  assert.equal(q('[name="capacidad-marcas"]').checked, true); assert.equal(q('[name="unidad-cm"]').checked, true)
  assert.equal(q('[name="capacidad-marcas"]').closest('fieldset').disabled, true)
  assert.equal(q('button[type="submit"]'), null, 'cuenta sin editar no puede guardar')

  // Guardado en vuelo + cambio de negocio: ni se aplica ni se publica en el otro negocio.
  await act(async () => store.cambiarNegocio(1))
  await esperar(() => q('[data-campo="version"]')?.textContent === '4', 'vuelta a A')
  let liberarTardio
  patch = (id) => new Promise((resolve) => { liberarTardio = () => resolve({ ...servidor.get(id), version: 99, imagenes: true }) })
  await marcar('capacidad-imagenes'); await enviar()
  await act(async () => store.cambiarNegocio(2))
  await esperar(() => q('[data-campo="version"]')?.textContent === '5', 'B tras abandonar guardado')
  await act(async () => liberarTardio())
  await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
  assert.equal(q('#consumidor').textContent, '2:5:false'); assert.doesNotMatch(texto(), /Versión 99|guardada/)
  console.log('OK #134 contexto: cambio rápido de negocio descarta lecturas/escrituras tardías, solo lectura sin editar y consumidores con permiso operativo.')
} finally {
  await act(async () => root.unmount()); await server.close(); dom.window.close()
  for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] }
  delete globalThis.IS_REACT_ACT_ENVIRONMENT
}
