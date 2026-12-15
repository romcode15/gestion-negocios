import assert from 'node:assert/strict'
import React, { act } from 'react'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'
const dom = new JSDOM('<button id="opener">Abrir</button><div id="root"></div>', { url: 'http://localhost:5173' })
const originals = new Map()
for (const name of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'MutationObserver', 'getComputedStyle']) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
  Object.defineProperty(globalThis, name, { configurable: true, value: name === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : dom.window[name] })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const originalCreate = URL.createObjectURL, originalRevoke = URL.revokeObjectURL
let revoked = 0
URL.createObjectURL = () => 'blob:configurable'; URL.revokeObjectURL = () => revoked++
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const { createRoot } = await import('react-dom/client'), root = createRoot(document.getElementById('root')), h = React.createElement
const q = (selector) => document.querySelector(selector)
async function wait(check) { const end = Date.now() + 5000; while (!check()) { assert.ok(Date.now() < end, document.body.textContent); await act(async () => { await new Promise((r) => setTimeout(r, 5)) }) } }
async function click(text) { const b = [...document.querySelectorAll('button')].find((n) => n.textContent.trim() === text || n.getAttribute('aria-label') === text); assert.ok(b, text); await act(async () => b.click()) }
async function change(element, value) {
  assert.ok(element)
  await act(async () => {
    const proto = element.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value)
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}
async function submit(twice = false) { await act(async () => { const f = q('form'); f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); if (twice) f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }) }
try {
  const load = (p) => server.ssrLoadModule('/src/' + p)
  const C = await load('components/formularios/index.ts')
  const { TextField } = await load('components/ui/TextField.tsx')
  const { crearSessionStore } = await load('app/providers/sessionStore.ts')
  const { SessionContext } = await load('app/providers/SessionContext.ts')
  const { ApiException } = await load('api/errors.ts')
  const session = { usuario: { id: 9, username: 'fixture', is_active: true }, permisos_globales: [], negocios: [1, 2].map((id) => ({ id, nombre: 'Negocio ' + id, rol_id: id, permisos: ['crear_producto'] })) }
  const store = crearSessionStore({ obtenerSesion: async () => session, iniciarSesion: async () => session, cerrarSesion: async () => {} })
  await store.restaurar()
  let advanced = false, permitted = true, calls = [], optionCalls = [], downloaded = 0, succeeded = 0, releaseSave, releaseOptions, releaseFile
  let save = async () => 'ok', download = async () => new Blob(['png'], { type: 'image/png' })
  const focus = React.createRef()
  const configuration = (enabled) => Object.fromEntries(['marcas', 'fabricantes', 'atributos', 'presentaciones', 'codigos_barras', 'imagenes', 'documentos', 'lotes', 'vencimientos'].map((k) => [k, enabled]))
  const defs = [ ['booleano', 'Frágil'], ['decimal', 'Medida'], ['texto', 'Material'], ['seleccion', 'Color'] ].map(([tipo, etiqueta], i) => ({ id: i + 1, negocio_id: 1, categoria_id: 5, codigo: 'a' + i, etiqueta, tipo, activo: true, obligatorio: i === 0, opciones: tipo === 'seleccion' ? [{ codigo: 'azul', etiqueta: 'Azul', activo: true }] : [] }))
  const loader = async ({ negocioId, page, search, signal }) => {
    optionCalls.push({ negocioId, page, search, signal })
    if (search === 'lenta') return new Promise((resolve) => { releaseOptions = resolve })
    const start = (page - 1) * 2 + 1
    const results = Array.from({ length: Math.min(2, 6 - start) }, (_, i) => ({ id: negocioId * 10 + start + i, negocio_id: negocioId, nombre: search || 'Opción ' + (start + i) }))
    return { count: 5, next: page < 3 ? '/opciones/?page=' + (page + 1) : null, previous: page > 1 ? '/opciones/?page=' + (page - 1) : null, results }
  }
  const saveAction = async (values, ctx) => { calls.push({ values, ctx }); return save(values, ctx) }
  const downloadAction = async (...args) => { downloaded++; return download(...args) }
  function Fixture() {
    const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
    return h(SessionContext.Provider, { value: { ...state, store } }, h(C.FormularioConfigurable, {
      open: true, title: 'Producto configurable', onClose: () => {}, permitido: permitted, actionText: 'Guardar', initialFocusRef: focus,
      crearValores: () => ({ nombre: '', atributos: [], codigo: '', option: null, archivo: null, tipo: 'imagen', lotes: [], cantidad: { modo: 'unidad', unidad: 'kg', cantidad: '1' } }),
      validar: (v) => v.nombre ? {} : { nombre: ['Obligatorio'] }, guardar: saveAction, onGuardado: () => succeeded++,
    }, ({ valores: v, cambiar, errores, pending }) => h(React.Fragment, null,
      h(TextField, { ref: focus, label: 'Nombre', name: 'nombre', value: v.nombre, errors: errores.nombre, onChange: (e) => cambiar({ ...v, nombre: e.target.value }) }),
      h(C.SeccionOpcional, { configuracion: configuration(advanced), capacidad: 'atributos', permitido: true, title: 'Datos adicionales' },
        h(C.CamposAtributos, { definiciones: defs, value: v.atributos, onChange: (atributos) => cambiar({ ...v, atributos }), errors: errores }),
        h(C.CodigoBarrasField, { value: v.codigo, onChange: (codigo) => cambiar({ ...v, codigo }) }),
        h(C.SelectorOpciones, { permitido: true, label: 'Marca', name: 'marca_id', cargar: loader, texto: (o) => o.nombre, value: v.option, onChange: (option) => cambiar({ ...v, option }) }),
        h(C.SelectorCantidad, { unidadBase: 'kg', unidades: ['kg', 'g'], presentaciones: [{ id: 71, nombre: 'Saco', factor: '25.000000', codigo_barras: null }], value: v.cantidad, onChange: (cantidad) => cambiar({ ...v, cantidad }), equivalenteBase: '25.000' }),
        h(C.DistribucionLotes, { productoId: 8, lotes: [], value: v.lotes, onChange: (lotes) => cambiar({ ...v, lotes }), unidad: 'kg', errors: errores }),
      ),
      h(C.ArchivosProducto, { productoId: 8, archivos: [{ id: 31, negocio_id: 1, producto_id: 8, nombre_original: 'anterior.png', tipo: 'imagen', mime: 'image/png', activo: true }], archivo: v.archivo, onArchivo: (archivo) => cambiar({ ...v, archivo }), tipo: v.tipo, onTipo: (tipo) => cambiar({ ...v, tipo }), tiposHabilitados: advanced ? ['imagen'] : [], puedeSubir: advanced, descargar: downloadAction, disabled: pending }),
    )))
  }
  async function render() { await act(async () => root.render(h(Fixture))) }
  document.getElementById('opener').focus()
  await render()
  assert.equal(document.querySelectorAll('form').length, 1)
  assert.equal(q('[name="codigo_barras"]'), null)
  assert.equal(document.activeElement.name, 'nombre')
  await submit(); assert.equal(calls.length, 0); assert.equal(document.activeElement.name, 'nombre'); assert.match(document.body.textContent, /Obligatorio/)
  await change(q('[name="nombre"]'), 'Producto')
  advanced = true; await render()
  await wait(() => document.querySelectorAll('[name="marca_id"] option').length === 6)
  assert.deepEqual(optionCalls.slice(-3).map((c) => c.page), [1, 2, 3])
  await change(q('[name="atributos-1"]'), 'false')
  await change(q('[name="atributos-2"]'), '0')
  await change(q('[name="codigo_barras"]'), '001Ab')
  const file = new window.File(['png'], 'seleccion-local.png', { type: 'image/png' })
  Object.defineProperty(q('[name="archivo"]'), 'files', { configurable: true, value: [file] })
  await act(async () => q('[name="archivo"]').dispatchEvent(new Event('change', { bubbles: true })))
  assert.match(document.body.textContent, /seleccion-local.png/)
  await click('Añadir lote')
  const labels = [...document.querySelectorAll('label')]
  const byLabel = (text) => document.getElementById(labels.find((l) => l.textContent === text).htmlFor)
  await change(byLabel('Código del lote 1'), '001-L')
  await change(byLabel('Cantidad base del lote 1'), '0.125')
  await change(byLabel('Unidad o presentación'), 'p:71')
  await change(q('select[name="marca_id"]'), '15')
  await submit()
  assert.equal(calls.at(-1).values.codigo, '001Ab')
  assert.equal(calls.at(-1).values.option, 15)
  assert.deepEqual(calls.at(-1).values.atributos, [{ atributo_id: 1, valor: false }, { atributo_id: 2, valor: '0' }])
  assert.equal(calls.at(-1).values.lotes[0].cantidad, '0.125')
  assert.deepEqual(calls.at(-1).values.cantidad, { modo: 'presentacion', presentacion_id: 71, cantidad: '1' })
  assert.match(document.body.textContent, /Suma asignada: 0.125 kg/)
  assert.deepEqual(C.camposOpcionalesProducto(configuration(false), true, { codigo_barras: '001Ab', atributos: calls.at(-1).values.atributos, marca_id: 13 }), {})
  advanced = false; await render()
  assert.equal(q('[type="file"]'), null)
  advanced = true; await render()
  assert.doesNotMatch(document.body.textContent, /seleccion-local.png/)
  save = async () => { throw new ApiException('validation_error', 'Revisa los campos', { 'atributos.0.valor': ['Valor inválido'], 'lotes.0.cantidad': ['Cantidad inválida'], lotes: ['Suma incompatible'] }, 400) }
  await submit()
  await wait(() => document.body.textContent.includes('Suma incompatible'))
  assert.equal(document.activeElement.name, 'atributos-1')
  assert.match(document.getElementById(document.activeElement.getAttribute('aria-describedby')).textContent, /Valor inválido/)
  assert.match(document.body.textContent, /Cantidad inválida/)
  console.log('OK #133 composición: básico/avanzado comparten FormModal, atributos false/0, códigos con ceros, lotes base y todas las páginas sin paginadores.')
  save = async () => { throw new ApiException('validation_error', 'Error', { nombre: ['Duplicado'] }, 400) }
  await submit(); await wait(() => document.body.textContent.includes('Duplicado')); assert.equal(document.activeElement.name, 'nombre')
  const before = calls.length
  save = async () => new Promise((resolve) => { releaseSave = resolve })
  await submit(true); assert.equal(calls.length, before + 1); assert.equal(q('[role="dialog"]').getAttribute('aria-busy'), 'true')
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  assert.ok(q('[role="dialog"]'))
  const oldSignal = calls.at(-1).ctx.signal, oldSuccess = succeeded
  await act(async () => store.cambiarNegocio(2))
  assert.equal(oldSignal.aborted, true); assert.equal(q('[name="nombre"]').value, ''); assert.equal(q('[name="codigo_barras"]').value, '')
  assert.doesNotMatch(document.body.textContent, /001-L|anterior.png|Duplicado|seleccion-local.png/)
  await act(async () => releaseSave('tardía')); assert.equal(succeeded, oldSuccess)
  await wait(() => document.querySelectorAll('[name="marca_id"] option').length === 6)
  const search = [...document.querySelectorAll('label')].find((l) => l.textContent === 'Buscar marca')
  await change(document.getElementById(search.htmlFor), 'lenta'); await wait(() => releaseOptions)
  const slowSignal = optionCalls.at(-1).signal
  await change(document.getElementById(search.htmlFor), 'actual')
  await wait(() => q('[name="marca_id"]').textContent.includes('actual'))
  await act(async () => releaseOptions({ count: 1, next: null, previous: null, results: [{ id: 99, nombre: 'AJENA TARDÍA' }] }))
  assert.equal(slowSignal.aborted, true); assert.doesNotMatch(q('[name="marca_id"]').textContent, /AJENA/)
  console.log('OK #133 errores, foco, bloqueo síncrono, busy, reset tenant y respuestas tardías de escritura/opciones.')
  await act(async () => store.cambiarNegocio(1))
  await click('Preparar anterior.png'); await wait(() => q('a[download]'))
  assert.equal(q('a').getAttribute('href'), 'blob:configurable')
  download = async () => new Promise((resolve) => { releaseFile = resolve })
  await click('Preparar anterior.png'); assert.equal(downloaded, 2)
  await act(async () => store.cambiarNegocio(2))
  await act(async () => releaseFile(new Blob(['vieja'])))
  assert.equal(q('a[download]'), null); assert.equal(q('img'), null); assert.equal(revoked, 1)
  permitted = false; await render(); assert.equal(q('[role="dialog"]'), null); assert.equal(document.body.style.overflow, '')
  assert.equal(document.activeElement.id, 'opener')
  permitted = true; await render(); await act(async () => store.expirar())
  assert.equal(q('form'), null); assert.equal(q('input[type="file"]'), null)
  console.log('OK #133 archivos privados: Blob/ObjectURL, revocación, descarga tardía descartada, falta de acceso, sesión vencida y limpieza.')
} finally {
  await act(async () => root.unmount()); await server.close(); dom.window.close()
  URL.createObjectURL = originalCreate; URL.revokeObjectURL = originalRevoke
  for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] }
  delete globalThis.IS_REACT_ACT_ENVIRONMENT
}
