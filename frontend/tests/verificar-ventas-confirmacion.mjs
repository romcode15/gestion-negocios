import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from './helpers/vite.mjs'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
try {
  const load = (path) => server.ssrLoadModule('/src/' + path)
  const estado = await load('features/ventas/draft/state.ts')
  const operaciones = await load('features/ventas/draft/operaciones.ts')
  const lineas = await load('features/ventas/components/shared/erroresLinea.ts')
  const { agregarLinea, cambiarCantidadLinea, cambiarObservacionesDraft, draftVacio } = estado
  const { crearOperacionVenta, solicitudDesdeDraft } = operaciones
  const { erroresLineaVenta } = lineas

  const producto = (id, extra = {}) => ({
    id, negocio_id: 1, sku: 'SKU-' + id, nombre: 'Producto ' + id, unidad: 'unidad', precio_venta: '3.25', disponible: '10.000', ...extra,
  })
  let draft = draftVacio()
  draft = agregarLinea(draft, 1, producto(1, { unidad: 'kg' }), '1.500')
  draft = agregarLinea(draft, 1, producto(2), '2')
  draft = cambiarObservacionesDraft(draft, 'Venta de prueba')

  // --- Payload exacto ---
  const op = crearOperacionVenta()
  const payload = op.preparar(solicitudDesdeDraft(draft))
  const { clave_operacion, ...resto } = payload
  assert.ok(typeof clave_operacion === 'string' && clave_operacion.length > 0)
  assert.equal(resto.observaciones, 'Venta de prueba')
  assert.deepEqual(resto.detalles, [
    { producto_id: 1, cantidad: '1.500', precio_unitario_esperado: '3.25' },
    { producto_id: 2, cantidad: '2.000', precio_unitario_esperado: '3.25' },
  ])
  assert.ok(!('configuracion_version_esperada' in resto) || resto.configuracion_version_esperada == null)
  assert.ok(Object.isFrozen(payload) && Object.isFrozen(payload.detalles[0]), 'El payload queda congelado.')
  console.log('OK payload: multilÃ­nea exacto, cantidades y precios como cadena, congelado.')

  // --- Misma clave en el reintento, clave nueva al cambiar la entrada ---
  const reintento = op.preparar(solicitudDesdeDraft(draft))
  assert.equal(reintento, payload, 'Reintento: mismo objeto, no se reconstruye.')
  assert.equal(reintento.clave_operacion, clave_operacion)
  const cambiado = op.preparar(solicitudDesdeDraft(cambiarCantidadLinea(draft, 1, '2.000')))
  assert.notEqual(cambiado.clave_operacion, clave_operacion, 'Cambiar la entrada genera clave nueva.')
  const tras409 = crearOperacionVenta()
  const antes = tras409.preparar(solicitudDesdeDraft(draft)).clave_operacion
  tras409.nueva()
  assert.notEqual(tras409.preparar(solicitudDesdeDraft(draft)).clave_operacion, antes, 'Tras un 409, nueva() fuerza clave nueva.')
  console.log('OK claves: misma clave al reintentar, nueva al cambiar entrada o tras conflicto.')

  // --- Errores por Ã­ndice del snapshot ---
  const errores = {
    'detalles.0.cantidad': ['Stock insuficiente.'],
    'detalles.1.precio_unitario_esperado': ['Precio cambiado.'],
    observaciones: ['Demasiado largo.'],
  }
  assert.deepEqual(erroresLineaVenta(errores, draft, 1), { cantidad: ['Stock insuficiente.'] })
  assert.deepEqual(erroresLineaVenta(errores, draft, 2), { precio_unitario_esperado: ['Precio cambiado.'] })
  assert.deepEqual(erroresLineaVenta(errores, draft, 99), {})
  console.log('OK errores: detalles.N.campo llega a la fila correcta del snapshot.')

  // --- VerificaciÃ³n estructural de los componentes ---
  const leer = (ruta) => readFile(new URL('../src/features/ventas/components/nueva/' + ruta, import.meta.url), 'utf8')
  const confirmar = await leer('ConfirmarVenta.tsx')
  const resultado = await leer('ResultadoVenta.tsx')
  assert.match(confirmar, /registrarVenta\(/, 'Confirma mediante registrarVenta.')
  assert.match(confirmar, /onIniciarEnvio\(\)/, 'Bloqueo sÃ­ncrono antes de enviar.')
  assert.match(confirmar, /onTerminarEnvio\(exito\)|onTerminarEnvio\(true\)/, 'Termina el envÃ­o.')
  assert.match(confirmar, /terminar\(true\)/, 'Limpia el carrito al reconocer Ã©xito.')
  assert.match(confirmar, /operacion\.nueva\(\)/, 'Clave nueva tras conflicto.')
  assert.match(confirmar, /409/, 'Trata el 409 de precio.')
  assert.match(confirmar, /AbortController/, 'Aborta al cambiar de contexto.')
  assert.doesNotMatch(confirmar, /listarVentas|registrar_salida/, 'No consulta listar_ventas ni exige registrar_salida.')
  assert.doesNotMatch(confirmar, /localStorage|sessionStorage|parseFloat|Number\(/, 'Sin almacenamiento ni float.')
  assert.match(resultado, /venta\.id/)
  assert.match(resultado, /venta\.total/)
  assert.match(resultado, /anulada/, 'Muestra la venta anulada sin afirmar nueva confirmaciÃ³n.')
  console.log('OK estructura: registrarVenta, bloqueo, Ã©xito Ãºnico, 409, abort y resultado canÃ³nico.')
} finally {
  await server.close()
}
