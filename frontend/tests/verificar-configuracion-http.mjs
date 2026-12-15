// #134 contra Django/PostgreSQL reales mediante la App completa (rutas,
// navegación, sesión y cliente HTTP de producción). Se ejecuta desde
// verificar-integracion.mjs, después del resto de recorridos: no toca stock,
// ventas ni los conteos que concilia tools/verificar_postgres.py.
import assert from 'node:assert/strict'
import { act } from 'react'

export async function verificarConfiguracionHttp({ load, inAct, until, go, change, login, logout, fail, requests, holdNext, recargar, shop, hardware }) {
  const config = await load('features/configuracion/api.ts')
  const productos = await load('features/productos/api.ts')
  const categorias = await load('features/categorias/api.ts')
  const q = (s) => document.querySelector(s)
  const version = () => q('[data-campo="version"]')?.textContent
  const form = () => q('form[aria-label="Configuración de productos"]')
  const marcar = async (name) => { const el = q('[name="' + name + '"]'); assert.ok(el, name); await act(async () => el.click()) }
  const enviar = () => act(async () => { form().dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); form().dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })) })
  const navegacion = () => [...document.querySelectorAll('.workspace-sidebar nav a')].map((a) => a.textContent.trim())
  const ruta = (id) => '/negocios/' + id + '/configuracion/productos/'

  await login('integracion_admin')
  await change(document, 'negocio-activo', String(shop.id))
  assert.ok(navegacion().includes('Configuración'), 'administrador ve la entrada de navegación')
  const inicialTienda = await inAct(() => config.obtenerConfiguracionProductos(shop.id))
  const inicialFerreteria = await inAct(() => config.obtenerConfiguracionProductos(hardware.id))
  await go('/negocio/configuracion', () => version() === String(inicialTienda.version))
  assert.equal(q('[name="capacidad-imagenes"]').checked, inicialTienda.imagenes)
  assert.equal(q('[name="capacidad-lotes"]').checked, false)

  // Guardar desde la pantalla: un PATCH pese al doble envío, solo en este negocio.
  await marcar('capacidad-lotes'); await marcar('capacidad-vencimientos'); await marcar('unidad-g')
  await change(form(), 'dias_alerta_vencimiento', '45')
  let start = requests.length
  await enviar()
  await until(() => document.body.textContent.includes('Configuración guardada. Versión ' + (inicialTienda.version + 1)), 'guardado real de configuración')
  assert.equal(requests.slice(start).filter((r) => r.method === 'PATCH' && r.path.endsWith(ruta(shop.id))).length, 1)
  const guardada = await inAct(() => config.obtenerConfiguracionProductos(shop.id))
  assert.deepEqual([guardada.lotes, guardada.vencimientos, guardada.dias_alerta_vencimiento, guardada.unidades_habilitadas.includes('g')], [true, true, 45, true])
  assert.deepEqual(await inAct(() => config.obtenerConfiguracionProductos(hardware.id)), inicialFerreteria, 'otro negocio intacto')

  // Persistencia tras recargar la aplicación.
  await recargar()
  await change(document, 'negocio-activo', String(shop.id))
  await go('/negocio/configuracion', () => version() === String(guardada.version))
  assert.equal(q('[name="capacidad-lotes"]').checked, true); assert.equal(q('[name="unidad-g"]').checked, true)
  assert.equal(q('[name="dias_alerta_vencimiento"]').value, '45')
  assert.ok([...document.querySelectorAll('a')].some((a) => a.textContent === 'Ir a Existencias'), 'enlace a la transición, sin ejecutarla')
  assert.equal(requests.some((r) => r.path.includes('/transicion-lotes/')), false)

  // Desactivación incompatible: un producto nuevo con control de lotes (sin saldo ni movimientos).
  const categoria = (await inAct(() => categorias.listarCategorias(shop.id))).results[0]
  await inAct(() => productos.crearProducto(shop.id, { categoria_id: categoria.id, sku: 'CFG-LOTES', nombre: 'Producto con lotes F4-F3', unidad: 'kg', precio_venta: '1.00', control_lotes: true }))
  await marcar('capacidad-vencimientos'); await marcar('capacidad-lotes'); await marcar('capacidad-marcas')
  start = requests.length
  await enviar()
  await until(() => q('#capacidad-lotes-errores'), 'procedimiento de desactivación')
  assert.match(q('#capacidad-lotes-errores').textContent, /conserva control de lotes/)
  assert.equal(q('[name="capacidad-lotes"]').checked, false); assert.equal(q('[name="capacidad-marcas"]').checked, true)
  assert.equal(requests.slice(start).filter((r) => r.method === 'PATCH').length, 1)
  assert.equal((await inAct(() => config.obtenerConfiguracionProductos(shop.id))).version, guardada.version, '400 sin cambios parciales')

  // 409: otra sesión guarda antes; la pantalla recarga y no sobrescribe.
  await inAct(() => config.actualizarConfiguracionProductos(shop.id, { version_esperada: guardada.version, documentos: true }))
  await marcar('capacidad-lotes'); await marcar('capacidad-vencimientos')
  await enviar()
  await until(() => version() === String(guardada.version + 1) && document.body.textContent.includes('Otra persona guardó'), 'conflicto real')
  assert.equal(q('[name="capacidad-documentos"]').checked, true); assert.equal(q('[name="capacidad-marcas"]').checked, false)
  assert.equal((await inAct(() => config.obtenerConfiguracionProductos(shop.id))).marcas, false)

  // Cambio rápido de negocio: la lectura retenida de la tienda nunca se muestra en ferretería.
  await go('/negocio/movimientos', () => q('h1'))
  const retenida = holdNext((r) => r.path.endsWith(ruta(shop.id)) && r.method === 'GET')
  await go('/negocio/configuracion', () => true)
  await act(async () => { await retenida.received })
  await change(document, 'negocio-activo', String(hardware.id))
  await until(() => version() === String(inicialFerreteria.version), 'configuración de ferretería')
  await act(async () => retenida.release())
  await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
  assert.equal(version(), String(inicialFerreteria.version))
  assert.equal(q('[name="capacidad-lotes"]').checked, false); assert.equal(q('[name="capacidad-documentos"]').checked, false)
  await logout()

  // Cuenta con solo registrar_venta: lee la configuración para operar, no ve la pantalla ni puede modificar.
  await login('ventas_registro_http')
  assert.equal(navegacion().includes('Configuración'), false)
  const lectura = await inAct(() => config.obtenerConfiguracionProductos(shop.id))
  assert.equal(lectura.lotes, true)
  await go('/negocio/configuracion', () => document.body.textContent.includes('Acceso denegado'))
  await fail(() => config.actualizarConfiguracionProductos(shop.id, { version_esperada: lectura.version, marcas: true }), 'permission_denied', 403)
  assert.equal((await inAct(() => config.obtenerConfiguracionProductos(shop.id))).version, lectura.version)
  await fail(() => config.obtenerConfiguracionProductos(hardware.id), 'permission_denied', 403)
  await logout()
  console.log('OK #134 HTTP real: pantalla por negocio, PATCH único persistido tras recargar, otro negocio intacto, procedimiento 400 conservando entradas, 409 sin sobrescribir, cambio rápido de negocio y cuenta mínima sin modificar.')
}
