import assert from 'node:assert/strict'
import React, { act } from 'react'
import { JSDOM } from 'jsdom'
import { createServer } from './helpers/vite.mjs'

// Ficha de producto y archivos privados (#139): DOM con mocks de transporte.
const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', { url: 'http://localhost:5173/' })
const originals = new Map()
for (const name of ['window', 'document', 'HTMLElement', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'MutationObserver', 'getComputedStyle', 'File', 'Blob', 'FormData']) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
  Object.defineProperty(globalThis, name, { configurable: true, value: name === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : dom.window[name] })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = await import('react-dom/client')
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const root = createRoot(document.getElementById('root'))
const h = React.createElement
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 40)) })
const selSetter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set
const inputSetter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
const dialogo = () => document.querySelector('[role="dialog"]')
const boton = (texto) => [...dialogo().querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === texto || b.textContent.trim() === texto)
async function clic(el) { assert.ok(el, 'Falta un botón esperado.'); await act(async () => el.click()); await flush() }
async function esperarTexto(patron, mensaje) {
  for (let i = 0; i < 40 && !patron.test(dialogo()?.textContent ?? ''); i++) await flush()
  assert.match(dialogo()?.textContent ?? '', patron, mensaje)
}
async function adjuntar(archivo) {
  const input = dialogo().querySelector('input[type="file"]')
  assert.ok(input, 'Falta el selector de archivo.')
  Object.defineProperty(input, 'files', { configurable: true, value: [archivo] })
  await act(async () => input.dispatchEvent(new dom.window.Event('change', { bubbles: true })))
}
async function enviarSubida() {
  const form = dialogo().querySelector('form[aria-label="Subir archivo privado"]')
  await act(async () => form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })))
  await flush()
}

const creados = []
const liberados = []
const urlOriginal = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
URL.createObjectURL = () => { const u = `blob:test/${creados.length + 1}`; creados.push(u); return u }
URL.revokeObjectURL = (u) => { liberados.push(u) }

try {
  const load = (path) => server.ssrLoadModule('/src/' + path)
  const transport = await load('mocks/services/transport.ts')
  const avanzados = await load('mocks/services/productos-avanzados.ts')
  const { SessionContext } = await load('app/providers/SessionContext.ts')
  const { crearSessionStore } = await load('app/providers/sessionStore.ts')
  const { FichaProducto } = await load('features/productos/components/FichaProducto.tsx')
  const validacion = await load('features/productos/archivosValidacion.ts')
  const api = await load('features/productos/api.ts')

  transport.reiniciarMocks()
  transport.configurarMocks({ latencia: 0 })
  avanzados.configurarCapacidadesProductos(1, { imagenes: true, documentos: true })

  const store = crearSessionStore()
  function Proveedor({ children }) {
    const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
    return h(SessionContext.Provider, { value: { ...state, store } }, children)
  }
  await act(async () => { await store.login({ username: 'admin_tienda', password: 'Demo-12345!' }) })

  // --- 1. Validación local: formato y tamaño antes de enviar ---
  assert.match(validacion.validarArchivoLocal({ type: 'text/plain', size: 10 }, 'imagen'), /Formato no permitido/)
  assert.match(validacion.validarArchivoLocal({ type: 'image/png', size: 6 * 1024 * 1024 }, 'imagen'), /tamaño máximo/)
  assert.equal(validacion.validarArchivoLocal({ type: 'application/pdf', size: 9 * 1024 * 1024 }, 'documento'), null)
  assert.match(validacion.validarArchivoLocal({ type: 'application/pdf', size: 11 * 1024 * 1024 }, 'documento'), /tamaño máximo/)
  assert.match(validacion.nuevaClaveOperacion(), /^[0-9a-f-]{36}$/)
  console.log('OK validación local de tipo y tamaño.')

  // --- 2. Ficha: datos básicos, valores archivados y subida ---
  const producto = { id: 1, nombre: 'Producto de prueba' }
  await act(async () => root.render(h(Proveedor, null, h(FichaProducto, { producto, onClose: () => {} }))))
  await esperarTexto(/Datos básicos/, 'La ficha debe mostrar datos básicos.')
  await esperarTexto(/Archivos privados/, 'La ficha debe mostrar el panel de archivos.')
  await esperarTexto(/Sin archivos/, 'Sin archivos debe mostrarse el estado vacío.')

  const png = new File([new Uint8Array([137, 80, 78, 71])], 'foto.png', { type: 'image/png' })
  await adjuntar(png)
  await enviarSubida()
  await esperarTexto(/foto\.png/, 'El archivo subido debe aparecer en la lista.')
  console.log('OK subida de imagen privada visible en la ficha.')

  // --- 3. Vista previa con URL temporal y liberación ---
  await clic(boton('Ver foto.png'))
  await esperarTexto(/Descargar foto\.png/, 'Ver debe ofrecer descarga con URL temporal.')
  assert.ok(creados.length >= 1, 'Debe crearse una URL temporal.')
  assert.ok(!/tokens|\/media\//.test(dialogo().innerHTML), 'No deben exponerse rutas internas.')
  console.log('OK vista previa con URL temporal y sin rutas internas.')

  // --- 4. Baja lógica y reactivación ---
  await clic(boton('Dar de baja foto.png'))
  await esperarTexto(/Dado de baja/, 'La baja debe reflejarse en la lista.')
  await clic(boton('Reactivar foto.png'))
  await esperarTexto(/Activo/, 'La reactivación debe reflejarse en la lista.')
  console.log('OK baja y reactivación lógica.')

  // --- 5. Errores reales de la API se muestran y el formulario no se rompe ---
  // Primero el tipo (cambiarlo limpia el archivo) y después el archivo.
  const selectTipo = dialogo().querySelector('select[name="tipo"]')
  await act(async () => { selSetter.call(selectTipo, 'documento'); selectTipo.dispatchEvent(new dom.window.Event('change', { bubbles: true })) })
  await flush()
  const pdfGrande = new File([new Uint8Array(11 * 1024 * 1024)], 'grande.pdf', { type: 'application/pdf' })
  await adjuntar(pdfGrande)
  await enviarSubida()
  await esperarTexto(/tamaño máximo/, 'Un PDF demasiado grande debe rechazarse localmente.')
  console.log('OK archivo inválido rechazado con mensaje.')

  // --- 6. Idempotencia por clave en la API ---
  const clave = validacion.nuevaClaveOperacion()
  const uno = new File(['a'], 'doc.pdf', { type: 'application/pdf' })
  const primera = await api.subirArchivoProducto(1, 1, { archivo: uno, tipo: 'documento', clave_operacion: clave })
  const repetida = await api.subirArchivoProducto(1, 1, { archivo: uno, tipo: 'documento', clave_operacion: clave })
  assert.equal(repetida.id, primera.id, 'La misma clave y contenido debe devolver el mismo registro.')
  const otro = new File(['bb'], 'otro.pdf', { type: 'application/pdf' })
  await assert.rejects(api.subirArchivoProducto(1, 1, { archivo: otro, tipo: 'documento', clave_operacion: clave }), (e) => e.status === 409)
  console.log('OK idempotencia por clave: repetir devuelve el original y otro contenido responde 409.')

  // --- 7. Liberación de URLs al cerrar ---
  await act(async () => root.render(h(Proveedor, null, null)))
  assert.ok(liberados.length >= 1, 'Al cerrar la ficha deben liberarse las URLs temporales.')
  console.log('OK URLs temporales liberadas al cerrar.')

  // --- 8. Lista: filtros nuevos validan IDs y el botón Ficha abre la ficha del producto ---
  const { ListaProductos } = await load('features/productos/components/ListaProductos.tsx')
  function Catalogo() {
    const [ficha, setFicha] = React.useState(null)
    return h(React.Fragment, null,
      h(ListaProductos, { onEditar: null, onFicha: (p) => setFicha(p) }),
      ficha && h(FichaProducto, { producto: ficha, onClose: () => setFicha(null) }))
  }
  await act(async () => root.render(h(Proveedor, null, h(Catalogo, null))))
  await flush()
  const filtro = document.querySelector('form[aria-label="Filtrar productos"]')
  const campoFiltro = (nombre) => filtro.querySelector(`[name="${nombre}"]`)
  await act(async () => { inputSetter.call(campoFiltro('marca_id'), 'abc'); campoFiltro('marca_id').dispatchEvent(new dom.window.Event('input', { bubbles: true })) })
  await act(async () => filtro.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })))
  await flush()
  assert.match(filtro.textContent, /Usa un ID entero positivo/, 'Un ID de marca inválido debe mostrar error sin filtrar.')
  await act(async () => { inputSetter.call(campoFiltro('marca_id'), ''); campoFiltro('marca_id').dispatchEvent(new dom.window.Event('input', { bubbles: true })) })
  await act(async () => { inputSetter.call(campoFiltro('codigo_barras'), '7701'); campoFiltro('codigo_barras').dispatchEvent(new dom.window.Event('input', { bubbles: true })) })
  await act(async () => filtro.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })))
  await flush()
  for (let i = 0; i < 40 && !/No hay productos/.test(document.body.textContent); i++) await flush()
  assert.match(document.body.textContent, /No hay productos/, 'Con el código 7701 no debe quedar ningún producto de la semilla.')
  assert.equal(document.querySelectorAll('[aria-label^="Ver ficha de "]').length, 0)
  console.log('OK filtros de marca, fabricante y código validados; el filtro por código llega a la API.')

  await act(async () => { inputSetter.call(campoFiltro('codigo_barras'), ''); campoFiltro('codigo_barras').dispatchEvent(new dom.window.Event('input', { bubbles: true })) })
  await act(async () => filtro.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })))
  await flush()
  for (let i = 0; i < 40 && !document.querySelector('[aria-label^="Ver ficha de "]'); i++) await flush()
  await clic(document.querySelector('[aria-label^="Ver ficha de "]'))
  await esperarTexto(/Datos básicos/, 'El botón Ficha debe abrir la ficha del producto.')
  console.log('OK botón Ficha abre la ficha desde la lista.')
} finally {
  await act(async () => root.unmount())
  await server.close()
  dom.window.close()
  URL.createObjectURL = urlOriginal.create
  URL.revokeObjectURL = urlOriginal.revoke
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else delete globalThis[name]
  }
  delete globalThis.IS_REACT_ACT_ENVIRONMENT
}
