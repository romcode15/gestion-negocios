// Composición de #133 contra opciones y acciones HTTP reales. Sin ruta de demo
// en producción ni módulos de producto de otros autores modificados.
import assert from 'node:assert/strict'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
export async function verificarFormulariosHttp({ load, inAct, until, shop, hardware, producto, otherProduct, requests }) {
  const auth = await load('features/auth/api.ts')
  const productos = await load('features/productos/api.ts')
  const categorias = await load('features/categorias/api.ts')
  const config = await load('features/configuracion/api.ts')
  const ventas = await load('features/ventas/api.ts')
  const { crearSessionStore } = await load('app/providers/sessionStore.ts')
  const { SessionContext } = await load('app/providers/SessionContext.ts')
  const { useConsultaContexto } = await load('app/providers/useConsultaContexto.ts')
  const C = await load('components/formularios/index.ts')
  const { TextField } = await load('components/ui/TextField.tsx')
  await inAct(() => auth.iniciarSesion({ username: 'integracion_admin', password: process.env.INTEGRACION_PASSWORD }))
  const store = crearSessionStore()
  await inAct(() => store.restaurar())
  await act(async () => store.cambiarNegocio(shop.id))
  const productosPorNegocio = new Map([[shop.id, producto.id], [hardware.id, otherProduct.id]])
  const container = document.createElement('div'); document.body.append(container)
  const root = createRoot(container), h = React.createElement
  let saved = null
  const selectorLoader = ({ negocioId, page, search, signal }) => categorias.listarCategoriasOpciones(negocioId, { page, search, signal })
  const ventasLoader = ({ negocioId, page, search, signal }) => ventas.listarProductosVentaOpciones(negocioId, { page, search, signal })
  function Formulario() {
    const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
    const allowed = state.sesion?.negocios.find((n) => n.id === state.negocioId)?.permisos.includes('editar_producto') ?? false
    const cargar = React.useCallback(async ({ negocioId, signal }) => {
      if (!allowed || negocioId === null) return null
      const productoId = productosPorNegocio.get(negocioId)
      const [reglas, actual, archivos] = await Promise.all([
        config.obtenerConfiguracionProductos(negocioId, { signal }), productos.obtenerProducto(negocioId, productoId, { signal }),
        productos.listarArchivosProducto(negocioId, productoId, { signal }),
      ])
      return { reglas, actual, archivos }
    }, [allowed])
    const consulta = useConsultaContexto(cargar)
    if (!allowed) return h(C.SelectorOpciones, { permitido: true, label: 'Producto de venta', name: 'producto_venta', value: null,
      onChange: () => {}, cargar: ventasLoader, texto: (p) => p.nombre })
    if (!consulta.data) return h('p', { role: 'status' }, 'Cargando formulario HTTP')
    const { reglas, actual, archivos } = consulta.data
    return h(C.FormularioConfigurable, {
      identidad: actual.id, open: true, permitido: allowed, title: 'Formulario HTTP compartido', actionText: 'Guardar prueba', onClose: () => {},
      crearValores: () => ({ nombre: actual.nombre, archivo: null, tipo: 'imagen', categoria: null }),
      guardar: (v, ctx) => productos.actualizarProducto(ctx.negocioId, actual.id, { nombre: v.nombre }, { signal: ctx.signal }),
      onGuardado: (result) => { saved = result },
    }, ({ valores: v, cambiar, errores, pending }) => h(React.Fragment, null,
      h(TextField, { label: 'Nombre HTTP', name: 'nombre_http', value: v.nombre, errors: errores.nombre, onChange: (e) => cambiar({ ...v, nombre: e.target.value }) }),
      h(C.SelectorOpciones, { permitido: allowed, label: 'Categoría HTTP', name: 'categoria_http', value: v.categoria, onChange: (categoria) => cambiar({ ...v, categoria }), cargar: selectorLoader, texto: (item) => item.nombre }),
      h(C.SeccionOpcional, { configuracion: reglas, capacidad: 'imagenes', permitido: allowed, title: 'Carga habilitada por configuración real' },
        h('p', null, 'Captura opcional habilitada'),
      ),
      h(C.ArchivosProducto, { productoId: actual.id, archivos: archivos.results, archivo: v.archivo, onArchivo: (archivo) => cambiar({ ...v, archivo }), tipo: v.tipo,
        onTipo: (tipo) => cambiar({ ...v, tipo }), tiposHabilitados: reglas.imagenes ? ['imagen'] : [], puedeSubir: allowed, disabled: pending,
        descargar: (item, ctx) => productos.descargarArchivoProducto(ctx.negocioId, actual.id, item.id, { signal: ctx.signal }) }),
    ))
  }
  function Provider() {
    const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
    return h(SessionContext.Provider, { value: { ...state, store } }, h(Formulario))
  }
  try {
    await act(async () => root.render(h(Provider)))
    await until(() => document.querySelector('[name="categoria_http"] option[value]')?.parentElement.options.length > 1, 'opciones reales para componentes compartidos')
    assert.equal(document.querySelectorAll('[role="dialog"]').length, 1)
    assert.match(document.querySelector('[role="dialog"]').textContent, /Captura opcional habilitada/)
    const form = document.querySelector('[role="dialog"] form'), start = requests.length
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
    await until(() => saved !== null, 'guardado HTTP del formulario compartido')
    assert.equal(saved.id, producto.id)
    assert.equal(requests.slice(start).filter((r) => r.method === 'PATCH' && r.path.includes('/productos/' + producto.id + '/')).length, 1)
    const preparar = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Preparar muestra-f4.png'))
    assert.ok(preparar)
    await act(async () => preparar.click())
    await until(() => document.querySelector('a[download="muestra-f4.png"]'), 'preview de descarga privada real')
    const url = document.querySelector('a[download]').href
    assert.match(url, /^blob:/)
    await act(async () => store.cambiarNegocio(hardware.id))
    assert.equal(document.querySelector('a[download]'), null)
    await until(() => document.querySelector('[name="nombre_http"]')?.value === otherProduct.nombre, 'reset del mismo formulario a otro negocio')
    assert.equal(document.querySelector('[type="file"]'), null)
    assert.doesNotMatch(document.querySelector('[role="dialog"]').textContent, /muestra-f4.png|Captura opcional habilitada/)
    assert.equal(document.querySelector('[name="categoria_http"]').value, '')
    await inAct(() => auth.cerrarSesion())
    await inAct(() => auth.iniciarSesion({ username: 'ventas_registro_http', password: process.env.INTEGRACION_PASSWORD }))
    const since = requests.length
    await inAct(() => store.restaurar())
    await until(() => document.querySelector('[name="producto_venta"] option[value]')?.parentElement.options.length > 1, 'opciones mínimas de registrar sin catálogo administrativo')
    assert.equal(document.querySelector('[role="dialog"]'), null)
    assert.ok(requests.slice(since).every((r) => !r.path.includes('/archivos/') && !r.path.includes('/categorias/opciones/')))
    console.log('OK #133 HTTP real: mismo formulario básico/avanzado, opciones API, escritura única, archivo privado, reset entre negocios y selector con permiso mínimo sin consultas administrativas.')
  } finally {
    await act(async () => root.unmount()); container.remove(); store.cancelar()
    await inAct(() => auth.cerrarSesion())
  }
}
