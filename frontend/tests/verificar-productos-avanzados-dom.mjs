import assert from 'node:assert/strict'
import React, { act } from 'react'
import { JSDOM } from 'jsdom'
import { createServer } from './helpers/vite.mjs'

const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', { url: 'http://localhost:5173/' })
const originals = new Map()
for (const name of ['window', 'document', 'HTMLElement', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'MutationObserver', 'getComputedStyle']) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
  Object.defineProperty(globalThis, name, { configurable: true, value: name === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : dom.window[name] })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = await import('react-dom/client')
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const root = createRoot(document.getElementById('root'))
const h = React.createElement
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 40)) })
const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
const selSetter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set

async function escribir(el, valor, esSelect = false) {
  assert.ok(el, 'Falta un campo esperado.')
  await act(async () => {
    ;(esSelect ? selSetter : setter).call(el, valor)
    el.dispatchEvent(new dom.window.Event(esSelect ? 'change' : 'input', { bubbles: true }))
  })
}
async function marcar(el) {
  assert.ok(el, 'Falta una casilla esperada.')
  await act(async () => el.click())
}
const dialogo = () => document.querySelector('[role="dialog"]')
const campo = (nombre) => dialogo().querySelector(`[name="${nombre}"]`)
async function elegirCategoria(valor) {
  for (let i = 0; i < 25 && ![...campo('categoria_id').options].some((o) => o.value === valor); i++) await flush()
  await escribir(campo('categoria_id'), valor, true)
  await flush()
}
async function enviar() {
  const form = dialogo().querySelector('form')
  await act(async () => form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })))
  await flush()
}
const ultima = (mocks, metodo) => mocks.escriturasDeProductos().filter((e) => e.metodo === metodo).at(-1)

try {
  const load = (path) => server.ssrLoadModule('/src/' + path)
  const transport = await load('mocks/services/transport.ts')
  const avanzados = await load('mocks/services/productos-avanzados.ts')
  const catalogos = await load('mocks/services/catalogos.ts')
  const { SessionContext } = await load('app/providers/SessionContext.ts')
  const { crearSessionStore } = await load('app/providers/sessionStore.ts')
  const { FormularioProducto } = await load('features/productos/components/FormularioProducto.tsx')
  const { ProductoModal } = await load('features/productos/components/ProductoModal.tsx')

  transport.reiniciarMocks()
  transport.configurarMocks({ latencia: 0 })
  // Opciones de marca y fabricante disponibles en el negocio 1.
  const ctx = { autorizar() {} }
  catalogos.resolverCatalogos('POST', { nombre: 'Ferro Norte' }, '/negocios/1/marcas/', ctx)
  catalogos.resolverCatalogos('POST', { nombre: 'Lab Sur' }, '/negocios/1/fabricantes/', ctx)

  const store = crearSessionStore()
  function Proveedor({ children }) {
    const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
    return h(SessionContext.Provider, { value: { ...state, store } }, children)
  }
  await act(async () => { await store.login({ username: 'admin_tienda', password: 'Demo-12345!' }) })

  let montajes = 0
  const montar = async (inicial, onGuardado = () => {}) => {
    const key = String(++montajes)
    await act(async () => root.render(h(Proveedor, null, h(FormularioProducto, { key, inicial, onClose: () => {}, onGuardado }))))
    await flush()
  }
  const avanzadoPrueba = {
    id: 9, negocio_id: 1, categoria_id: 1, categoria_nombre: 'Alimentos', sku: 'EDIT-1', nombre: 'Editar', descripcion: '',
    unidad: 'unidad', precio_venta: '1.00', stock_minimo: '0.000', activo: true, marca_id: null, fabricante_id: null,
    codigo_barras: null, control_lotes: false, control_vencimiento: false, atributos: [{ atributo_id: 1, valor: true }], atributos_archivados: [], atributos_faltantes: [],
  }

  // --- 1. Sin capacidades: no aparece "Datos avanzados" y el envío solo lleva campos básicos ---
  avanzados.configurarCapacidadesProductos(1, {})
  await montar(null)
  await elegirCategoria('1')
  assert.doesNotMatch(dialogo().textContent, /Datos avanzados/, 'Sin capacidades no debe mostrarse la sección.')
  await escribir(campo('sku'), 'basico-1')
  await escribir(campo('nombre'), 'Sin avanzados')
  await escribir(campo('precio_venta'), '3.00')
  await enviar()
  const basico = ultima(avanzados, 'POST').body
  for (const clave of ['marca_id', 'fabricante_id', 'codigo_barras', 'control_lotes', 'control_vencimiento', 'atributos']) {
    assert.ok(!(clave in basico), `Sin capacidad no debe enviarse ${clave}.`)
  }
  console.log('OK sin capacidades: no aparece la sección y el envío solo lleva campos básicos.')

  // --- 2. Con capacidades: campos por tipo, vencimiento condicionado y payload exacto ---
  avanzados.configurarCapacidadesProductos(1, { marcas: true, fabricantes: true, codigos_barras: true, lotes: true, vencimientos: true, atributos: true })
  let guardadoConId = null
  await montar(null, (p) => { guardadoConId = p })
  await elegirCategoria('1')
  assert.match(dialogo().textContent, /Datos avanzados/)
  const marcaSelect = campo('marca_id')
  assert.ok([...marcaSelect.options].some((o) => o.textContent === 'Ferro Norte'), 'La marca debe listarse.')
  assert.ok(campo('fabricante_id'), 'El fabricante debe aparecer con su capacidad.')
  assert.ok(campo('codigo_barras'), 'El código de barras debe aparecer.')
  assert.equal(campo('control_vencimiento'), null, 'Vencimiento solo aparece cuando hay control de lotes.')
  await marcar(campo('control_lotes'))
  assert.ok(campo('control_vencimiento'), 'Con lotes activos debe aparecer vencimiento.')
  await marcar(campo('control_vencimiento'))
  const seleccion = campo('atributo-color')
  assert.ok([...seleccion.options].some((o) => o.textContent === 'Azul'), 'La selección muestra opciones activas.')
  assert.ok(![...seleccion.options].some((o) => o.textContent === 'Rojo'), 'La selección no muestra opciones inactivas.')
  assert.ok(campo('atributo-fragil'), 'El atributo booleano debe ser casilla.')
  assert.ok(campo('atributo-medida'), 'El atributo decimal debe ser texto numérico.')
  assert.ok(campo('atributo-material'), 'El atributo texto debe ser campo de texto.')
  await escribir(campo('sku'), 'avanzado-2')
  await escribir(campo('nombre'), 'Con avanzados')
  await escribir(campo('precio_venta'), '4.00')
  await escribir(campo('marca_id'), String([...marcaSelect.options].find((o) => o.textContent === 'Ferro Norte').value), true)
  await escribir(campo('codigo_barras'), '0012')
  await marcar(campo('atributo-fragil'))
  await escribir(campo('atributo-medida'), '2.50')
  await escribir(campo('atributo-color'), 'azul', true)
  await enviar()
  const avanzadoEnviado = ultima(avanzados, 'POST').body
  assert.equal(avanzadoEnviado.marca_id, Number([...marcaSelect.options].find((o) => o.textContent === 'Ferro Norte').value))
  assert.equal(avanzadoEnviado.fabricante_id, null)
  assert.equal(avanzadoEnviado.codigo_barras, '0012', 'El código conserva ceros iniciales.')
  assert.equal(avanzadoEnviado.control_lotes, true)
  assert.equal(avanzadoEnviado.control_vencimiento, true)
  assert.deepEqual(avanzadoEnviado.atributos, [
    { atributo_id: 1, valor: true },
    { atributo_id: 2, valor: '2.50' },
    { atributo_id: 4, valor: 'azul' },
  ], 'Solo se envían atributos con valor.')
  assert.ok(guardadoConId, 'Al guardar con éxito se notifica el producto.')
  console.log('OK con capacidades: campos por tipo, vencimiento condicionado y payload exacto.')

  // --- 3. Error de atributos del servidor se muestra y conserva los datos ---
  avanzados.configurarErrorAtributos('El atributo Color no pertenece a la categoría.')
  await montar(null)
  await elegirCategoria('1')
  await escribir(campo('sku'), 'error-3')
  await escribir(campo('nombre'), 'Con error')
  await escribir(campo('precio_venta'), '1.00')
  await enviar()
  assert.match(dialogo().textContent, /El atributo Color no pertenece a la categoría\./, 'Debe verse el error de atributos.')
  assert.equal(campo('nombre').value, 'Con error', 'Se conservan los datos escritos.')
  console.log('OK error de atributos: el mensaje del servidor se muestra y no se pierden datos.')

  // --- 4. Cambio de categoría: no se envían atributos de la categoría anterior y se puede archivar ---
  avanzados.configurarCapacidadesProductos(1, { atributos: true })
  await montar(avanzadoPrueba)
  assert.ok(campo('control_lotes').disabled, 'En edición el control de lotes no se puede cambiar.')
  assert.equal(campo('archivar_atributos_anteriores'), null, 'Sin cambio de categoría no aparece archivar.')
  await elegirCategoria('4')
  assert.ok(campo('archivar_atributos_anteriores'), 'Al cambiar de categoría con atributos debe ofrecerse archivar.')
  assert.match(dialogo().textContent, /Lote del proveedor \*/, 'El obligatorio se marca con asterisco.')
  const patchesAntes = avanzados.escriturasDeProductos().filter((e) => e.metodo === 'PATCH').length
  await enviar()
  assert.match(dialogo().textContent, /Falta el atributo obligatorio Lote del proveedor\./, 'Sin el obligatorio el formulario avisa.')
  assert.equal(avanzados.escriturasDeProductos().filter((e) => e.metodo === 'PATCH').length, patchesAntes, 'Sin el obligatorio no se envía nada.')
  await escribir(campo('atributo-lote_proveedor'), 'L-1')
  await marcar(campo('archivar_atributos_anteriores'))
  await enviar()
  const cambio = ultima(avanzados, 'PATCH').body
  assert.equal(cambio.categoria_id, 4)
  assert.ok(!('control_lotes' in cambio) && !('control_vencimiento' in cambio), 'La edición no debe enviar control de lotes.')
  assert.equal(cambio.archivar_atributos_anteriores, true)
  assert.deepEqual(cambio.atributos, [{ atributo_id: 5, valor: 'L-1' }], 'Solo se envían los atributos de la categoría nueva.')
  console.log('OK cambio de categoría: se ofrece archivar y no se envían atributos de la categoría anterior.')

  // --- 5. Cambio de negocio: el formulario no conserva datos ni IDs del negocio anterior ---
  const sesionDos = {
    usuario: { id: 1, username: 'admin_tienda', is_active: true }, permisos_globales: [],
    negocios: [1, 2].map((id) => ({ id, nombre: 'Negocio ' + id, rol_id: id, permisos: ['listar_categorias', 'listar_productos', 'crear_producto', 'editar_producto'] })),
  }
  const storeNegocios = crearSessionStore({ obtenerSesion: async () => sesionDos, iniciarSesion: async () => sesionDos, cerrarSesion: async () => {} })
  await act(async () => { await storeNegocios.restaurar() })
  function ProveedorNegocios({ children }) {
    const state = React.useSyncExternalStore(storeNegocios.subscribe, storeNegocios.getSnapshot, storeNegocios.getSnapshot)
    return h(SessionContext.Provider, { value: { ...state, store: storeNegocios } }, children)
  }
  avanzados.configurarCapacidadesProductos(1, { marcas: true })
  avanzados.configurarCapacidadesProductos(2, { marcas: true })
  await act(async () => root.render(h(ProveedorNegocios, null, h(ProductoModal, { estado: { modo: 'crear' }, onClose: () => {}, onGuardado: () => {} }))))
  await flush()
  await elegirCategoria('1')
  await escribir(campo('sku'), 'NEG-1')
  await escribir(campo('nombre'), 'Del negocio uno')
  const marcaNegocioUno = [...campo('marca_id').options].find((o) => o.textContent === 'Ferro Norte')
  assert.ok(marcaNegocioUno, 'La marca del negocio 1 debe estar disponible antes del cambio.')
  await escribir(campo('marca_id'), marcaNegocioUno.value, true)
  await act(async () => storeNegocios.cambiarNegocio(2))
  await flush()
  assert.equal(campo('sku').value, '', 'Al cambiar de negocio el SKU no debe conservarse.')
  assert.equal(campo('nombre').value, '', 'Al cambiar de negocio el nombre no debe conservarse.')
  // Sin categoría elegida los campos avanzados no aparecen; si aparece la marca, no debe tener valor.
  assert.ok(!campo('marca_id') || campo('marca_id').value === '', 'Ninguna marca del negocio anterior debe quedar seleccionada.')
  console.log('OK cambio de negocio: el formulario se reinicia y no conserva datos ni marca del negocio anterior.')

  // --- 6. Lectura guardada: un producto con valores avanzados los muestra al abrirlo ---
  const esperar = async (check) => { for (let i = 0; i < 25 && !check(); i++) await flush() }
  avanzados.configurarCapacidadesProductos(1, { marcas: true, codigos_barras: true, atributos: true })
  const guardado = {
    id: 12, negocio_id: 1, categoria_id: 1, categoria_nombre: 'Alimentos', sku: 'LEC-1', nombre: 'Leído', descripcion: '',
    unidad: 'unidad', precio_venta: '2.00', stock_minimo: '0.000', activo: true, marca_id: Number(marcaNegocioUno.value),
    fabricante_id: null, codigo_barras: '0012', control_lotes: false, control_vencimiento: false,
    atributos: [{ atributo_id: 4, valor: 'azul' }], atributos_archivados: [], atributos_faltantes: [],
  }
  await montar(guardado)
  await esperar(() => campo('atributo-color') && campo('marca_id') && [...campo('marca_id').options].some((o) => o.value === marcaNegocioUno.value))
  assert.equal(campo('marca_id').value, marcaNegocioUno.value, 'La marca guardada se muestra al abrir.')
  assert.equal(campo('codigo_barras').value, '0012', 'El código de barras guardado conserva los ceros.')
  assert.equal(campo('atributo-color').value, 'azul', 'El atributo guardado se muestra con su valor.')
  avanzados.configurarCapacidadesProductos(1, { marcas: false, fabricantes: false, codigos_barras: false, lotes: false, vencimientos: false, atributos: false })
  await montar(guardado)
  await flush()
  assert.doesNotMatch(dialogo().textContent, /Datos avanzados/, 'Con capacidades apagadas no se muestran los datos guardados.')
  console.log('OK lectura guardada: al abrir un producto se muestran sus valores avanzados y, con capacidad apagada, no aparecen.')

  // --- 7. Presentaciones: equivalencia visible, alta, factor usado, código duplicado y capacidad apagada ---
  const { PresentacionesModal } = await load('features/productos/components/PresentacionesModal.tsx')
  const presentacionesEnviadas = (metodo) => avanzados.escriturasDePresentaciones().filter((e) => e.metodo === metodo)
  const botonPorTexto = (texto) => [...dialogo().querySelectorAll('button')].find((b) => b.textContent.trim() === texto)
  const botonPorAria = (texto) => [...dialogo().querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === texto)
  const pulsar = async (el) => { assert.ok(el, 'Falta un botón esperado.'); await act(async () => el.click()) }
  const abrirPresentaciones = async () => {
    await act(async () => root.render(h(Proveedor, null, h(PresentacionesModal, { producto: { id: 1, nombre: 'Arroz', unidad: 'unidad' }, onClose: () => {} }))))
    await esperar(() => dialogo()?.textContent.includes('Caja'))
  }
  avanzados.configurarCapacidadesProductos(1, { presentaciones: true })
  await abrirPresentaciones()
  assert.match(dialogo().textContent, /1 Caja = 12 unidad/, 'La equivalencia muestra la unidad base.')

  await pulsar(botonPorTexto('Nueva presentación'))
  await escribir(campo('nombre'), 'Media docena')
  await escribir(campo('factor'), '6')
  await escribir(campo('precio_venta'), '3.00')
  await escribir(campo('codigo_barras'), '0012')
  await enviar()
  assert.deepEqual(presentacionesEnviadas('POST').at(-1).body, { nombre: 'Media docena', factor: '6', precio_venta: '3.00', codigo_barras: '0012' }, 'El alta envía cadenas y conserva el cero inicial.')
  await esperar(() => dialogo().textContent.includes('Presentación «Media docena» creada.'))

  await pulsar(botonPorTexto('Nueva presentación'))
  await escribir(campo('nombre'), 'Cero')
  await escribir(campo('factor'), '0')
  await escribir(campo('precio_venta'), '1.00')
  const posteriores = presentacionesEnviadas('POST').length
  await enviar()
  assert.match(dialogo().textContent, /El factor debe ser mayor que cero\./, 'Un factor cero se rechaza en el formulario.')
  assert.equal(presentacionesEnviadas('POST').length, posteriores, 'Un factor cero no envía nada.')
  await escribir(campo('factor'), '1.0000001')
  await enviar()
  assert.equal(presentacionesEnviadas('POST').length, posteriores, 'Un factor con más decimales de los representables no envía nada.')

  await pulsar(botonPorAria('Editar presentación Caja'))
  await escribir(campo('factor'), '24')
  await enviar()
  assert.match(dialogo().textContent, /ya se usó y no puede cambiar/, 'Un factor ya usado no cambia.')
  assert.deepEqual(presentacionesEnviadas('PATCH').at(-1).body, { factor: '24' }, 'En edición solo viaja el campo que cambió.')
  await pulsar(botonPorTexto('Cancelar'))

  await pulsar(botonPorTexto('Nueva presentación'))
  await escribir(campo('nombre'), 'Pack')
  await escribir(campo('factor'), '3')
  await escribir(campo('precio_venta'), '1.00')
  await escribir(campo('codigo_barras'), '7701')
  await enviar()
  assert.match(dialogo().textContent, /Ese código de barras ya existe en este negocio\./, 'Un código repetido en el negocio se rechaza.')
  console.log('OK presentaciones: equivalencia, alta con cadenas y cero inicial, factor cero, factor usado y código duplicado.')

  // Fracción y estado: factor 0.5 viaja como cadena y desactivar envía solo activo.
  await pulsar(botonPorTexto('Cancelar'))
  await pulsar(botonPorTexto('Nueva presentación'))
  await escribir(campo('nombre'), 'Medio kilo')
  await escribir(campo('factor'), '0.5')
  await escribir(campo('precio_venta'), '2.50')
  assert.match(dialogo().textContent, /1 Medio kilo = 0\.5 unidad/, 'La fracción muestra su equivalencia.')
  await enviar()
  assert.deepEqual(presentacionesEnviadas('POST').at(-1).body, { nombre: 'Medio kilo', factor: '0.5', precio_venta: '2.50', codigo_barras: null }, 'Un factor fraccionario viaja como cadena.')
  await esperar(() => dialogo().textContent.includes('Presentación «Medio kilo» creada.'))
  await pulsar(botonPorAria('Editar presentación Medio kilo'))
  assert.equal(dialogo().querySelector('[name="activa"]').checked, true, 'Una presentación nueva aparece activa al editarla.')
  await act(async () => dialogo().querySelector('[name="activa"]').click())
  await enviar()
  assert.deepEqual(presentacionesEnviadas('PATCH').at(-1).body, { activo: false }, 'Desactivar envía solo el estado.')
  await esperar(() => dialogo().textContent.includes('Medio kilo') && dialogo().textContent.includes('inactiva'))
  console.log('OK presentaciones: fracción 0.5 viaja como cadena y desactivar envía solo activo.')

  avanzados.configurarCapacidadesProductos(1, { presentaciones: false })
  await act(async () => root.render(null))
  await act(async () => root.render(h(Proveedor, null, h(PresentacionesModal, { producto: { id: 1, nombre: 'Arroz', unidad: 'unidad' }, onClose: () => {} }))))
  await flush()
  assert.match(dialogo().textContent, /capacidad está apagada/, 'Con la capacidad apagada no se administran presentaciones.')
  console.log('OK presentaciones con capacidad apagada: no se administran.')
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
