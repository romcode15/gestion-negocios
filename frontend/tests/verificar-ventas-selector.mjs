import assert from 'node:assert/strict'
import { createServer } from './helpers/vite.mjs'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
try {
  const load = (path) => server.ssrLoadModule('/src/' + path)
  const mocks = await load('mocks/services/transport.ts')
  const auth = await load('features/auth/api.ts')
  const roles = await load('features/roles/api.ts')
  const membresias = await load('features/membresias/api.ts')
  const prods = await load('features/productos/api.ts')
  const ventas = await load('features/ventas/api.ts')

  function reset() { mocks.reiniciarMocks(); mocks.configurarMocks({ latencia: 0 }) }
  const login = (username) => auth.iniciarSesion({ username, password: 'Demo-12345!' })
  const error = async (action, code) => {
    let lanzado
    try { await action() } catch (cause) { lanzado = cause }
    assert.ok(lanzado, 'Se esperaba el error ' + code)
    assert.equal(lanzado.code, code)
  }
  async function todas(negocioId, filtros = {}) {
    const items = []
    for (let page = 1; ; page++) {
      const pagina = await ventas.listarProductosVentaOpciones(negocioId, { page, ...filtros })
      items.push(...pagina.results)
      if (pagina.next === null) return items
    }
  }

  // --- Opciones: forma exacta, varias páginas y cero explícito ---
  reset()
  await login('admin_tienda')
  const opciones = await todas(1)
  assert.ok(opciones.length >= 1)
  assert.ok(opciones.every((o) => o.negocio_id === 1))
  for (const o of opciones) {
    assert.deepEqual(Object.keys(o).sort(), ['disponible', 'id', 'negocio_id', 'nombre', 'precio_venta', 'sku', 'unidad'])
    assert.equal(typeof o.precio_venta, 'string')
    assert.equal(typeof o.disponible, 'string')
  }
  const primera = await ventas.listarProductosVentaOpciones(1, { page: 1 })
  assert.ok(primera.results.length <= 2)
  if (opciones.length > 2) {
    assert.notEqual(primera.next, null)
    const segunda = await ventas.listarProductosVentaOpciones(1, { page: 2 })
    assert.equal(segunda.count, primera.count)
    assert.notDeepEqual(segunda.results.map((o) => o.id), primera.results.map((o) => o.id))
  }
  await error(() => ventas.listarProductosVentaOpciones(1, { page: 99 }), 'not_found')
  console.log('OK opciones: forma exacta, cadenas decimales, tenant y paginación.')

  // --- Búsqueda en el servidor por SKU y nombre; cero visible; inactivos fuera ---
  const unico = await prods.crearProducto(1, { categoria_id: 1, sku: 'sel-zeta', nombre: 'Selector Zeta', unidad: 'kg', precio_venta: '2.50' })
  const porSku = await todas(1, { search: 'sel-zeta' })
  assert.deepEqual(porSku.map((o) => o.id), [unico.id])
  assert.equal(porSku[0].disponible, '0.000', 'El cero se muestra explícito.')
  assert.deepEqual((await todas(1, { search: 'selector zeta' })).map((o) => o.id), [unico.id])
  assert.equal((await ventas.listarProductosVentaOpciones(1, { search: 'no-existe-xyz' })).count, 0)
  await prods.actualizarProducto(1, unico.id, { activo: false })
  assert.equal((await todas(1, { search: 'sel-zeta' })).length, 0, 'Un producto inactivo no se ofrece para vender.')
  assert.equal((await ventas.obtenerProductoVenta(1, opciones[0].id)).id, opciones[0].id)
  await error(() => ventas.obtenerProductoVenta(1, unico.id), 'not_found')
  console.log('OK búsqueda: SKU y nombre en el servidor, cero explícito e inactivos fuera.')

  // --- Permiso mínimo: solo registrar_venta, sin listar productos ni categorías ---
  const permisos = []
  for (let page = 1; ; page++) {
    const pagina = await roles.listarPermisos(1, { page })
    permisos.push(...pagina.results)
    if (pagina.next === null) break
  }
  const idRegistrar = permisos.find((p) => p.codigo === 'registrar_venta')
  assert.ok(idRegistrar, 'Debe existir el permiso registrar_venta.')
  const rol = await roles.crearRol(1, { nombre: 'Solo vender', permiso_ids: [idRegistrar.id] })
  await membresias.crearMembresia(1, { username: 'existente', rol_id: rol.id })
  await login('existente')
  assert.deepEqual((await auth.obtenerSesion()).negocios[0].permisos, ['registrar_venta'])
  assert.ok((await todas(1)).length >= 1)
  await error(() => prods.listarProductos(1), 'permission_denied')
  await error(() => ventas.listarVentas(1), 'permission_denied')
  console.log('OK permiso mínimo: registrar_venta basta para las opciones y no abre otros listados.')

  // --- Sin permiso y otro negocio ---
  reset()
  await login('compartido')
  await error(() => ventas.listarProductosVentaOpciones(1), 'permission_denied')
  await error(() => ventas.listarProductosVentaOpciones(2), 'permission_denied')
  await login('admin_ferreteria')
  const ferreteria = await todas(2)
  assert.ok(ferreteria.every((o) => o.negocio_id === 2))
  await error(() => ventas.listarProductosVentaOpciones(1), 'permission_denied')
  console.log('OK contexto: cuenta sin permiso, negocio ajeno y datos separados por negocio.')

  // --- Cancelación de la búsqueda anterior ---
  reset()
  await login('admin_tienda')
  mocks.configurarMocks({ latencia: 30 })
  const control = new AbortController()
  const pendiente = ventas.listarProductosVentaOpciones(1, { signal: control.signal })
  const cancelada = assert.rejects(pendiente, (e) => e.name === 'AbortError')
  control.abort()
  await cancelada
  mocks.configurarMocks({ latencia: 0 })
  console.log('OK cancelación: una búsqueda abortada se descarta como AbortError.')

  // --- Escenarios simulados ---
  mocks.configurarMocks({ escenario: 'empty' })
  assert.equal((await ventas.listarProductosVentaOpciones(1)).count, 0)
  for (const escenario of ['permission_denied', 'not_found', 'validation_error']) {
    mocks.configurarMocks({ escenario })
    await error(() => ventas.listarProductosVentaOpciones(1), escenario)
  }
  mocks.configurarMocks({ escenario: 'not_authenticated' })
  await error(() => ventas.listarProductosVentaOpciones(1), 'not_authenticated')
  console.log('OK escenarios: vacío, acceso denegado, no encontrado, validación y sesión vencida.')
  mocks.reiniciarMocks()
} finally {
  await server.close()
}