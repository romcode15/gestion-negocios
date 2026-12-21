// Formularios React -> proxy Vite -> Django -> PostgreSQL reales.
import assert from 'node:assert/strict'
import { act } from 'react'

export async function verificarVentasIntegracion(ctx) {
  const { load, inAct, go, until, change, submit, clickButton, dialog, login, logout,
    requests, nextResponse, holdNext, omitirCsrf, recargar } = ctx
  const auth = await load('features/auth/api.ts')
  const categorias = await load('features/categorias/api.ts')
  const productos = await load('features/productos/api.ts')
  const existencias = await load('features/existencias/api.ts')
  const movimientos = await load('features/movimientos/api.ts')
  const ventas = await load('features/ventas/api.ts')
  const roles = await load('features/roles/api.ts')
  const members = await load('features/membresias/api.ts')
  const password = process.env.INTEGRACION_PASSWORD
  async function all(loader) {
    const result = []
    for (let page = 1; ; page++) { const r = await inAct(() => loader({ page })); result.push(...r.results); if (!r.next) return result }
  }
  const click = async (element) => { assert.ok(element); await act(async () => element.click()) }
  const campo = (name, scope = document) => { const el = scope.querySelector('[name="' + name + '"]'); assert.ok(el, name); return el }
  async function value(element, value) {
    await act(async () => {
      const prototype = element.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value)
      element.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
  }
  const postVenta = (r) => r.method === 'POST' && /\/ventas\/$/.test(r.path)
  const postAnulacion = (r) => r.method === 'POST' && /\/anulacion\/$/.test(r.path)
  await login('integracion_existente')
  const shop = (await inAct(() => auth.obtenerSesion())).negocios[0]
  const category = await inAct(() => categorias.crearCategoria(shop.id, { nombre: 'Ventas integración F3' }))
  const products = []
  for (const [sku, nombre, stock] of [['V3-A', 'Venta F3 A', '2.000'], ['V3-B', 'Venta F3 B', '2.000'], ['V3-CERO', 'Venta F3 Cero', '0.000']]) {
    const p = await inAct(() => productos.crearProducto(shop.id, { categoria_id: category.id, sku, nombre, unidad: 'kg', precio_venta: '0.04' }))
    if (stock !== '0.000') await inAct(() => movimientos.registrarMovimiento(shop.id, { producto_id: p.id, tipo: 'entrada', cantidad: stock, motivo: 'Preparación ventas F3', clave_operacion: crypto.randomUUID() }))
    products.push(p)
  }
  const [a, b, zero] = products
  const catalogo = await all((q) => roles.listarPermisos(shop.id, q))
  const actorNames = { registrar_venta: 'ventas_registro_http', listar_ventas: 'ventas_lista_http', anular_venta: 'ventas_anula_http' }
  for (const [code, username] of Object.entries(actorNames)) {
    const permiso = catalogo.find((p) => p.codigo === code); assert.ok(permiso, code)
    const role = await inAct(() => roles.crearRol(shop.id, { nombre: username, permiso_ids: [permiso.id] }))
    await inAct(() => members.crearMembresia(shop.id, { username, password, rol_id: role.id }))
  }
  const saldo = (id) => inAct(() => existencias.obtenerExistencia(shop.id, id))
  const resumen = async () => ({
    saldos: await inAct(() => Promise.all(products.map((p) => existencias.obtenerExistencia(shop.id, p.id)))),
    ventas: await all((q) => ventas.listarVentas(shop.id, q)),
    movimientos: await all((q) => movimientos.listarMovimientos(shop.id, q)),
  })
  async function nueva() {
    await go('/negocio/nueva-venta', () => document.querySelector('form[aria-label="Buscar productos"]'))
  }
  async function agregar(p, quantity = '0.125') {
    const form = document.querySelector('form[aria-label="Buscar productos"]')
    await change(form, 'search', p.sku)
    await submit(form, () => document.querySelector('button[aria-label="Añadir ' + p.nombre + ' al carrito"]'), 'buscar ' + p.sku)
    await click(document.querySelector('button[aria-label="Añadir ' + p.nombre + ' al carrito"]'))
    await until(() => document.querySelector('[name="cantidad-' + p.id + '"]'), 'fila de carrito')
    const input = campo('cantidad-' + p.id)
    await value(input, quantity)
    await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  }
  async function confirmar() {
    await clickButton('Confirmar venta')
    await until(() => document.querySelector('[aria-label="Resultado de la venta"]'), 'resultado canónico de venta')
    return requests.filter(postVenta).at(-1)
  }
  async function abrir(id) {
    await go('/negocio/ventas', () => document.querySelector('form[aria-label="Abrir venta por ID"]'))
    const form = document.querySelector('form[aria-label="Abrir venta por ID"]')
    await change(form, 'venta_id', String(id))
    await submit(form, () => document.querySelector('[aria-label="Detalle de la venta ' + id + '"]')?.textContent.includes('Total'), 'abrir detalle por ID')
  }
  async function abrirAnulacion(id, motivo) {
    await abrir(id)
    await until(() => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Solicitar anulación'), 'acción de anular')
    await clickButton('Solicitar anulación')
    assert.equal(document.querySelectorAll('[role="dialog"]').length, 1)
    await change(dialog(), 'motivo', motivo)
  }
  await logout()
  let start = requests.length
  await login(actorNames.registrar_venta)
  await nueva(); await agregar(a); await agregar(b)
  assert.match(document.querySelector('[aria-label="Carrito de venta"]').textContent, /0\.02/)
  // Respuesta perdida tras commit: se conserva la operación y solo se repite manualmente.
  nextResponse(postVenta, async (response) => { assert.equal(response.status, 201); await response.arrayBuffer(); throw new TypeError('Entrega interrumpida después del commit') })
  await clickButton('Confirmar venta')
  await until(() => document.body.textContent.includes('Reintentar envío'), 'respuesta de confirmación perdida')
  assert.equal(requests.slice(start).filter(postVenta).length, 1)
  assert.equal(document.querySelectorAll('[aria-label="Carrito de venta"] tbody tr').length, 2)
  await clickButton('Reintentar envío')
  await until(() => document.querySelector('[aria-label="Resultado de la venta"]'), 'reintento manual de confirmación')
  const posts = requests.slice(start).filter(postVenta)
  assert.equal(posts.length, 2); assert.deepEqual(posts[0].payload, posts[1].payload)
  assert.equal(document.querySelectorAll('[aria-label="Carrito de venta"] tbody tr').length, 0)
  const allMine = await inAct(() => ventas.obtenerVenta(shop.id, Number(document.querySelector('[aria-label="Resultado de la venta"] dd').textContent.replace(/^#/, ''))))
  assert.equal(allMine.total, '0.02'); assert.equal(allMine.detalles.length, 2)
  assert.equal(requests.slice(start).some((r) => /\/negocios\/\d+\/(productos|categorias|existencias)\//.test(r.path)), false)
  await inAct(() => assert.rejects(() => ventas.listarVentas(shop.id), (e) => e.code === 'permission_denied'))
  await logout(); await login('integracion_existente')
  assert.equal((await saldo(a.id)).cantidad, '1.875')
  assert.equal((await saldo(b.id)).cantidad, '1.875')
  assert.equal((await all((q) => ventas.listarVentas(shop.id, q))).length, 1)
  const confirmedBefore = await resumen()
  const currentA = await inAct(() => productos.obtenerProducto(shop.id, a.id))
  await inAct(() => productos.actualizarProducto(shop.id, a.id, { nombre: 'Nombre actual cambiado', activo: false }))
  await inAct(() => productos.actualizarProducto(shop.id, b.id, { activo: false }))
  await inAct(() => productos.actualizarProducto(shop.id, zero.id, { activo: false }))
  await inAct(() => categorias.actualizarCategoria(shop.id, category.id, { activo: false }))
  assert.deepEqual((await inAct(() => ventas.obtenerVenta(shop.id, allMine.id))).detalles, allMine.detalles)
  await logout(); start = requests.length
  await login(actorNames.anular_venta)
  await abrirAnulacion(allMine.id, '')
  await submit(dialog().querySelector('form'), () => dialog()?.querySelector('[aria-invalid="true"]'), 'motivo requerido')
  assert.equal(requests.slice(start).filter(postAnulacion).length, 0)
  assert.equal(document.activeElement, campo('motivo', dialog()))
  await change(dialog(), 'motivo', 'x'.repeat(256))
  await submit(dialog().querySelector('form'), () => dialog()?.querySelector('[aria-invalid="true"]'), 'motivo largo')
  assert.equal(requests.slice(start).filter(postAnulacion).length, 0)
  await change(dialog(), 'motivo', 'Anulación perdida ventas F3')
  nextResponse(postAnulacion, async (response) => { assert.equal(response.status, 200); await response.arrayBuffer(); throw new TypeError('Anulación confirmada sin entrega') })
  await submit(dialog().querySelector('form'), () => dialog()?.textContent.includes('El resultado puede'), 'respuesta de anulación perdida')
  assert.equal(campo('motivo', dialog()).value, 'Anulación perdida ventas F3')
  assert.equal(requests.slice(start).filter(postAnulacion).length, 1)
  await submit(dialog().querySelector('form'), () => !dialog(), 'reintento manual de anulación')
  const voidPosts = requests.slice(start).filter(postAnulacion)
  assert.equal(voidPosts.length, 2); assert.deepEqual(voidPosts[0].payload, voidPosts[1].payload)
  await until(() => document.querySelector('[aria-label="Anulación auditada"]'), 'auditoría canónica en panel')
  assert.equal(requests.slice(start).some((r) => r.method === 'GET' && /\/ventas\/\?/.test(r.path)), false)
  const links = await all((q) => ventas.listarMovimientosVenta(shop.id, allMine.id, q))
  assert.equal(links.length, 4)
  assert.equal(links.filter((l) => l.operacion === 'anulacion').length, 2)
  await logout(); await login('integracion_existente')
  assert.equal((await saldo(a.id)).cantidad, '2.000'); assert.equal((await saldo(b.id)).cantidad, '2.000')
  await inAct(() => categorias.actualizarCategoria(shop.id, category.id, { activo: true }))
  for (const p of products) await inAct(() => productos.actualizarProducto(shop.id, p.id, { activo: true, ...(p.id === a.id ? { nombre: currentA.nombre } : {}) }))

  // Carrito conserva sus dos filas si falla la segunda: saldo/precio no se pisan.
  await nueva(); await agregar(a); await agregar(zero)
  const failureBefore = await resumen()
  await clickButton('Confirmar venta')
  await until(() => document.querySelector('[aria-label="Errores por producto"]'), 'stock insuficiente en línea 2')
  assert.equal(document.querySelectorAll('[aria-label="Carrito de venta"] tbody tr').length, 2)
  assert.deepEqual(await resumen(), failureBefore)
  await click(document.querySelector('button[aria-label="Quitar ' + zero.nombre + ' del carrito"]'))
  await inAct(() => productos.actualizarProducto(shop.id, a.id, { precio_venta: '0.08' }))
  const priceBefore = await resumen()
  await clickButton('Reintentar envío')
  await until(() => document.querySelector('[aria-label="Precio cambiado"]'), 'precio cambiado 409')
  assert.deepEqual(await resumen(), priceBefore)
  await clickButton('Revisar precios')
  await until(() => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Aceptar estado actual'), 'precio actualizado para revisión explícita')
  await clickButton('Aceptar estado actual')
  const conflictKey = requests.filter(postVenta).at(-1).payload.clave_operacion
  const second = await confirmar()
  assert.notEqual(second.payload.clave_operacion, conflictKey)
  const segundaId = Number(document.querySelector('[aria-label="Resultado de la venta"] dd').textContent.replace(/^#/, ''))
  // CSRF auténtico sin repetir escritura automáticamente.
  await clickButton('Nueva venta'); await agregar(b)
  const csrfBefore = await resumen(); start = requests.length; omitirCsrf()
  await clickButton('Confirmar venta')
  await until(() => document.body.textContent.includes('Se renovó'), 'CSRF real en registro')
  assert.equal(requests.slice(start).filter(postVenta).length, 1)
  assert.deepEqual(await resumen(), csrfBefore)
  await clickButton('Reintentar envío')
  await until(() => document.querySelector('[aria-label="Resultado de la venta"]'), 'confirmación tras token renovado')
  const terceraId = Number(document.querySelector('[aria-label="Resultado de la venta"] dd').textContent.replace(/^#/, ''))
  const csrfPosts = requests.slice(start).filter(postVenta)
  assert.deepEqual(csrfPosts[0].payload, csrfPosts[1].payload)
  // Dos pulsaciones síncronas con la respuesta retenida producen un solo POST.
  await clickButton('Nueva venta'); await agregar(b)
  const held = holdNext(postVenta); start = requests.length
  const confirmButton = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Confirmar venta')
  await act(async () => { confirmButton.click(); confirmButton.click(); await held.received })
  assert.ok(confirmButton.disabled)
  assert.ok(campo('cantidad-' + b.id).disabled)
  await act(async () => held.release())
  await until(() => document.querySelector('[aria-label="Resultado de la venta"]'), 'resultado de doble clic')
  assert.equal(requests.slice(start).filter(postVenta).length, 1)
  const cuartaId = Number(document.querySelector('[aria-label="Resultado de la venta"] dd').textContent.replace(/^#/, ''))
  // Conflicto al anular: consulta explícita, sin segunda devolución.
  await abrirAnulacion(segundaId, 'Intento después de anulación externa')
  await inAct(() => ventas.anularVenta(shop.id, segundaId, { clave_operacion: crypto.randomUUID(), motivo: 'Anulación externa ventas F3' }))
  const conflictBefore = await resumen()
  await submit(dialog().querySelector('form'), () => dialog()?.textContent.includes('Actualizar detalle'), 'conflicto de anulación')
  assert.deepEqual(await resumen(), conflictBefore)
  await clickButton('Actualizar detalle'); await until(() => !dialog(), 'consulta explícita de venta anulada')
  await abrirAnulacion(terceraId, 'CSRF anulación ventas F3')
  start = requests.length; omitirCsrf()
  await submit(dialog().querySelector('form'), () => dialog()?.textContent.includes('Se renovó'), 'CSRF real en anulación')
  await submit(dialog().querySelector('form'), () => !dialog(), 'anulación manual tras CSRF')
  const csrfVoid = requests.slice(start).filter(postAnulacion)
  assert.equal(csrfVoid.length, 2); assert.deepEqual(csrfVoid[0].payload, csrfVoid[1].payload)
  await abrirAnulacion(cuartaId, 'Envío único anulación ventas F3')
  const saldoAnteriorLimite = await saldo(b.id)
  await inAct(() => movimientos.registrarAjuste(shop.id, { producto_id: b.id, stock_objetivo: '99999999999.999',
    version_esperada: saldoAnteriorLimite.version, motivo: 'Límite reversión ventas F3', clave_operacion: crypto.randomUUID() }))
  const overflowBefore = await resumen()
  await submit(dialog().querySelector('form'), () => dialog()?.querySelector('[role="alert"]'), 'reposición fuera de rango')
  assert.deepEqual(await resumen(), overflowBefore)
  assert.equal(campo('motivo', dialog()).value, 'Envío único anulación ventas F3')
  const limiteActual = await saldo(b.id)
  await inAct(() => movimientos.registrarAjuste(shop.id, { producto_id: b.id, stock_objetivo: saldoAnteriorLimite.cantidad,
    version_esperada: limiteActual.version, motivo: 'Restaurar límite ventas F3', clave_operacion: crypto.randomUUID() }))
  const heldVoid = holdNext(postAnulacion); start = requests.length
  const form = dialog().querySelector('form')
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await heldVoid.received
  })
  assert.ok(dialog().querySelector('button[aria-label="Cerrar diálogo"]').disabled)
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  assert.ok(dialog()); await act(async () => heldVoid.release()); await until(() => !dialog(), 'anulación única')
  assert.equal(requests.slice(start).filter(postAnulacion).length, 1)
  assert.equal((await saldo(a.id)).cantidad, '2.000'); assert.equal((await saldo(b.id)).cantidad, '2.000')
  await logout(); start = requests.length
  await login(actorNames.listar_ventas)
  await go('/negocio/ventas', () => document.querySelector('form[aria-label="Filtrar ventas"]'))
  const filters = document.querySelector('form[aria-label="Filtrar ventas"]')
  await change(filters, 'estado', 'anulada')
  await submit(filters, () => requests.slice(start).some((r) => r.path.includes('estado=anulada')), 'filtro de ventas anuladas')
  await until(() => document.querySelector('button[aria-label="Abrir detalle de la venta ' + cuartaId + '"]'), 'listado real')
  await click(document.querySelector('button[aria-label="Abrir detalle de la venta ' + cuartaId + '"]'))
  await until(() => document.querySelector('[aria-label="Anulación auditada"]'), 'detalle de lector')
  assert.equal([...document.querySelectorAll('button')].some((b) => b.textContent === 'Solicitar anulación'), false)
  assert.equal(requests.slice(start).some((r) => r.path.includes('/productos/')), false)
  await inAct(() => assert.rejects(() => ventas.anularVenta(shop.id, cuartaId, { clave_operacion: crypto.randomUUID(), motivo: 'Denegado' }), (e) => e.code === 'permission_denied'))
  await recargar()
  await until(() => document.querySelector('[aria-label="Listado de ventas"]'), 'recarga de ventas persistidas')
  await logout(); await login('integracion_admin')
  const session = await inAct(() => auth.obtenerSesion())
  const hardware = session.negocios.find((n) => n.id !== shop.id)
  const otherCat = await inAct(() => categorias.crearCategoria(hardware.id, { nombre: 'Ventas otro contexto F3' }))
  const other = await inAct(() => productos.crearProducto(hardware.id, { categoria_id: otherCat.id, sku: a.sku, nombre: 'Producto homónimo de otro negocio', unidad: 'kg', precio_venta: '0.04' }))
  const otherBefore = await inAct(() => existencias.obtenerExistencia(hardware.id, other.id))
  await change(document, 'negocio-activo', String(shop.id)); await nueva()
  await agregar(b)
  const late = holdNext(postVenta)
  await act(async () => {
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Confirmar venta').click()
    await late.received
  })
  await change(document, 'negocio-activo', String(hardware.id))
  await act(async () => late.release())
  assert.equal(document.querySelector('[aria-label="Resultado de la venta"]'), null)
  assert.equal(document.querySelectorAll('[aria-label="Carrito de venta"] tbody tr').length, 0)
  assert.deepEqual(await inAct(() => existencias.obtenerExistencia(hardware.id, other.id)), otherBefore)
  await inAct(() => assert.rejects(() => ventas.obtenerVenta(hardware.id, allMine.id), (e) => e.code === 'not_found'))
  await inAct(() => assert.rejects(() => ventas.registrarVenta(hardware.id, { clave_operacion: crypto.randomUUID(),
    detalles: [{ producto_id: a.id, cantidad: '0.125', precio_unitario_esperado: '0.08' }] }), (e) => e.code === 'validation_error' && e.status === 400))
  assert.equal((await inAct(() => ventas.listarVentas(hardware.id))).count, 0)
  assert.deepEqual(await inAct(() => existencias.obtenerExistencia(hardware.id, other.id)), otherBefore)
  await change(document, 'negocio-activo', String(shop.id))
  // El commit tardío sigue existiendo en su contexto; no se afirma rollback.
  const lateSale = (await all((q) => ventas.listarVentas(shop.id, q)))[0]
  await abrirAnulacion(lateSale.id, 'Anulación tardía contexto ventas F3')
  const lateVoid = holdNext(postAnulacion)
  await act(async () => { dialog().querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await lateVoid.received })
  await change(document, 'negocio-activo', String(hardware.id))
  assert.equal(dialog(), null)
  await act(async () => lateVoid.release())
  assert.equal(dialog(), null); assert.equal(document.body.style.overflow, '')
  await logout(); await login(actorNames.registrar_venta); await nueva(); await agregar(b)
  const expired = holdNext(postVenta)
  await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'Confirmar venta').click(); await expired.received })
  await logout(); await act(async () => expired.release())
  assert.equal(document.querySelector('[aria-label="Resultado de la venta"]'), null)
  assert.ok(document.querySelector('input[name="password"]'))
  // Esta última confirmación incierta se conserva para conciliación independiente.
  assert.ok(confirmedBefore.saldos.length)
  console.log('OK ventas HTTP reales: HALF_UP multilínea, roles separados, rollback stock/precio, inactivos, CSRF, confirmación/anulación perdidas, doble envío, panel/vínculos, contexto tardío, recarga y logout.')
}
