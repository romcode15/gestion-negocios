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
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 30)) })
const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set

try {
  const load = (path) => server.ssrLoadModule('/src/' + path)
  const mocks = await load('mocks/services/transport.ts')
  const catalogos = await load('mocks/services/catalogos.ts')
  const { SessionContext } = await load('app/providers/SessionContext.ts')
  const { crearSessionStore } = await load('app/providers/sessionStore.ts')
  const { MarcasPage } = await load('features/marcas/pages/index.tsx')
  const api = await load('features/marcas/api.ts')

  mocks.reiniciarMocks()
  mocks.configurarMocks({ latencia: 0 })

  const store = crearSessionStore()
  function Proveedor({ children }) {
    const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
    return h(SessionContext.Provider, { value: { ...state, store } }, children)
  }
  const montar = async () => { await act(async () => root.render(h(Proveedor, null, h(MarcasPage)))); await flush() }
  const boton = (texto) => [...document.querySelectorAll('button')].find((b) => b.textContent === texto)
  const escribir = (campo, valor) => act(async () => {
    setter.call(campo, valor)
    campo.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  const enviar = (form) => act(async () => { form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })) })
  const abrirCrear = async () => {
    await act(async () => boton('Crear marca').click())
    const dialog = document.querySelector('[role="dialog"]')
    assert.ok(dialog, 'El modal de creación debe abrirse.')
    return dialog
  }

  await act(async () => { await store.login({ username: 'admin_tienda', password: 'Demo-12345!' }) })
  await montar()
  assert.ok(boton('Crear marca'), 'El administrador debe ver el botón Crear marca.')

  // --- Crear: la marca se guarda y aparece en el listado del API ---
  let dialog = await abrirCrear()
  await escribir(dialog.querySelector('input[name="nombre"]'), 'Marca DOM')
  await enviar(dialog.querySelector('form'))
  await flush()
  let lista = await api.listarMarcas(1, { search: 'Marca DOM' })
  assert.equal(lista.count, 1, 'La marca debe guardarse una sola vez.')
  assert.equal(document.querySelector('[role="dialog"]'), null, 'El modal se cierra al guardar.')
  console.log('OK DOM crear: la marca se guarda y el modal se cierra.')

  // --- Duplicado: el backend rechaza el nombre y el modal lo muestra ---
  dialog = await abrirCrear()
  await escribir(dialog.querySelector('input[name="nombre"]'), 'Marca DOM')
  await enviar(dialog.querySelector('form'))
  await flush()
  assert.match(document.querySelector('[role="dialog"]')?.textContent ?? '', /Ya existe una marca con ese nombre/, 'El duplicado debe mostrarse en el modal.')
  console.log('OK DOM duplicado: el modal muestra el error de nombre repetido.')
  await act(async () => root.render(h('div')))
  await montar()

  // --- Desactivar: la marca queda inactiva en el API ---
  await act(async () => document.querySelector('[aria-label="Desactivar Marca DOM"]').click())
  await flush()
  lista = await api.listarMarcas(1, { search: 'Marca DOM' })
  assert.equal(lista.results[0].activo, false, 'Desactivar debe dejar la marca inactiva.')
  console.log('OK DOM desactivar: la marca queda inactiva.')

  // --- Capacidad deshabilitada: el motivo del backend se muestra en el modal ---
  catalogos.configurarCapacidadMarcas(false)
  dialog = await abrirCrear()
  await escribir(dialog.querySelector('input[name="nombre"]'), 'Marca nueva')
  await enviar(dialog.querySelector('form'))
  await flush()
  assert.match(document.querySelector('[role="dialog"]')?.textContent ?? '', /La capacidad de marcas está deshabilitada/, 'El motivo de capacidad debe mostrarse.')
  console.log('OK DOM capacidad: el modal muestra el motivo de capacidad deshabilitada.')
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
