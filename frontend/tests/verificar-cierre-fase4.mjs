import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
try {
  const state = await server.ssrLoadModule('/src/features/ventas/draft/state.ts')
  const operaciones = await server.ssrLoadModule('/src/features/ventas/draft/operaciones.ts')
  const { modules } = await server.ssrLoadModule('/src/app/routes/modules.ts')
  const { puedeAcceder } = await server.ssrLoadModule('/src/app/routes/access.ts')
  const { leerTodasLasPaginas } = await server.ssrLoadModule('/src/api/pagination.ts')
  const paginas = []
  assert.deepEqual(await leerTodasLasPaginas(async (page) => {
    paginas.push(page)
    return { count: 3, next: page < 3 ? '/api/v1/opciones/?page=' + (page + 1) : null, previous: null, results: [page] }
  }), [1, 2, 3])
  assert.deepEqual(paginas, [1, 2, 3])
  await assert.rejects(leerTodasLasPaginas(async () => ({ count: 3, next: '/repetida', previous: null, results: [1] })), (e) => e.code === 'invalid_response')
  const cancelada = new AbortController()
  await assert.rejects(leerTodasLasPaginas(async () => {
    cancelada.abort()
    return { count: 1, next: null, previous: null, results: [1] }
  }, cancelada.signal), (e) => e.name === 'AbortError')
  const caja = { id: 91, nombre: 'Caja de 12', factor: '12.000000', precio_venta: '1.20', codigo_barras: '0012' }
  const producto = { id: 45, negocio_id: 8, sku: 'FIXTURE', nombre: 'Producto', unidad: 'unidad', precio_venta: '0.04', disponible: '24.000', control_lotes: true, control_vencimiento: false, codigo_barras: null, configuracion_version: 7, presentaciones: [caja] }
  let draft = state.agregarLinea(state.draftVacio(), 8, producto, '0.5', caja)
  assert.equal(draft.lineas[0].cantidad, '0.500')
  assert.throws(() => state.cambiarCantidadLinea(draft, producto.id, '0.01', caja.id), (e) => e.code === 'validation_error')
  draft = state.agregarLinea(draft, 8, producto, '1', null)
  assert.equal(draft.lineas.length, 1); assert.equal(draft.lineas[0].presentacion, null)
  assert.throws(() => operaciones.normalizarRegistroVenta({ detalles: [{ producto_id: 45, cantidad: '1', precio_unitario_esperado: '1.20', presentacion_id: 91 }, { producto_id: 45, cantidad: '1', precio_unitario_esperado: '0.04' }] }), (e) => e.code === 'validation_error')
  const op = operaciones.crearOperacionAnulacion()
  const input = { motivo: 'Identificación física', asignaciones_historicas: [{ detalle_id: 64, lotes: [{ lote_id: 90, cantidad: '1' }] }] }
  const primera = op.preparar(input), repetida = op.preparar(input)
  assert.equal(primera.clave_operacion, repetida.clave_operacion)
  assert.deepEqual(primera.asignaciones_historicas, [{ detalle_id: 64, lotes: [{ lote_id: 90, cantidad: '1.000' }] }])
  const otra = op.preparar({ ...input, asignaciones_historicas: [{ detalle_id: 64, lotes: [{ lote_id: 91, cantidad: '1' }] }] })
  assert.notEqual(otra.clave_operacion, primera.clave_operacion)
  for (const id of ['marcas', 'fabricantes']) {
    const entry = modules.find((m) => m.id === id); assert.ok(entry)
    const code = id === 'marcas' ? 'crear_marca' : 'crear_fabricante'
    const session = { usuario: { id: 1, username: 'fixture', is_active: true }, permisos_globales: [], negocios: [{ id: 8, nombre: 'Fixture', rol_id: 3, permisos: [code] }] }
    assert.equal(puedeAcceder(entry, session, 8), true)
    assert.equal(puedeAcceder(entry, { ...session, negocios: [{ ...session.negocios[0], permisos: [] }] }, 8), false)
    assert.equal(puedeAcceder(entry, session, 9), false)
  }
  console.log('OK cierre F4 regresiones: media presentación/base exacta, producto único por venta, devolución histórica conservada, UUID por payload y catálogos en rutas con permisos independientes.')
} finally { await server.close() }
