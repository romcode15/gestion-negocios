# API y seguridad

## Planes mensuales

GET/POST `/api/v1/negocios/{negocio_id}/suscripcion/` requiere administrador
general de la sede principal y `consultar_suscripcion` / `solicitar_suscripcion`
respectivamente. Los permisos no se delegan ni se heredan en sucursales. GET
devuelve planes y solicitud pendiente; POST recibe solo `{plan_id}` y devuelve
201. La solicitud no realiza cobros ni activa suscripciones. Una repetición del
mismo plan conserva su solicitud; elegir otro reemplaza la anterior con historial.
Se serializa bajo bloqueo y la base impone una pendiente por negocio.

El catálogo propuesto inicial es Básico USD 20, Pro USD 40 y Empresa USD 80 al
mes, con beneficios comerciales; no impone cuotas sobre funciones existentes.
Las migraciones aditivas preparan catálogo y permisos sin reiniciar el seeder.
Los listados ahora admiten `page_size` de 1 a 40, manteniendo el valor anterior
cuando se omite. El frontend solicita bloques de 40 y muestra 10 filas por página.

La [ampliación de sucursales #169](SUCURSALES.md) agrega GET/POST
`negocios/{negocio_id}/sucursales/`, metadatos de matriz en la sesión y el rol
Administrador de sucursal. Los permisos de gestión de sucursales son exclusivos
del administrador general y se excluyen de los permisos delegables.

## Contrato de fase 4 · Issue #120

La [especificación común](../fase4.md#contrato-técnico-b1--versión-1) fija las ampliaciones de configuración, catálogo, archivos privados, lotes y ventas. La [guía backend](fase4.md) describe modelos, firmas, migraciones, bloqueo y pruebas de la base #121. Las APIs nuevas se implementan después de esa base; Swagger refleja solo las vistas existentes.

Conservar rutas, permisos mínimos, sesiones/CSRF, errores y huellas F3. F4 separa cantidad operativa de venta y cantidad base, desglosa lotes dentro del movimiento ya vinculado y exige asignación verificada para una devolución histórica sin origen conocido. No cambiar esas reglas en un módulo sin actualizar el contrato compartido.

## Lotes por producto · Issue #128

`GET productos/{producto_id}/lotes/` y `GET productos/{producto_id}/lotes/{lote_id}/` bajo `/api/v1/negocios/{negocio_id}/`. Basta uno de `consultar_existencias`, `registrar_entrada`, `registrar_salida`, `ajustar_inventario` o `transicionar_lotes`.

Salida: `{id,negocio_id,producto_id,codigo,fecha_vencimiento,cantidad,version,estado,vendible}`. Filtros del listado: `search` (código), `estado=vigente|proximo|vencido|sin_fecha`, `con_stock=true|false`, `page`. Páginas de 2, orden por vencimiento (sin fecha al final) e ID. Producto o lote ajeno: 404. No hay alta ni edición directa de lotes.

## Movimientos y ajustes por lote · Issue #129

`POST movimientos/` y `POST ajustes/` conservan su cuerpo F2 y agregan campos opcionales: `presentacion_id` o `unidad_operacion`, `version_esperada`, `configuracion_version_esperada`, `unidad_esperada`, `factor_esperado` y `lotes` (cantidades siempre en unidad base). El ajuste no acepta presentación, unidad de operación ni factor.

Producto controlado: `version_esperada`, esperados y `lotes` son obligatorios; entrada `{lote_id|codigo+fecha_vencimiento, cantidad}`, salida `{lote_id, cantidad}`, ajuste `{lote_id|codigo+fecha_vencimiento, stock_objetivo}`. Producto básico: omitir `lotes` (lista no vacía: 400). Errores 400 con rutas `lotes.N.campo`; 409 si cambió la versión del saldo, la configuración, la unidad o el factor, o si la clave se reutiliza con otra solicitud.

La respuesta y `GET movimientos/` agregan `presentacion_id`, `presentacion_nombre`, `unidad_operacion`, `cantidad_operacion`, `factor_conversion` y `lotes`. Los movimientos anteriores devuelven los snapshots en `null` y `lotes` vacío.
## Consultas y opciones para operar y vender · Issue #127

Qué consulta cada acción con su permiso mínimo, sin pedir listados administrativos de otros módulos:

| Acción | Consultas | Permiso |
|---|---|---|
| Crear/editar producto | `configuracion/productos/`, `categorias/opciones/`, `marcas/opciones/`, `fabricantes/opciones/`, `categorias/{id}/atributos/opciones/` | `crear_producto` o `editar_producto` |
| Recibir, retirar o ajustar stock | `productos/opciones/` (búsqueda) y `productos/opciones/{producto_id}/` (datos para operar); `productos/{id}/presentaciones/opciones/` y `productos/{id}/lotes/` | `registrar_entrada`, `registrar_salida` o `ajustar_inventario` |
| Registrar venta | `ventas/productos/opciones/` y `ventas/productos/{id}/` (stock vendible, presentaciones, código y versión de configuración) | `registrar_venta` |

`GET productos/opciones/{producto_id}/` (nuevo) devuelve `ProductoOperacion`: `{id, negocio_id, sku, nombre, unidad, control_lotes, control_vencimiento, codigo_barras, configuracion_version, unidades_operacion, presentaciones, existencia}`. `unidades_operacion` son las unidades habilitadas de la misma dimensión que la base; `presentaciones` son las activas `{id, nombre, factor, codigo_barras}` (vacía con la capacidad apagada); `existencia` es `{cantidad, vendible, no_vendible, version}`, con `cantidad` física y `vendible` sin lotes vencidos. No incluye precios, atributos ni archivos. Producto o categoría inactivos, o de otro negocio → 404. Es informativo: el servicio de movimientos vuelve a validar todo y no se reserva stock.

Búsqueda: `search` de `productos/` y `productos/opciones/` acepta texto parcial de nombre/SKU o el código de barras exacto del producto o de una presentación activa, solo del negocio de la ruta (los códigos homónimos de otro negocio no aparecen). Se combina con los filtros F2/F4 (`categoria_id`, `activo`, `marca_id`, `fabricante_id`, `control_lotes`, `control_vencimiento`, `codigo_barras`); el orden es por `id` y la paginación no repite filas. `existencias/` conserva sus filtros F2: los de catálogo F4 se rechazan con 400.

Consultas acotadas: serializar todo el catálogo de un negocio del seeder (más de 50 productos) usa como máximo 6 consultas en productos, opciones de inventario, opciones de venta y presentaciones; `productos/opciones/{id}/` usa 6. Pruebas: `api/catalogo/productos/tests/test_consultas_b8.py`.

## Imágenes y documentos privados · Issue #126

Rutas bajo `/api/v1/negocios/{negocio_id}/productos/{producto_id}/archivos/`:

| Ruta | Métodos | Permisos |
|---|---|---|
| `archivos/` | GET, POST (multipart) | GET `listar_productos` o `editar_producto`; POST `editar_producto` + capacidad `imagenes` o `documentos` |
| `archivos/{archivo_id}/` | GET, PATCH | PATCH `editar_producto`, solo `activo` (baja lógica o reactivación) |
| `archivos/{archivo_id}/contenido/` | GET | `listar_productos` o `editar_producto`; un archivo dado de baja solo con `editar_producto` |

`ArchivoProducto`: `{id, negocio_id, producto_id, nombre_original, tipo, mime, tamano, sha256, activo, creado_en}`. Nunca expone la ruta interna ni una URL. Filtros del listado: `search`, `activo`, `page`.

Reglas:

- Imagen JPEG/PNG/WebP hasta 5 MiB; documento PDF hasta 10 MiB. Se comprueba el contenido real (firma, decodificación completa de la imagen, PDF legible, sin cifrado, JavaScript, acciones automáticas ni adjuntos). SVG/HTML, archivo vacío, extensión o MIME declarados que no coinciden y nombres con rutas → 400. Un cuerpo de más de ~10 MiB se rechaza por su longitud antes de leerlo.
- Máximo 5 archivos activos por tipo y producto. Reactivar respeta el cupo y la capacidad; descargar no depende de la capacidad.
- `clave_operacion` (UUID) hace la carga idempotente: repetir la misma carga (actor, producto, tipo, nombre y contenido) devuelve el registro original con 201 sin duplicar; la misma clave con otra carga → 409.
- Descarga como adjunto con el `Content-Type` validado, `X-Content-Type-Options: nosniff` y `Cache-Control: private, no-store`. Para vista previa en React: `fetch` con la sesión, `response.blob()` y `URL.createObjectURL` (revocarla al desmontar).
- Almacenamiento privado (`DJANGO_PRIVATE_MEDIA_ROOT`, por defecto `backend/private_media/`, excluido de Git): staging en `staging/`, contenidos con clave aleatoria en `objetos/{negocio_id}/`. Si la base falla después de mover el contenido, se borra solo cuando una conexión nueva confirma que nadie lo referencia; si el commit es incierto se conserva para la limpieza.
- Limpieza de huérfanos: `python manage.py limpiar_archivos_privados` solo inspecciona; `--confirmar` elimina archivos sin registro con más de 24 horas, únicamente dentro de `staging/` y `objetos/`, sin seguir enlaces.
- Dependencias nuevas en `requirements.txt`: `pillow` (decodificar imágenes) y `pypdf` (inspeccionar PDF). Después de actualizar `dev`: `.\.venv\Scripts\python.exe -m pip install -r requirements.txt`.

### Guía de carga multipart

El cliente JSON global no cambia: la carga usa `FormData` y el navegador fija el `Content-Type` con su `boundary` (no establecerlo a mano). Enviar la cookie de sesión y el encabezado `X-CSRFToken`.

```js
const datos = new FormData();
datos.append("archivo", archivoSeleccionado);          // File del <input type="file">
datos.append("tipo", "imagen");                       // o "documento"
datos.append("clave_operacion", crypto.randomUUID()); // reutilizarla si se reintenta la misma carga
await fetch(`/api/v1/negocios/${negocioId}/productos/${productoId}/archivos/`, {
  method: "POST", body: datos, credentials: "include", headers: { "X-CSRFToken": csrf },
});
```

En Swagger, el POST muestra un selector de archivo y los campos `tipo` y `clave_operacion`; la descarga del contenido ofrece el enlace para guardar el binario.

## Transición a lotes y vencimientos · Issue #130

`POST productos/{producto_id}/transicion-lotes/` (permiso `transicionar_lotes`) distribuye el saldo existente entre lotes sin aumentar el total: cuerpo con `version_esperada`, `configuracion_version_esperada`, `unidad_esperada`, `clave_operacion`, `motivo`, `control_vencimiento` y `lotes` (`{codigo,fecha_vencimiento,cantidad}`, suma igual a la existencia; `[]` si es cero). 201 con `{id,negocio_id,producto_id,usuario,motivo,clave_operacion,cantidad,version_anterior,version_posterior,control_vencimiento,lotes,creado_en}`, también al repetir la misma solicitud. 409 por versión, configuración o unidad distinta, clave incompatible o producto ya transicionado. `GET` de la misma ruta (`transicionar_lotes` o `consultar_existencias`): 200 o 404 si no existe.

`GET vencimientos/` (permiso `consultar_existencias`): lotes próximos y vencidos con saldo, del más urgente al menos; filtros `estado`, `producto_id`, `search`, `con_stock=false` y `page`. Usa el corte diario de `America/Guayaquil` y el umbral del negocio; `cantidad` es física y `vendible` descuenta lo vencido. `GET existencias/` y su detalle agregan `control_lotes`, `vendible` y `no_vendible`.

## Productos con atributos, presentaciones y códigos · Issue #125

Rutas nuevas bajo `/api/v1/negocios/{negocio_id}/` (todas con CSRF en escrituras y el envoltorio común de errores):

| Ruta | Métodos | Permisos |
|---|---|---|
| `categorias/{categoria_id}/atributos/` | GET, POST | GET `listar_categorias` o `editar_categoria`; POST `editar_categoria` + capacidad `atributos` |
| `categorias/{categoria_id}/atributos/opciones/` | GET | `crear_producto`, `editar_producto` o `editar_categoria`; vacía si la capacidad está apagada |
| `categorias/{categoria_id}/atributos/{atributo_id}/` | GET, PATCH | PATCH `editar_categoria`; código/tipo con valores → 409 |
| `productos/{producto_id}/presentaciones/` | GET, POST | GET `listar_productos` o `editar_producto`; POST `editar_producto` + capacidad `presentaciones` |
| `productos/{producto_id}/presentaciones/opciones/` | GET | `crear_producto`, `editar_producto`, `registrar_entrada`, `registrar_salida`, `ajustar_inventario` o `registrar_venta` |
| `productos/{producto_id}/presentaciones/{presentacion_id}/` | GET, PATCH | PATCH `editar_producto`; factor usado → 409 |

Producto (compatible con Fase 2): un alta básica sigue enviando solo `categoria_id`, `sku`, `nombre`, `unidad`, `precio_venta` (y opcionales de F2). Campos opcionales nuevos: `marca_id`, `fabricante_id`, `codigo_barras`, `atributos` (`[{atributo_id, valor}]`) y, solo al crear, `control_lotes`/`control_vencimiento`. La salida agrega `marca_*`, `fabricante_*`, controles, `codigo_barras`, `atributos`, `atributos_archivados` y `atributos_faltantes`; filtros nuevos `marca_id`, `fabricante_id`, `control_lotes`, `control_vencimiento` y `codigo_barras` (exacto, también de presentaciones). La lista usa 4 consultas fijas.

Reglas principales:

- Decimales siempre como cadena: factor 18/6 > 0, precios 12/2, atributo decimal 18/6 (admite negativos). Se rechaza precisión excesiva, números JSON y exponentes.
- Códigos de barras: texto de 1–100 que conserva ceros iniciales, único por negocio entre productos y presentaciones. `null` archiva la reserva; una reserva archivada nunca se reasigna a otro artículo.
- Atributos sin pérdida silenciosa: `valor: null` archiva; cambiar de categoría con valores activos exige `archivar_atributos_anteriores: true`; un obligatorio nuevo no invalida productos existentes y aparece en `atributos_faltantes`; desactivar una definición conserva sus valores.
- Unidad base: se rechaza cambiarla con movimientos o ventas, y debe estar habilitada en la configuración. Las presentaciones conservan su factor después de usarse.
- Orden de bloqueo: configuración (compartido) → producto (`FOR NO KEY UPDATE`) → existencia → categoría/presentación. Toda validación fallida revierte la transacción completa.

Servicios para B10/B3 (sin autorizar ni bloquear; los llama un servicio ya autorizado): `catalogo.consultas.resolver_operacion(producto, cantidad, configuracion=..., presentacion_id=None, unidad_operacion=None)` devuelve `cantidad_base`, `factor`, `presentacion` y `unidad_operacion` reutilizando `convertir_a_base`; `catalogo.consultas.buscar_por_codigo(negocio_id, codigo)` devuelve la reserva activa. `catalogo.codigos.asignar_codigo` centraliza las reservas.

## Ventas e integración backend · Issue #88

Las siete operaciones de fase 3 están implementadas. Prefijo
`/api/v1/negocios/{negocio_id}/`, sesión actual y CSRF en escrituras:

| Método y ruta relativa | Respuesta | Permiso |
|---|---|---|
| GET `ventas/productos/opciones/` | 200, página de VentaProductoOpcion | registrar_venta |
| GET `ventas/productos/{producto_id}/` | 200, VentaProductoOpcion | registrar_venta |
| POST `ventas/` | 201, VentaDetalle (también repetición) | registrar_venta |
| GET `ventas/` | 200, página de VentaResumen | listar_ventas |
| GET `ventas/{venta_id}/` | 200, VentaDetalle | Cualquiera de los tres permisos de ventas |
| POST `ventas/{venta_id}/anulacion/` | 200, VentaDetalle anulada (también repetición) | anular_venta |
| GET `ventas/{venta_id}/movimientos/` | 200, página de MovimientoVenta | Cualquiera de los tres permisos de ventas |

No hay PATCH/PUT/DELETE. No se exigen permisos manuales de inventario ni lectura
de catálogo para usar estas operaciones. Páginas de dos registros; filtros,
campos y escalas exactos en el [contrato común](../fase3.md). Las opciones incluyen
saldo cero, solo productos/categorías activos y no reservan inventario. Las
consultas históricas conservan snapshots incluso después de editar el catálogo.

Entradas separadas de las salidas, JSON estricto:

```json
{"clave_operacion":"b2467ef2-1b30-4a2d-bc3d-d8ffaf393e82","observaciones":"Opcional","detalles":[{"producto_id":12,"cantidad":"1.250","precio_unitario_esperado":"2.50"}]}
```

```json
{"clave_operacion":"26bc1757-7a2a-4503-8951-1a35207cc680","motivo":"Error de registro"}
```

UUID textual canónico con guiones (mayúsculas admitidas); no números ni UUID
sin guiones. Cantidades y precios son strings decimales, sin redondear entradas.
Precio final, vendedor, fechas, subtotales y total los resuelve el servidor.
Errores por línea planos: `errors["detalles.0.cantidad"]` es `string[]`.

Venta/anulación guardan todas sus líneas, movimientos y vínculos en una
transacción. Salida por línea y entrada compensatoria al anular; cada movimiento
tiene UUID independiente. Misma clave, actor y contenido normalizado recuperan
la operación; distinto actor/contenido produce 409 `conflict` con `errors:{}`.
Los espacios de claves son independientes por negocio y por registro/anulación.
Un precio esperado desactualizado o nueva anulación de una venta ya anulada
también producen 409. No reintentar POST automáticamente; conservar clave y
cuerpo para reintento manual si el resultado es incierto.

Imports internos disponibles:

```python
from ventas.services.confirmacion import confirmar_venta
from ventas.services.anulacion import anular_venta

venta = confirmar_venta(contexto, detalles=lineas, clave_operacion=clave, observaciones="")
venta = anular_venta(contexto, venta_id, clave_operacion=otra_clave, motivo="Corrección")
```

Los servicios revalidan acceso persistido antes/después de esperas; no importar
factories de pruebas en código de producción. Confirmación bloquea existencias
por producto ascendente; anulación bloquea primero Venta y luego existencias.
No añadir bloqueos en orden inverso. La colisión única de anulación se concilia
tras rollback del savepoint tanto para `IntegrityError` como para la validación
previa de Django, conservando otros errores.

Evidencia reproducible de B3: `tests/integration/test_fase3.py` (flujo completo,
permisos, errores, rollback, conciliación y carreras HTTP) y
`api/common/test_schema.py` (siete operaciones, solicitudes/respuestas, filtros,
decimales y errores). Se conserva B9 en `test_concurrencia_ventas.py` y las
regresiones de fases 1/2. Comandos y preparación en [README](README.md);
dependencias integradas y límites del cierre en [guía backend](fase3.md#9-cierre-backend--b3-88).
Henry/F3 (#97) integró los formularios de ventas por HTTP mediante PR #115.
`--integracion-frontend` ejecuta también `frontend/tests/verificar-ventas-integracion.mjs`
y concilia ventas/anulaciones, snapshots, saldos, versiones y vínculos desde
otro proceso PostgreSQL. Registro de revisión posterior y navegador:
[componentes frontend](../frontend/COMPONENTES.md#revisión-integrada-de-fase-3-116).

## Servicio de confirmación · Issue #81

`ventas.services.confirmacion.confirmar_venta(contexto, *, detalles,
clave_operacion, observaciones="")` registra la venta multilínea, snapshots,
salidas, versiones y vínculos de manera atómica. Requiere `registrar_venta` y
conserva idempotencia con clave/actor/entrada normalizada. Un precio diferente
del esperado o una clave reutilizada para otra solicitud produce 409 `conflict`;
las validaciones por línea conservan claves planas como `detalles.0.cantidad`.

Este es un servicio interno utilizado por POST ventas/ de B5, con la salida
compartida y 201 para creación o repetición. B7 utiliza las utilidades comunes
para su anulación. Firmas, orden de bloqueos,
pruebas y reglas de integración: [guía backend](fase3.md#5-servicio-de-confirmación--b2-81).

## Base de ventas · Issue #80

B1 prepara modelos, permisos, [serializers de salida](api/ventas/serializers.py),
fixtures y composición de URLs completada por B4–B8. El
[contrato común de fase 3](../fase3.md) fija las siete operaciones implementadas
y sus permisos; Swagger documenta las vistas reales.

La [guía backend](fase3.md) documenta primitivas, huellas, importaciones, fixtures,
orden de bloqueos y propiedad por módulo. El servicio público de movimientos de
fase 2 conserva sus permisos, firma, reintentos y errores; reutiliza las nuevas
primitivas internas sin conceder acceso manual a quien solo puede vender/anular.

GET y POST de `ventas/` comparten una vista de colección: B5 compone el mixin
preparado para B6. No registrar dos vistas con la misma ruta esperando que Django
resuelva por método. Cada módulo documenta su implementación y actualiza el
comparador de rutas coordinando con Romel.

## Integración y cierre backend · Issue #48

Las APIs de categorías, productos, existencias, movimientos y ajustes están integradas. El [contrato común de fase 2](../fase2.md) sigue siendo la referencia de campos, filtros, permisos y reglas. Las verificaciones del cierre se encuentran en:

| Verificación | Archivo | Qué demuestra |
|---|---|---|
| Flujo entre módulos por API | `tests/integration/test_fase2.py` | Arranque de plataforma, negocio/catálogo, existencia cero, movimientos y auditoría con sesiones y CSRF. |
| Acceso y errores | El mismo archivo | Cuenta compartida con permisos distintos por negocio, ausencia de acceso implícito de plataforma, inactivos, tenant ajeno y rechazo sin cambios parciales. |
| Peticiones concurrentes | El mismo archivo | Entradas acumuladas, salidas sin sobregiro, ajustes con versión, reintentos simultáneos y colisión de clave entre productos con rollback del perdedor. |
| Contrato público | `api/common/test_schema.py` | Rutas/métodos, inputs obligatorios y opcionales, respuestas, opciones, paginación, decimales string y conflictos 409. |
| Formularios conectados | `frontend/tests/verificar-integracion.mjs` | React con HTTP real hacia Django/PostgreSQL; complementa el cierre backend. |

Las pruebas de concurrencia llaman los endpoints completos y registran los PID de PostgreSQL dentro de cada transacción. Las barreras sincronizan puntos de la ejecución para reproducir las carreras; no sustituyen autenticación, consultas, bloqueo ni persistencia. La prueba de fallo de guardado inyecta una excepción después de modificar el saldo para demostrar que la petición revierte saldo, versión e historial, sin convertir fallos inesperados en validaciones.

La edición de categoría vuelve a resolver la autorización después de esperar el bloqueo, igual que las otras escrituras sensibles. La paginación admite páginas numéricas, no el alias interno `last` de DRF.

Ejecutar desde backend `tools/verificar_postgres.py` para la suite completa, o añadir `tests.integration.test_fase2` para una verificación acotada. Ambas opciones preparan PostgreSQL temporal, aplican migraciones y comprueban que no falten migraciones; no utilizan la base habitual del `.env`. Instalación, actualización y comandos completos: [README](README.md).

Para pruebas independientes de un módulo, importar `crear_producto_prueba` o `crear_dos_catalogos_prueba` desde `tests.support.fase2`; `crear_movimiento_prueba` prepara saldos e historial coherentes para pruebas de lectura. La [guía backend](fase2.md) describe estos helpers y los servicios comunes. El cierre B3 usa su escenario `EscenarioAPI` para recorrer las APIs ya integradas; no convertir ese escenario en una dependencia de los módulos ni usar las fábricas para escribir datos de producción.

## Existencias · Issue #44

La consulta de fase 2 está implementada bajo `/api/v1/negocios/{negocio_id}/existencias/`:

- GET de la lista requiere `consultar_existencias`; acepta `search`, `categoria_id`, `activo`, `bajo_minimo` y `page` según [el contrato común](../fase2.md). Incluye productos inactivos por defecto y ordena por `producto_id` con páginas de dos registros.
- GET `/{producto_id}/` requiere `consultar_existencias` o `ajustar_inventario`. El ID es el del producto, aunque sea distinto del ID de la existencia. Ajustar por sí solo no concede el listado.
- La respuesta incluye el resumen del producto/categoría, cantidades como cadenas, el mínimo actual, `bajo_minimo` calculado con comparación estricta y la versión. No requiere permisos de listados de catálogo.
- No hay escrituras de saldo en estas rutas. Entradas, salidas y ajustes siguen utilizando el servicio transaccional común. Consultar no modifica cantidad, versión ni historial.

Las pruebas de `api/inventario/stock/tests/test_stock.py` cubren permisos mínimos, tenant, inactivos, filtros, orden, detalle por producto, ausencia de N+1 y OpenAPI. `tools/verificar_postgres.py --integracion-frontend` comprueba además los formularios React de catálogo e inventario contra HTTP real, incluidos conflicto de ajuste y reintento sin duplicar.

La fase 1 incluye autenticación, usuarios y negocios de plataforma, roles, permisos y membresías. Las rutas están implementadas y comparten las reglas de sesión, autorización, errores y paginación descritas aquí. El contrato completo se mantiene en [Fase1.md](Fase1.md) y se puede explorar desde Swagger.

## Roles y membresías

- `GET /negocios/{negocio_id}/roles/` requiere `listar_roles`.
- `POST /negocios/{negocio_id}/roles/` y `GET /negocios/{negocio_id}/permisos/` requieren `crear_rol`, independientemente de `listar_roles`.
- `GET /negocios/{negocio_id}/roles/asignables/` requiere `crear_membresia` **o** `asignar_rol`. Devuelve `Rol` paginado, solo del negocio activo y con permisos incluidos en los del actor; incluye roles vacíos. No da acceso al listado general ni al catálogo de permisos. El selector de membresías consume esta consulta.
- `GET /negocios/{negocio_id}/membresias/` requiere `listar_membresias`; `POST` requiere `crear_membresia`. El alta recibe `{ username, rol_id, password? }` y devuelve `201` con `{ id, usuario, negocio_id, rol_id, activo }`.
- `PATCH /negocios/{negocio_id}/membresias/{membresia_id}/` requiere `asignar_rol` y devuelve la membresía actualizada. La escritura vuelve a comprobar delegación y conservación del último Administrador de negocio activo bajo bloqueo.

Todas estas rutas usan el prefijo `/api/v1`, sesión y contexto autorizado. Las escrituras requieren CSRF. Consultar una opción asignable no garantiza que una escritura posterior siga autorizada: el servidor valida el estado actual al guardar.

## Autenticación

Todas las rutas comienzan con `/api/v1` y terminan en `/`. Las respuestas son JSON, salvo los éxitos 204, que tienen cuerpo vacío. No se utiliza JWT ni autenticación Basic.

| Método y ruta | Entrada | Resultado |
|---|---|---|
| GET /auth/csrf/ | Sin cuerpo; pública | 204 y cookie csrftoken. |
| POST /auth/login/ | username, password; CSRF obligatorio | 200 con Sesion y sesión de Django. |
| GET /auth/me/ | Cookie de sesión | 200 con Sesion actualizada. |
| POST /auth/logout/ | Cookie de sesión y CSRF | 204; invalida la sesión. |

Sesion contiene exclusivamente usuario `{ id, username, is_active }`, permisos_globales como códigos y negocios `{ id, nombre, rol_id, permisos }`. Solo incluye negocios activos y membresías activas. Los permisos se consultan de nuevo en cada solicitud, no se copian permanentemente dentro de la sesión. Contraseñas, hashes, flags administrativos de Django y cookies no forman parte del cuerpo de respuesta.

Para el cliente:

1. Obtener `/auth/csrf/` y leer csrftoken de las cookies.
2. Enviar login con JSON y X-CSRFToken. Incluir las cookies en las solicitudes.
3. Leer nuevamente csrftoken después del login: Django rota el token. No reutilizar el anterior para logout o escrituras.
4. Recuperar la sesión mediante `/auth/me/` al cargar la aplicación.
5. Ante csrf_failed, obtener el token y permitir repetir el envío manualmente; no repetir automáticamente una mutación.

El login comprueba CSRF incluso sin sesión mediante csrf_protect. El resto de las escrituras autenticadas reutiliza AutenticacionSesion, que ejecuta la comprobación de Django con un error estable. Las respuestas de autenticación incluyen Cache-Control para impedir almacenar la sesión en cachés.

### Desarrollo con Vite

Usar el proxy `/api` que ya configura frontend/vite.config.ts, conservando el host de origen (`changeOrigin: false`). Abrir React siempre con el mismo hostname, por ejemplo localhost, y llamar la API por rutas relativas. No alternar localhost y 127.0.0.1 para manejar las cookies.

Cuando Origin y el host reenviado coinciden, no se necesita una excepción CSRF para Vite. No desactivar CSRF ni añadir orígenes arbitrarios para resolver fallos. El despliegue requiere su propia configuración de hosts, HTTPS y cookies; esta entrega no cambia esos ajustes.

## Errores

Formato común: `{ code, detail, errors }`. errors es un objeto con listas de mensajes por campo, o `{}` para errores generales.

| HTTP | Código | Tratamiento |
|---|---|---|
| 400 | validation_error | Revisar campos; JSON inválido también devuelve este código. |
| 400 | invalid_credentials | Mensaje único para usuario inexistente, contraseña incorrecta o cuenta inactiva. |
| 403 | not_authenticated | Falta una sesión válida; volver al login. |
| 403 | permission_denied | Falta permiso o acceso al contexto del negocio. |
| 403 | csrf_failed | Obtener token y permitir reenvío manual. |
| 404 | not_found | Recurso ausente dentro del contexto autorizado, página o URL API inexistentes. |
| 409 | conflict | Precio/versión desactualizados, clave reutilizada para otra solicitud o venta ya anulada. Revisar la operación antes de volver a confirmar. |

Otros errores estándar de DRF, como method_not_allowed (405) o unsupported_media_type (415), también conservan el mismo envoltorio. Django ValidationError y DRF ValidationError se normalizan; errores anidados usan rutas de campo con puntos. Las excepciones inesperadas siguen siendo errores internos y no se disfrazan como validaciones.

Imports: `api.common.errors.manejar_excepcion`, `api.common.exceptions.CsrfFailed` y `InvalidCredentials`. Los fallos CSRF del middleware y de DRF tienen el mismo código; los errores de administración Django conservan su comportamiento fuera de `/api/v1/`.

## Permisos y contexto de negocio

Por defecto las vistas DRF requieren una cuenta activa y sesión. Solo csrf/login declaran AllowAny explícitamente.

Para endpoints de plataforma:

```python
from api.common.permissions import TienePermisoGlobal

# Dentro de una vista genérica:
permission_classes = [TienePermisoGlobal]
permisos_por_metodo = {"GET": "listar_negocios", "POST": "crear_negocio"}
```

Para endpoints de negocio:

```python
from api.common.permissions import TienePermisoNegocio

# Dentro de una vista genérica cuya URL recibe negocio_id:
permission_classes = [TienePermisoNegocio]
permisos_por_metodo = {"GET": "listar_roles", "POST": "crear_rol"}
```

Una vista con una sola regla puede declarar permiso_requerido en vez del mapa. No omitir la regla para un método implementado; eso es un error de configuración. HEAD aplica el permiso de GET; OPTIONS parte del permiso de lectura o del primer método implementado y DRF filtra las acciones disponibles.

TienePermisoNegocio establece `self.contexto_negocio`, con negocio, membresia del actor y permisos. Comprueba usuario activo, negocio activo, membresía activa, rol perteneciente a ese negocio y permiso solicitado. No concede acceso por is_superuser ni por un rol global de plataforma.

Los listados deben filtrar su queryset por `self.contexto_negocio.negocio.pk`. En escrituras, asignar el negocio desde ese contexto, no desde un campo del cuerpo. Para detalles:

```python
from api.common.access import obtener_recurso_negocio

# Devuelve 404 si el ID no pertenece al negocio ya autorizado.
registro = obtener_recurso_negocio(contexto, MiModelo.objects.all(), pk=identificador)
```

El helper sirve para modelos con FK negocio, como Rol o Membresia. Nunca consultar primero el ID global y comprobar el tenant después. Un negocio inexistente, ajeno o inactivo responde 403 sin revelar su existencia; un recurso inexistente o ajeno dentro de un contexto autorizado responde 404.

Imports de consulta: `resolver_contexto_negocio(usuario, negocio_id, permiso=None)` y `permisos_globales(usuario)`. UsuarioSerializer en api/common/serializers.py es la representación reutilizable de la cuenta; no duplica ni modifica el modelo Usuario.

## Reglas de delegación y asignación

Reglas confirmadas por Romel para esta fase:

1. Solo se pueden delegar permisos de ámbito negocio que el actor posee en ese contexto.
2. Solo se pueden asignar roles del mismo negocio cuyos permisos estén incluidos en los del actor. Aplica tanto a nuevas membresías como a cambios de rol.
3. No se puede quitar el rol al último Administrador de negocio activo. Cuenta como administrador una membresía activa de una cuenta activa con el rol predefinido Administrador de negocio.

Para #7 y #8:

```python
from api.common.access import permisos_delegables, validar_permisos_delegables

queryset = permisos_delegables(contexto)  # La ruta requiere crear_rol.
ids = validar_permisos_delegables(contexto, permiso_ids)
```

El validador admite una lista vacía y rechaza IDs inexistentes, repetidos, globales o no delegables. El serializer debe validar primero que se recibe una lista de IDs numéricos.

Para el alta de membresías en #9, después de resolver y validar rol_id:

```python
from api.common.access import validar_asignacion_rol

validar_asignacion_rol(contexto, rol)
```

La ruta de alta exige crear_membresia; crear una cuenta dentro de ese flujo no exige crear_usuario de plataforma. Esta validación no sustituye el permiso de la operación ni guarda registros.

Para el cambio de rol de #10:

```python
from django.db import transaction
from api.common.role_policy import validar_cambio_rol

with transaction.atomic():
    actual = validar_cambio_rol(contexto, membresia, nuevo_rol)
    actual.rol = nuevo_rol
    actual.save(update_fields=["rol"])
```

El helper exige una transacción externa, bloquea la fila Negocio hasta el commit, consulta de nuevo la membresía y permisos actuales del actor con asignar_rol, comprueba el rol destino y protege al último administrador. Devuelve la membresía actualizada desde la base, sin guardar el nuevo rol.

**El guardado debe permanecer dentro de la misma transacción y usar la membresía devuelta.** Dos cambios concurrentes de este negocio se serializan; no pueden degradar simultáneamente a los dos últimos administradores. Todos los futuros servicios de cambio de rol deben utilizar este helper, no duplicar una comprobación de conteo sin bloqueo.

El alcance es cambio de rol; la fase no agrega operaciones de desactivación, borrado o edición de permisos de roles. Esas futuras operaciones deberán preservar también las invariantes que les correspondan.

## Paginación

PaginacionPagina en api/common/pagination.py se configura por defecto para vistas genéricas de listado: tamaño fijo **2**, orden ascendente por id, parámetro page y respuesta count/next/previous/results. Coincide con el tamaño de la simulación actual. Una página inexistente devuelve 404 not_found. Los enlaces reales son HTTP; el cliente puede seguir usando el parámetro page de sus funciones tipadas.

## Rutas y pruebas

config/urls.py incluye api/urls.py bajo api/v1/. Cada equipo modifica solo su urls.py interno. La base incluye roles y membresias bajo el mismo prefijo de negocio sin que una lista vacía impida resolver las rutas del otro módulo.

Las rutas de tests/support/api_urls.py existen solo mediante override_settings durante pruebas. No están expuestas en la aplicación.

Pruebas nuevas: api/auth/tests/test_session.py y api/common/test_security.py. Reutilizan las fábricas de #4 y tests/support/api.py, sin llamar endpoints de #6 a #10. La comprobación de concurrencia usa conexiones independientes y PostgreSQL real.

Desde backend:

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py
```

El script aplica las migraciones desde cero, verifica check y ausencia de migraciones pendientes y ejecuta toda la suite, sin modificar la base habitual. Con `--integracion-frontend` ejecuta también los formularios React con DOM y HTTP real mediante el proxy de Vite. La revisión visual en navegador se realiza en modo HTTP según el README frontend.

## API de plataforma · Issue #6

| Método y ruta bajo /api/v1 | Permiso global | Entrada | Respuesta |
|---|---|---|---|
| GET /plataforma/usuarios/ | listar_usuarios | page opcional | 200, Pagina de Usuario. |
| POST /plataforma/usuarios/ | crear_usuario | username, password | 201, Usuario. |
| GET /plataforma/negocios/ | listar_negocios | page opcional | 200, Pagina de Negocio. |
| POST /plataforma/negocios/ | crear_negocio | nombre, tipo, administrador_id | 201, Negocio. |

Usuario contiene id, username e is_active. Negocio contiene id, nombre, tipo y activo. Las listas mantienen el orden por id y páginas de dos registros. Los listados de plataforma incluyen registros activos e inactivos; la selección de administrador debe usar únicamente cuentas activas.

Las vistas ListCreateAPIView reutilizan TienePermisoGlobal y la base de sesiones/CSRF. El permiso de alta no requiere el de listado ni viceversa. El administrador de un negocio no obtiene por ello acceso a plataforma. Las rutas no incluyen detalle, edición ni eliminación.

### Creación de cuentas

El serializer declara username y password como entrada; password es write_only. La respuesta reutiliza UsuarioSerializer y nunca contiene contraseña ni hash.

El servicio crear_usuario valida los campos del modelo y normaliza username con Django. Aplica validate_password usando la cuenta candidata para comprobar también similitud con username, y guarda mediante create_user. No concede is_staff/is_superuser ni asignaciones globales o membresías.

Los errores se devuelven por username o password con validation_error. La restricción única resuelve también altas concurrentes: el error de duplicado se consulta después de salir del savepoint. Un IntegrityError inesperado no se convierte silenciosamente en un duplicado.

### Alta de negocio

Ejemplo de cuerpo (sustituir el ID por una cuenta activa existente):

```json
{ "nombre": "Tienda Central", "tipo": "tienda", "administrador_id": 12 }
```

nombre y tipo son textos requeridos, con máximos de 150 y 100 caracteres. administrador_id es numérico y debe identificar una cuenta activa existente. El alta no crea una cuenta ni cambia sus credenciales.

El serializer valida los campos. El servicio crear_negocio vuelve a comprobar y bloquea la cuenta administradora dentro de transaction.atomic(), y guarda:

1. El nuevo Negocio activo.
2. Su rol predefinido Administrador de negocio con el catálogo vigente de permisos de negocio, mediante `preparar_administrador_negocio`.
3. La Membresia activa entre esa cuenta, ese negocio y ese rol.

Si falla cualquiera de estos pasos, se revierte la operación completa, incluidas las asociaciones y los permisos de catálogo creados dentro de ella. El administrador inicial no recibe permisos de plataforma. La siguiente consulta auth/me refleja su membresía y permisos sin copiar datos obsoletos a la sesión.

Las entradas de alta solo controlan sus campos declarados: no pueden configurar IDs, flags administrativos, el estado inicial ni roles arbitrarios mediante campos adicionales.

### Archivos e imports para el equipo

- api/plataforma/views.py: UsuariosView y NegociosView.
- api/plataforma/serializers.py: entradas de creación y representación NegocioSerializer; UsuarioSerializer procede de api/common/.
- api/plataforma/services.py: crear_usuario(username, password) y crear_negocio(nombre, tipo, administrador_id). Los servicios son internos: las vistas comprueban los permisos antes de llamarlos.
- api/plataforma/urls.py: únicamente usuarios/ y negocios/. No se modifica la composición raíz ni las URLs de los compañeros.

Para probar manualmente el flujo: preparar catálogo y cuenta de plataforma según MODELOS.md, obtener CSRF, iniciar sesión, crear o elegir una cuenta activa, crear una tienda y una ferretería con esa cuenta como administrador, y consultar sus listados. Después iniciar otra sesión con las credenciales del administrador y comprobar sus dos negocios y permisos en auth/me. Cambiar de cuenta requiere volver a leer el token rotado tras cada login.

Para pruebas automatizadas independientes, Sebastián y Diego usan crear_contexto_negocio o crear_dos_negocios de tests/support/factories.py. Esas fábricas preparan modelos directamente en la base de pruebas y no dependen de estos endpoints ni de los de otro compañero.

La suite en api/plataforma/tests/test_platform.py verifica creación, lectura paginada, permisos independientes, validación de campos, CSRF, ausencia de hashes, inicialización de dos negocios, revalidación del administrador y rollback. Comprueba además un duplicado concurrente con conexiones reales separadas. La prueba `frontend/tests/verificar-integracion.mjs` usa los formularios React contra Django y PostgreSQL temporales mediante la opción `--integracion-frontend` del verificador.
