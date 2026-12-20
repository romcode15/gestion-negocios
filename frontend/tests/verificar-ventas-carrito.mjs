import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from './helpers/vite.mjs'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
try {
  const load = (path) => server.ssrLoadModule('/src/' + path)
  const estado = await load('features/ventas/draft/state.ts')
  const decimales = await load('lib/decimales.ts')
  const { agregarLinea, cambiarCantidadLinea, revisarProductoLinea, cambiarObservacionesDraft, draftVacio, MAX_LINEAS_VENTA } = estado
  const { subtotalVenta, totalVenta } = decimales

  const producto = (id, extra = {}) => ({
    id, negocio_id: 1, sku: 'SKU-' + id, nombre: 'Producto ' + id, unidad: 'unidad', precio_venta: '3.25', disponible: '10.000', ...extra,
  })
  function lanza(action, code = 'validation_error') {
    let lanzado
    try { action() } catch (cause) { lanzado = cause }
    assert.ok(lanzado, 'Se esperaba el error ' + code)
    assert.equal(lanzado.code, code)
  }
  // Un error no deja cambios parciales: el borrador original queda igual.
  function sinCambios(draft, action) {
    const antes = structuredClone(draft)
    lanza(action)
    assert.deepEqual(draft, antes)
  }

  // --- Unidad, kg y litro ---
  assert.deepEqual(MAX_LINEAS_VENTA, 100)
  const unidad = agregarLinea(draftVacio(), 1, producto(1))
  assert.equal(unidad.lineas[0].cantidad, '1.000', 'AÃ±adir sin cantidad usa 1.')
  sinCambios(unidad, () => agregarLinea(unidad, 1, producto(2), '1.5'))
  const kg = agregarLinea(draftVacio(), 1, producto(1, { unidad: 'kg' }), '1.5')
  assert.equal(kg.lineas[0].cantidad, '1.500')
  const litro = agregarLinea(draftVacio(), 1, producto(1, { unidad: 'litro' }), '0.001')
  assert.equal(litro.lineas[0].cantidad, '0.001')
  assert.equal(typeof litro.lineas[0].cantidad, 'string')
  console.log('OK unidades: unidad entera, kg y litro hasta 3 decimales, cantidades como cadena.')

  // --- Cero, negativo, coma, exponente, precisiÃ³n y valores no cadena ---
  const invalidas = ['0', '0.000', '-1', '-0.5', '1,5', '1e3', '', 'abc', ' 1', '1.', '.5', '1.0005', 1, null]
  for (const cantidad of invalidas) {
    sinCambios(draftVacio(), () => agregarLinea(draftVacio(), 1, producto(1, { unidad: 'kg' }), cantidad))
    sinCambios(kg, () => cambiarCantidadLinea(kg, 1, cantidad))
  }
  console.log('OK cantidades invÃ¡lidas: cero, negativo, coma, exponente, precisiÃ³n y no-cadena se rechazan sin cambios.')

  // --- Cantidad muy grande ---
  const maxima = agregarLinea(draftVacio(), 1, producto(1, { unidad: 'kg' }), '99999999999.999')
  assert.equal(maxima.lineas[0].cantidad, '99999999999.999')
  sinCambios(draftVacio(), () => agregarLinea(draftVacio(), 1, producto(1, { unidad: 'kg' }), '100000000000'))
  sinCambios(maxima, () => agregarLinea(maxima, 1, producto(1, { unidad: 'kg' }), '0.001'))
  console.log('OK rango: el mÃ¡ximo entra, pasarse se rechaza, tambiÃ©n al sumar un duplicado.')

  // --- Productos repetidos: una fila, cantidades sumadas, precio conservado ---
  const base = agregarLinea(draftVacio(), 1, producto(1, { unidad: 'kg' }), '0.250')
  const repetido = agregarLinea(base, 1, producto(1, { unidad: 'kg', precio_venta: '9.99' }), '0.750')
  assert.equal(repetido.lineas.length, 1)
  assert.equal(repetido.lineas[0].cantidad, '1.000')
  assert.equal(repetido.lineas[0].precio_unitario_esperado, '3.25', 'Repetir no acepta un precio nuevo.')
  assert.equal(repetido.lineas[0].producto.precio_venta, '3.25')
  const cambioUnidad = agregarLinea(base, 1, producto(1, { unidad: 'unidad' }), '1')
  assert.equal(cambioUnidad.lineas[0].producto.unidad, 'kg', 'Repetir no cambia la unidad ya aceptada.')
  assert.deepEqual(base.lineas.map((l) => l.cantidad), ['0.250'], 'El borrador original no se muta.')
  console.log('OK duplicados: una fila por producto, suma exacta y precio/unidad conservados.')

  // --- MÃ¡ximo de 100 productos distintos ---
  let lleno = draftVacio()
  for (let id = 1; id <= MAX_LINEAS_VENTA; id++) lleno = agregarLinea(lleno, 1, producto(id))
  assert.equal(lleno.lineas.length, 100)
  sinCambios(lleno, () => agregarLinea(lleno, 1, producto(101)))
  const sumado = agregarLinea(lleno, 1, producto(1))
  assert.equal(sumado.lineas.length, 100)
  assert.equal(sumado.lineas[0].cantidad, '2.000', 'Con 100 lÃ­neas aÃºn se puede repetir uno existente.')
  console.log('OK lÃ­mite: 100 distintos, el 101 se rechaza y repetir sigue permitido.')

  // --- Productos y contexto invÃ¡lidos ---
  sinCambios(draftVacio(), () => agregarLinea(draftVacio(), 2, producto(1)))
  sinCambios(draftVacio(), () => agregarLinea(draftVacio(), 1, producto(1, { negocio_id: 2 })))
  const otroNegocio = agregarLinea(draftVacio(), 2, producto(1, { negocio_id: 2 }))
  assert.equal(otroNegocio.lineas.length, 1)
  assert.equal(unidad.lineas.length, 1, 'Un borrador no se mezcla con el de otro negocio.')
  for (const malo of [{ id: 0 }, { id: -1 }, { id: 1.5 }, { unidad: 'caja' }, { precio_venta: '3,25' },
    { precio_venta: 3.25 }, { precio_venta: '3.255' }, { disponible: 'x' }]) {
    sinCambios(draftVacio(), () => agregarLinea(draftVacio(), 1, producto(1, malo)))
  }
  console.log('OK contexto: producto de otro negocio, id, unidad y decimales invÃ¡lidos se rechazan.')

  // --- Editar cantidad ---
  const editado = cambiarCantidadLinea(kg, 1, '2.250')
  assert.equal(editado.lineas[0].cantidad, '2.250')
  assert.equal(kg.lineas[0].cantidad, '1.500')
  sinCambios(kg, () => cambiarCantidadLinea(kg, 99, '1'))
  console.log('OK ediciÃ³n: cantidad nueva, original intacto y lÃ­nea inexistente rechazada.')

  // --- RevisiÃ³n explÃ­cita de precio ---
  const revisado = revisarProductoLinea(kg, 1, producto(1, { unidad: 'kg', precio_venta: '4.00' }))
  assert.equal(revisado.lineas[0].precio_unitario_esperado, '4.00')
  assert.equal(revisado.lineas[0].cantidad, '1.500', 'La revisiÃ³n conserva la cantidad.')
  sinCambios(kg, () => revisarProductoLinea(kg, 1, producto(1, { unidad: 'unidad' })))
  sinCambios(kg, () => revisarProductoLinea(kg, 1, producto(99, { unidad: 'kg' })))
  console.log('OK revisiÃ³n: el precio se actualiza solo explÃ­citamente y no rompe la cantidad.')

  // --- Observaciones ---
  assert.equal(cambiarObservacionesDraft(draftVacio(), 'x'.repeat(500)).observaciones.length, 500)
  sinCambios(draftVacio(), () => cambiarObservacionesDraft(draftVacio(), 'x'.repeat(501)))
  sinCambios(draftVacio(), () => cambiarObservacionesDraft(draftVacio(), 5))
  console.log('OK observaciones: hasta 500 caracteres.')

  // --- Subtotales HALF_UP por lÃ­nea ---
  assert.equal(subtotalVenta('0.002', '3.25', 'kg'), '0.01')
  assert.equal(subtotalVenta('0.001', '5.00', 'kg'), '0.01', 'Medio centavo sube.')
  assert.equal(subtotalVenta('0.001', '4.99', 'kg'), '0.00', 'Menos de medio centavo baja.')
  assert.equal(subtotalVenta('2.500', '1.01', 'litro'), '2.53')
  assert.equal(subtotalVenta('1.500', '0.01', 'kg'), '0.02')
  assert.equal(subtotalVenta('0.333', '3.00', 'kg'), '1.00')
  assert.equal(subtotalVenta('3.000', '0.10', 'unidad'), '0.30')
  assert.equal(subtotalVenta('1.000', '10.00', 'unidad'), '10.00')
  lanza(() => subtotalVenta('1.500', '2.00', 'unidad'))
  lanza(() => subtotalVenta('0', '1.00'))
  lanza(() => subtotalVenta('-1', '1.00'))
  lanza(() => subtotalVenta('1,5', '1.00'))
  lanza(() => subtotalVenta('1', '1,00'))
  lanza(() => subtotalVenta('99999999999.999', '9999999999.99', 'kg'))
  console.log('OK subtotal: HALF_UP exacto, casos de medio centavo y entradas invÃ¡lidas.')

  // --- Total: suma de subtotales ya redondeados, sin float ---
  assert.equal(totalVenta([]), '0.00')
  assert.equal(totalVenta(['0.10', '0.20']), '0.30', 'Sin el error de 0.1 + 0.2 en float.')
  const medios = [1, 2, 3].map(() => subtotalVenta('0.001', '5.00', 'kg'))
  assert.deepEqual(medios, ['0.01', '0.01', '0.01'])
  assert.equal(totalVenta(medios), '0.03', 'Se redondea por lÃ­nea y luego se suma (no 0.015 total).')
  lanza(() => totalVenta(['1,00']))
  lanza(() => totalVenta(['999999999999.99', '999999999999.99']))
  console.log('OK total: suma exacta de subtotales redondeados y desbordes rechazados.')

  // --- Carrito completo desde el borrador ---
  let carrito = draftVacio()
  carrito = agregarLinea(carrito, 1, producto(1, { unidad: 'kg', precio_venta: '3.25' }), '0.002')
  carrito = agregarLinea(carrito, 1, producto(2, { unidad: 'unidad', precio_venta: '0.10' }), '3')
  carrito = agregarLinea(carrito, 1, producto(3, { unidad: 'litro', precio_venta: '1.01' }), '2.500')
  const subtotales = carrito.lineas.map((l) => subtotalVenta(l.cantidad, l.precio_unitario_esperado, l.producto.unidad))
  assert.deepEqual(subtotales, ['0.01', '0.30', '2.53'])
  assert.equal(totalVenta(subtotales), '2.84')
  assert.ok(carrito.lineas.every((l) => typeof l.cantidad === 'string' && typeof l.precio_unitario_esperado === 'string'))
  console.log('OK carrito: tres lÃ­neas mixtas con subtotales y total exactos.')

  // --- Borrador vacÃ­o y limpieza al cambiar contexto ---
  const vacioA = draftVacio()
  const vacioB = draftVacio()
  assert.deepEqual(vacioA, { lineas: [], observaciones: '', configuracion_version_esperada: null })
  assert.notEqual(vacioA, vacioB, 'Cada borrador vacÃ­o es un objeto nuevo.')
  const fuente = await readFile(new URL('../src/features/ventas/draft/VentaDraftProvider.tsx', import.meta.url), 'utf8')
  assert.match(fuente, /key=\{[^}]*usuario\.id[^}]*negocioId[^}]*revision[^}]*\}/,
    'El borrador debe reiniciarse al cambiar usuario, negocio o sesiÃ³n.')
  console.log('OK limpieza: el borrador se reinicia por usuario, negocio y sesiÃ³n (verificaciÃ³n estructural).')
} finally {
  await server.close()
}
