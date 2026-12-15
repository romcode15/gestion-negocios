# Ventas con presentaciones y lotes · Issue #122

Esta entrega amplía los servicios y rutas de ventas de fase 3. El
[contrato común F4](../fase4.md#venta-snapshots-y-devolución) define
los campos; Swagger en `/api/docs/` documenta las rutas implementadas.
Se usan Django y PostgreSQL reales, sesión y CSRF.

## Preparación

1. Actualizar la rama e instalar `requirements.txt` dentro del entorno virtual.
2. Ejecutar `manage.py migrate`. Este issue no agrega migraciones nuevas.
3. Preparar los [datos de desarrollo](SEED_DESARROLLO.md) y consultar sus IDs;
   el conjunto v1 mantiene sus 200 productos y 40 ventas originales.
4. Para un escenario ampliado, habilitar lotes, vencimientos y presentaciones
   con la API de configuración, usando `version_esperada` actual.
5. Crear un producto con las capacidades necesarias y su presentación. Registrar
   entradas con cantidades por lote mediante la API de inventario. Si el producto
   ya tenía stock, identificar primero sus lotes mediante `transicion-lotes/`.

El seeder de #131 ya publica `--ampliar-fase4`, con 80 lotes y nueve ventas nuevas
(tres anuladas). Las pruebas aisladas de ventas no requieren esa carga. El
[cierre backend](CIERRE_FASE4.md) también verifica su consumo por HTTP y la
conciliación, sin modificar la base personal.

## Confirmar y consultar

Todas las rutas siguientes parten de `/api/v1/negocios/{negocio_id}/`.

| Operación | Ruta | Permiso mínimo |
|---|---|---|
| Buscar productos y códigos de barras | `GET ventas/productos/opciones/?search=...` | `registrar_venta` |
| Actualizar una opción antes de vender | `GET ventas/productos/{producto_id}/` | `registrar_venta` |
| Confirmar o repetir la misma solicitud | `POST ventas/` | `registrar_venta` |
| Listar ventas | `GET ventas/` | `listar_ventas` |
| Leer una venta o sus movimientos | `GET ventas/{venta_id}/` y `GET ventas/{venta_id}/movimientos/` | Cualquiera de los tres permisos de ventas |
| Identificar lotes para devolución histórica | `GET ventas/{venta_id}/lotes-devolucion/opciones/?detalle_id=...` | `anular_venta` |
| Anular o repetir la misma anulación | `POST ventas/{venta_id}/anulacion/` | `anular_venta` |

Las opciones incluyen `configuracion_version`, `control_lotes`,
`control_vencimiento`, `codigo_barras`, `presentaciones` y `disponible`.
En productos con lotes, `disponible` es stock **vendible**: excluye vencidos y
lotes sin fecha cuando el producto la exige. En los demás es la existencia total.
Los códigos conservan ceros iniciales; las capacidades apagadas ocultan sus opciones.

El cliente F4 envía `configuracion_version_esperada` y conserva el precio, unidad
y factor que revisó el operador. Una presentación exige `presentacion_id`,
`unidad_esperada` base y `factor_esperado`. Los decimales se envían como texto.
La API valida esos valores y decide la distribución FEFO; el carrito no envía lotes.
Ver los [ejemplos JSON del contrato](../fase4.md#ejemplos-json-normativos).

Por ejemplo, dos cajas de 12 a 30.00 generan cantidad operativa `2.000`,
cantidad base `24.000` y subtotal `60.00`. Se crea **un movimiento de salida**
por detalle, con varias asignaciones si se necesitan distintos lotes. FEFO
descuenta primero la fecha más próxima; después los lotes sin fecha permitidos,
y usa ID ascendente para empates. La fecha de vencimiento es vendible hasta ese
día inclusive, con corte de calendario en `America/Guayaquil`.

El detalle expone `cantidad_base`, `factor_conversion`, `presentacion_id`,
`presentacion_nombre`, `origen_stock` y `lotes`. Las asignaciones muestran su
ID, lote, código, vencimiento y cantidad base positiva. Nombre, precio, factor
y cantidades quedan guardados como evidencia de la operación.

## Anulación y ventas anteriores

Una anulación total devuelve las cantidades base a **los mismos lotes de salida**,
aunque ya estén vencidos o el producto/presentación estén inactivos. La entrada
compensatoria referencia cada asignación mediante `origen_asignacion_id`.
Se conserva un movimiento y un vínculo por detalle y operación.

Los detalles antiguos mantienen sus columnas nuevas en null y sus huellas v1;
la lectura presenta cantidad base igual a cantidad, factor 1 y `sin_lotes`.
Si después se habilitaron lotes en ese producto, la venta indica los IDs pendientes
en `requiere_asignacion_historica`:

1. Consultar las opciones de devolución usando cada `detalle_id` requerido.
   Solo aparecen lotes de su producto y negocio, incluidos vacíos o vencidos,
   sin cantidades ni saldos.
2. Identificar físicamente los lotes a devolver. Enviar `asignaciones_historicas`
   con cada detalle requerido y su lista `lotes`. Cada fila usa `lote_id,cantidad`
   o `codigo,fecha_vencimiento,cantidad` para un lote físico nuevo.
3. La suma por detalle debe coincidir exactamente con la cantidad base vendida.
   Se rechazan omisiones, extras y lotes ajenos. Cuando el producto exige
   vencimiento, un lote nuevo debe incluirlo.
4. La devolución queda marcada `devolucion_historica: true`. La venta original
   no se reescribe. Sin identificación verificable, no se puede anular.

## Conflictos, reintentos y garantías

- Un cambio en configuración, unidad, factor o precio esperado responde 409.
  Revisar la opción con el operador antes de preparar una solicitud nueva.
- Cantidad inválida, conversión inexacta o stock vendible insuficiente responde
  400 con errores por campo, por ejemplo `detalles.0.cantidad`.
- Ante respuesta perdida, conservar la misma clave y el mismo contenido.
  Confirmación responde 201 y anulación 200 también al repetir. Las huellas F4
  normalizan decimales y orden; no incluyen la distribución FEFO calculada.
- Cada reintento vuelve a exigir el permiso actual. Cambiar contenido o actor
  con una clave usada responde 409. Dos anulaciones con claves distintas no
  devuelven dos veces el stock.
- Configuración, productos y existencias se bloquean en el orden acordado.
  Venta, movimientos, saldos, versiones y asignaciones confirman o revierten juntos.

## Comprobación reproducible

Desde `backend`, con el entorno virtual y PostgreSQL instalados:

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py ventas.tests api.ventas api.common.test_schema
.\.venv\Scripts\python.exe tools/verificar_postgres.py --integracion-frontend --seed-desarrollo
.\.venv\Scripts\python.exe manage.py spectacular --validate --fail-on-warn
node tools/verificar_swagger.mjs
```

`ventas/tests/test_fase4.py` prueba servicios reales y HTTP/CSRF, FEFO,
presentaciones, snapshots, rollback, permisos e históricos. Los tests de
`test_fase4_concurrencia.py` usan conexiones PostgreSQL distintas para última
existencia, claves repetidas, orden inverso, doble anulación y salida manual.
La integración React comprueba la compatibilidad del flujo HTTP anterior;
la adaptación visual F4 pertenece a sus issues de frontend.
