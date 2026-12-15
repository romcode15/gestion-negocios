# Backend · Fase 4

## Estado y referencias

La base B2 (#121) implementa los modelos, migraciones y primitivas compartidas de esta guía sobre el contrato B1 (#120). Las entregas #124–#131 y #122 ya están integradas: configuración, catálogo y consultas ampliadas, archivos privados, inventario por lote, vencimientos, ventas y seeder ampliado. El [cierre backend B4 (#123)](CIERRE_FASE4.md) agrega el recorrido HTTP integral, auditoría independiente y ejecución reproducible; su integración y comprobación en `dev` habilitan #132. Swagger refleja las rutas implementadas. El [contrato común](../fase4.md#contrato-técnico-b1--versión-1) fija campos, rutas, JSON, permisos y errores; no duplicarlos o cambiarlos en una implementación individual.

Leer [README](README.md), [API](API.md), [modelo vigente](MODELOS.md), [seeder](SEED_DESARROLLO.md) y [flujo GitHub](../guiagithub.md). PR hacia `dev`; una rama por issue. La revisión/integración del contrato precede a la rama B2.

## Orden y propiedad

| Responsable | Cadena de issues | Módulos |
|---|---|---|
| Romel | #120 → #121; #122 después de #125/#130; #123 después de #127/#131 | Contrato, modelos/migraciones, permisos, configuración compartida, ventas y cierre. |
| Sebastián | #124 → #125 → #126 → #127 | API de configuración, catálogos, atributos/productos/presentaciones, archivos y consultas. |
| Diego | #128 → #129 → #130 → #131 | Lotes, movimientos/ajustes, transición/vencimientos, ampliación de inventario y concurrencia. |

#124 y #128 comienzan cuando #121 esté integrado y verificado. #129 también espera productos/presentaciones #125. #122 espera la transición/FEFO #130. El cierre #123 habilita el frontend. No modificar modelos o migraciones compartidas en paralelo: coordinar con Romel y agregar una migración nueva si hace falta.

## Modelos que prepara B2

Implementados en #121. Los modelos nuevos se reexportan desde `catalogo.models` e `inventario.models`; la validación de relaciones y snapshots funciona al guardar. Sumas globales, autorización de operaciones y APIs corresponden a los servicios de los siguientes issues.

Mantener `ModeloDeNegocio`, `ModeloValidado`, `PROTECT`, validación al guardar y modelos históricos inmutables existentes. No mover todos los modelos actuales a otra carpeta. Los modelos nuevos pueden definirse en módulos y reexportarse desde `models.py` si su tamaño lo justifica, conservando imports públicos y app labels.

| Modelo / app | Campos nuevos y restricciones principales |
|---|---|
| `ConfiguracionProductos` / catalogo | OneToOne negocio; version BigInteger ≥0; unidades_habilitadas JSON lista del catálogo cerrado; nueve booleanos del contrato; dias_alerta_vencimiento 0–365. Vencimientos implica lotes. |
| `Marca`, `Fabricante` / catalogo | negocio FK, nombre(150), activo. Índice único por negocio y nombre normalizado sin distinguir mayúsculas, incluye inactivos. |
| `AtributoCategoria` / catalogo | negocio, categoria FK, codigo(50), etiqueta(100), tipo(10), obligatorio, activo, opciones JSON tipadas. Código único por categoría; validar categoría del negocio. Tipo/código protegidos tras uso. |
| `ValorAtributo` / catalogo | negocio, producto, atributo; tipo y etiqueta de referencia; valor_texto(255), valor_decimal(18,6), valor_booleano nullable, valor_opcion(50), opcion_etiqueta(100); activo. Exactamente una columna de valor no null según tipo. Un valor por producto/atributo; archivar al cambiar categoría y conservar sus etiquetas de referencia. |
| `Presentacion` / catalogo | negocio, producto, nombre(100), factor(18,6)>0, precio_venta(12,2)≥0, activo. Nombre único normalizado por producto. Factor/producto protegidos tras uso en movimiento/venta. |
| `CodigoBarras` / catalogo | negocio, producto, presentacion nullable FK, codigo(100), activo. Unique negocio/codigo, una reserva activa por producto base y una por presentación. Validar que presentación corresponde a producto/negocio. No reutilizar reservas ajenas archivadas. |
| `ArchivoProducto` / catalogo | negocio, producto, archivo privado, nombre_original(150), tipo, mime, tamano, sha256(64), activo, usuario, clave_operacion, huella_solicitud(64), creado_en. Unique negocio/clave; no divulgar path. |
| `Producto` existente | marca y fabricante nullable FK; control_lotes=false, control_vencimiento=false. Expandir choices/constraint de unidad con g/ml/m/cm/mm/m2/m3. Preservar columnas, IDs y existencia. |
| `Lote` / inventario | negocio, producto, codigo(100), fecha_vencimiento nullable, creado_en. Unique negocio/producto/codigo; identidad/fecha inmutables. |
| `SaldoLote` / inventario | negocio, producto, lote OneToOne, cantidad(14,3)≥0, version BigInteger≥0. Relaciones del mismo negocio/producto. |
| `AsignacionMovimientoLote` / inventario | negocio, movimiento, lote, cantidad firmada(14,3)≠0, saldo_anterior/posterior(14,3)≥0, codigo/fecha snapshot; origen_asignacion nullable self-FK y devolucion_historica=false. Unique movimiento/lote. Delta concilia saldos; origen único cuando se devuelve una salida conocida. Inmutable. |
| `TransicionLotes` / inventario | negocio, producto OneToOne, usuario, motivo(255), cantidad(14,3)≥0, version_anterior/posterior, control_vencimiento, clave_operacion, huella(64), creado_en. Unique negocio/clave; posterior=anterior+1. Inmutable. |
| `AsignacionTransicionLote` / inventario | negocio, transicion, lote, codigo/fecha snapshot, cantidad(14,3)>0. Unique transicion/lote; lote creado por esa transición, sin movimiento total artificial. Inmutable. |
| `MovimientoInventario` existente | presentacion nullable FK, presentacion_nombre(100) nullable, unidad_operacion nullable, cantidad_operacion(14,3) nullable, factor_conversion(18,6) nullable. No rellenar movimientos históricos. |
| `DetalleVenta` existente | presentacion nullable FK y nombre snapshot nullable, cantidad_base(14,3) nullable, factor_conversion(18,6) nullable, origen_stock nullable. Detalles antiguos null; cantidad/precio/subtotal antiguos intactos. |
| `Venta`, `AnulacionVenta` existentes | version_contrato, inicial 1 para existentes; versión 2 para solicitudes F4. No recalcular huellas antiguas. |

`origen_stock` de nuevos detalles es `sin_lotes|con_lotes`; el de antiguos se adapta en lectura como sin_lotes. No agregar otra tabla de detalle/lote si la asignación ya pertenece al movimiento vinculado: mantener una fuente de trazabilidad. `origen_asignacion` apunta a la salida del mismo detalle, lote y producto, nunca a otra devolución. Para retorno histórico sin origen conocido se deja null y se marca devolucion_historica=true.

Ajustar la validación de `VinculoMovimientoVenta` para usar cantidad base efectiva (`cantidad_base` si existe, si no `cantidad`). Mantener Unique detalle/operación y un único movimiento total. Adaptar el constraint de enteros de DetalleVenta para que contemple cantidad base nullable; subtotal continúa siendo cantidad operativa × precio de operación. No reinterpretar 2 cajas como 2 unidades base.

La DB garantiza unicidad, no negativos, checks locales y FK. La igualdad entre suma de lotes y existencia, las relaciones entre tablas y los límites de colecciones se garantizan por servicios bajo bloqueo. Probar ambos niveles por separado; `bulk_create/update` y SQL directo eluden clean() y no son escrituras de dominio permitidas.

## Migraciones y permisos

1. Migraciones nuevas de catalogo e inventario, ampliación de ventas y migración de permisos de accesos. Dependencias explícitas: inventario depende de presentaciones/productos de catalogo; ventas de las ampliaciones requeridas. No introducir dependencias circulares entre apps.
2. Backfill de ConfiguracionProductos para todo negocio, activos o inactivos: defaults básicos y unidades F3 ya admitidas. No activar capacidades por `Negocio.tipo`.
3. Negocios nuevos preparan configuración dentro de `preparar_administrador_negocio` o su servicio común, en la misma transacción. No cargar datos DEMO en migraciones; no escribir al consultar GET.
4. Nueve permisos nuevos del contrato, ámbito negocio, a administradores predefinidos existentes/nuevos. Conservar roles personalizados, plataforma, permisos extra preexistentes y cuentas del seeder. No asumir IDs.
5. Las columnas históricas nuevas quedan null (salvo version_contrato=1), sin actualizar importes, unidades, huellas o movimientos. El adaptador de lectura expone identidad factor 1 para legados.
6. Probar upgrade desde el conjunto de migraciones F3 con v1 cargado usando MigrationExecutor; usar apps históricas dentro de migraciones, no imports de modelos de ejecución.

El número de permisos de administrador pasa de 19 a 28 con B2. Las pruebas de catálogo se actualizan manteniendo explícitamente que los roles mínimos personalizados reciben cero permisos adicionales. Las migraciones nuevas rechazan retirar tablas/columnas F4 con datos ampliados o configuración modificada; no borran permisos ya delegados al retroceder código. Con solo defaults/datos F3 admiten una reversión de esquema para verificar el upgrade, preservando el dataset previo.

## Primitivas públicas de B2

Firmas disponibles en #121; las APIs no deben importar helpers privados de otros módulos.

```python
# catalogo/unidades.py
convertir_a_base(cantidad, *, unidad_base, unidad_operacion=None,
                factor_presentacion=None)  # Conversion(cantidad_base, factor)

# catalogo/configuracion.py
preparar_configuracion(negocio)  # idempotente, sin restaurar cambios existentes
obtener_configuracion(contexto)  # consulta autorizada C, sin escrituras
bloquear_configuracion(negocio_id, *, exclusiva=False)  # interna, exige atomic()

# inventario/vencimientos.py
fecha_operacion(ahora=None)  # date en America/Guayaquil; ahora aware si se envía
clasificar_vencimiento(fecha, *, hoy, dias_alerta)  # estado del contrato
```

Conversión recibe Decimal finito positivo; no float. `factor_presentacion` y unidad_operacion no pueden coincidir. Validar dimensiones, escala/rango de factor y cantidad; aritmética en localcontext de precisión suficiente (al menos 48). Rechazar si cuantizar a 3 decimales cambia el valor, y exigir entero en conteo. La unidad base no cambia si hay movimientos o ventas. Usar nombres de campo al devolver validación, no errores de decimal internos.

`bloquear_configuracion` es una primitiva de concurrencia, no autoriza. Usar una clave advisory de 64 bits estable derivada de namespace y negocio; no `hash()` aleatorio por proceso. Compartido para operaciones, exclusivo para PATCH configuración. Sigue vivo hasta salir de la transacción externa. Mantener orden del contrato y revalidar membresía/permisos persistidos tras espera y antes de devolver éxito.

La configuración se obtiene del registro preparado por migración/servicio administrativo; si falta por datos internos inconsistentes, detener la escritura sin crear una configuración silenciosa con defaults distintos. Los tests de datos raw deben llamar al preparador del dominio.

## Servicios de Sebastián y Diego

| Issue / ubicación nueva | Firmas del módulo y responsabilidad |
|---|---|
| #124, `api/catalogo/configuracion/services.py` | `actualizar_configuracion(contexto, datos)`; `datos` incluye version_esperada. Revalidar editar_configuracion_productos y usar bloqueo exclusivo. |
| #124, `api/catalogo/marcas/services.py`, `fabricantes/services.py` | `crear_marca/crear_fabricante(contexto, *, nombre)`; `actualizar_marca/actualizar_fabricante(contexto, id, datos)`. Validación/errores coherentes y opciones separadas. |
| #125, `api/catalogo/atributos/services.py` | `crear_atributo(contexto, categoria_id, datos)`, `actualizar_atributo(contexto, categoria_id, atributo_id, datos)`; permiso editar_categoria. |
| #125, productos existente | Conservar firmas `crear_producto` y `actualizar_producto`; añadir kwargs opcionales del contrato con defaults compatibles. No exigir editar_producto para crear. |
| #125, `api/catalogo/presentaciones/services.py` | `crear_presentacion(contexto, producto_id, datos)`, `actualizar_presentacion(contexto, producto_id, presentacion_id, datos)`. Helpers de reserva de códigos en `catalogo/codigos.py`. |
| #126, `api/catalogo/archivos/services.py` | `cargar_archivo(contexto, producto_id, *, archivo, tipo, clave_operacion)`, `actualizar_archivo(contexto, producto_id, archivo_id, datos)` y consulta/descarga protegida. |
| #128, `inventario/lotes.py` | `bloquear_saldos_lote(negocio_id, producto_id, lote_ids)`, `disponibilidad_por_lotes(producto, *, hoy)`, `planificar_fefo(producto, cantidad_base, *, hoy)`. Primitivas requieren transacción/bloqueos donde corresponde, no conceden permisos por sí mismas. |
| #129, inventario existente | Ampliar `registrar_movimiento` sin romper kwargs anteriores: presentacion_id/unidad_operacion/lotes/version_esperada/configuracion_version_esperada/unidad_esperada/factor_esperado. Mantener el punto único de escritura total y asignaciones. |
| #130, `inventario/transiciones.py` | `transicionar_lotes(contexto, producto_id, *, version_esperada, configuracion_version_esperada, unidad_esperada, clave_operacion, motivo, control_vencimiento, lotes)`; único registro por producto e idempotencia del contrato. |
| #130, vencimientos | Completar selectores, fecha/estado y FEFO usando la misma función de corte, sin consultar el reloj por cada lote. |

Los selectores de opciones operativas validan el permiso de la acción, no reutilizan sin más una vista administrativa con un permiso más fuerte. `api/urls.py` y rutas de catalogo/inventario tienen un único include por familia; coordinar esos archivos para no registrar dos vistas de la misma colección según método. GET/POST de una colección comparten composición, como en F3.

`bloquear_saldos_lote` devuelve un dict lote_id → SaldoLote; consulta por negocio/producto y bloquea IDs ascendentes después de Existencia. `disponibilidad_por_lotes` devuelve cantidades Decimal `{fisica,vendible,no_vendible}`; no escribe ni bloquea para una lectura de opciones. `planificar_fefo` se llama después de bloquear los candidatos y devuelve lista ordenada `{lote_id,cantidad}` con Decimal positivo en base; insuficiencia genera validación por cantidad y ninguna escritura. La confirmación comprueba disponibilidad de nuevo dentro de su transacción: lo mostrado antes en un selector no reserva stock.

Orden de creación dentro de las futuras transacciones: una transición activa primero la política del producto mientras aún no hay lotes/registro de transición y luego crea su auditoría, lotes y asignaciones; todo revierte junto ante fallo. Una devolución de venta crea movimiento total y vínculo de anulación antes de guardar las asignaciones que referencian una salida conocida. Estas validaciones impiden modificar después una política trazada o vincular una devolución a otro detalle. Los flujos F4 solo quedan operativos cuando sus servicios estén implementados; la base B2 no habilita esas operaciones por crear sus modelos.

## Lotes y saldos por lote · #128

Implementado en `inventario/lotes.py`. Las primitivas no conceden permisos; el servicio invocador autoriza y bloquea en el orden del contrato. Errores de dominio: `rest_framework.exceptions.ValidationError`.

```python
obtener_o_crear_lote(negocio_id, producto_id, *, codigo, fecha_vencimiento=None)  # Lote con SaldoLote
bloquear_saldos_lote(negocio_id, producto_id, lote_ids)  # {lote_id: SaldoLote}
aplicar_asignaciones_lote(movimiento, asignaciones)  # [AsignacionMovimientoLote]
disponibilidad_por_lotes(producto, *, hoy)  # {fisica, vendible, no_vendible}
planificar_fefo(producto, cantidad_base, *, hoy)  # [{lote_id, cantidad positiva}]
filtro_vendible(*, control_vencimiento, hoy, prefijo="")  # Q
```

Todas salvo `disponibilidad_por_lotes` y `filtro_vendible` exigen `atomic()`. Secuencia de una escritura (B10/B3): `bloquear_existencias` → `obtener_o_crear_lote` si hay lote nuevo (o `planificar_fefo`) → `aplicar_delta_bloqueado` → `aplicar_asignaciones_lote(movimiento, ...)`. `asignaciones` usa cantidades Decimal firmadas en unidad base (`{lote_id, cantidad}`, más `origen_asignacion_id` o `devolucion_historica` en devoluciones). Deben sumar el delta del movimiento y conciliar con Existencia. Si falla, revertir toda la transacción: no capturar el error dejando el movimiento total. Los errores usan rutas `lotes.N.campo` según el orden recibido.

El producto debe tener ya `control_lotes=true`; estas primitivas no lo activan sobre stock previo. La asignación inicial y el saldo de los lotes de una transición son responsabilidad de #130.

## Movimientos y ajustes por lote · #129

Implementado en `api/inventario/services.py::registrar_movimiento` (único punto de escritura de entradas, salidas y ajustes) y `api/inventario/ampliaciones.py` (forma del cuerpo, conversión, valores esperados y desglose). Conserva `POST movimientos/` y `POST ajustes/`, permisos separados, `clave_operacion` y los cuerpos F2: una solicitud F2 sobre un producto básico conserva huella, respuesta y snapshots nulos.

Orden de bloqueo: transacción → configuración compartida → producto → existencia → presentación → lotes/saldos por ID. Luego `aplicar_delta_bloqueado` (con los snapshots) y, solo en producto controlado, `obtener_o_crear_lote` → `aplicar_asignaciones_lote`. Los lotes nuevos se crean **después** del movimiento total: una repetición confirmada nunca los crea y cualquier fallo posterior revierte total, saldos, asignaciones y lotes nuevos, porque la transacción es única.

- Campos opcionales: `presentacion_id` (o `unidad_operacion`, excluyentes), `version_esperada`, `lotes`, `configuracion_version_esperada`, `unidad_esperada`, `factor_esperado`. Con presentación, unidad de operación o lotes, o con producto controlado, se exigen configuración y unidad base esperadas (y factor con presentación). Un valor distinto responde 409.
- Conversión: `catalogo.unidades.convertir_a_base`, sin redondeo; unidad habilitada y presentación activa del producto con capacidad encendida. Se guardan `presentacion`, nombre, `unidad_operacion`, `cantidad_operacion` firmada y `factor_conversion`; el ajuste usa unidad base y factor 1.
- Producto controlado: entrada/salida exigen `version_esperada` y `lotes` en unidad base que suman la cantidad convertida. Entrada: `{lote_id,cantidad}` o `{codigo,fecha_vencimiento,cantidad}`; salida solo `{lote_id,cantidad}`; máximo 100 y sin repetir. Ajuste: `{lote_id,stock_objetivo}` o `{codigo,fecha_vencimiento,stock_objetivo}`; los lotes no mencionados conservan su saldo y la suma de deltas debe igualar el delta total, que no puede ser cero. Producto no controlado con lista no vacía: 400. Un producto controlado sin `lotes` también es 400, por lo que no queda movimiento total sin desglose.
- Huella: solo suma al algoritmo F2 los campos F4 enviados; los lotes se ordenan para que el orden de entrada no cambie la huella.
- Respuesta e historial agregan `presentacion_id`, `presentacion_nombre`, `unidad_operacion`, `cantidad_operacion`, `factor_conversion` y `lotes` (`{id,lote_id,codigo,fecha_vencimiento,cantidad,saldo_anterior,saldo_posterior}`).

Pruebas: `api/inventario/tests/test_movimientos_lotes.py` (conversión, esperados/409, forma y rutas de error, rollback de última asignación, ajuste por objetivos, idempotencia, API y dos conexiones PostgreSQL).

## Vencimientos, alertas y transición de stock previo · #130

**Transición** (`api/inventario/transicion.py::transicionar_stock_a_lotes`, `POST productos/{id}/transicion-lotes/`, permiso `transicionar_lotes`). Identifica el saldo físico de un producto entre lotes sin aumentar el total ni escribir movimientos: crea el `TransicionLotes`, sus `AsignacionTransicionLote` y los lotes con `cantidad` y `version=1`, activa `control_lotes` (y `control_vencimiento` si se pide) y sube la versión de la existencia **una vez**. Orden de bloqueo: configuración compartida → producto → existencia → lotes. Conciliación: `Existencia.version = movimientos + transiciones` y suma de lotes = existencia.

- Todos los campos son obligatorios: `version_esperada`, `configuracion_version_esperada`, `unidad_esperada`, `clave_operacion`, `motivo`, `control_vencimiento` (booleano JSON) y `lotes` (`[]` si el saldo es cero). La suma debe ser exactamente la existencia; si no, 400 en `lotes`. Con vencimiento exigido, todas las fechas son obligatorias.
- 409: versión, configuración o unidad esperadas distintas; clave ya usada por otro actor o con otro contenido; producto que ya tiene transición o lotes (política inmutable). Una repetición idéntica y autorizada devuelve 201 con la transición original, sin redistribuir ni comprobar el estado actual.
- 400: negocio sin lotes o sin vencimientos habilitados, producto inactivo, lotes inválidos (`lotes.N.campo`).
- 404 (vista): producto ajeno o inexistente. `GET` devuelve la transición (`transicionar_lotes` o `consultar_existencias`) o 404 si no existe.
- Un producto creado ya con `control_lotes` y sin lotes puede completar su política por esta vía; una vez que existen lotes es inmutable.

**Desde v1** (productos con saldo): ejecutar la transición por producto con la versión de existencia leída por API; el historial y las ventas anteriores no se modifican y el saldo no se ingresa de nuevo. Después, entradas, salidas y ajustes exigen `lotes` (#129). La carga de datos de desarrollo con 80 lotes pertenece a B12.

**Alertas** (`GET vencimientos/`, permiso `consultar_existencias`): lotes del negocio. Sin `estado` devuelve próximos y vencidos con saldo, del más urgente al menos; `estado=vigente|proximo|vencido|sin_fecha` fija el estado, `producto_id` (debe ser del negocio), `search` (código, nombre o SKU) y `con_stock=false` (incluye lotes en cero). El día de corte (`America/Guayaquil`) y `dias_alerta_vencimiento` se fijan una vez por petición. `cantidad` es física y `vendible` descuenta lo vencido o sin fecha cuando el producto exige vencimiento. `existencias/` agrega `control_lotes`, `vendible` y `no_vendible` (física menos vendible; `cantidad` y `bajo_minimo` siguen siendo físicos).

**FEFO** (`inventario.lotes.planificar_fefo`): vence primero la fecha más cercana, después los lotes sin fecha (solo si el producto no exige vencimiento) y el ID ascendente en empates. Una venta nunca descuenta vencidos; una salida manual sí, con motivo.

**Anular una venta previa sin lotes tras la activación** (primitiva para B3, en `api/inventario/ampliaciones.py`): `normalizar_lotes_devolucion(lotes)` valida `{lote_id | codigo+fecha_vencimiento, cantidad}` en base y `aplicar_devolucion_historica(movimiento, producto, lotes)` desglosa la entrada de la anulación, marcando cada asignación como `devolucion_historica`. Deben sumar exactamente la cantidad base histórica; nunca crea un lote genérico ni sin fecha cuando el producto la exige. B3 antepone su ruta (`asignaciones_historicas.N.`) a los errores `lotes.N.campo` y pide el envío solo para los detalles requeridos. Restaurar un lote vencido no lo vuelve vendible.

**Devolución a origen vencido**: `aplicar_asignaciones_lote` acepta devolver al lote original aunque hoy esté vencido; el vencimiento impide vender de nuevo, no conservar el stock.

Pruebas: `api/inventario/tests/test_transicion.py` (servicio, API y dos conexiones PostgreSQL contra repetición, entrada y salida) y `api/inventario/vencimientos/tests/test_vencimientos.py` (fronteras con reloj controlado, umbral, permisos, IDs ajenos y existencias).

## Venta y anulación · #122

Conservar imports `ventas.services.confirmacion.confirmar_venta` y `ventas.services.anulacion.anular_venta`. Ampliaciones:

```python
confirmar_venta(contexto, *, detalles, clave_operacion, observaciones="",
                configuracion_version_esperada=None)
anular_venta(contexto, venta_id, *, clave_operacion, motivo,
            asignaciones_historicas=None)
```

Leer el apartado de venta del contrato común antes de cambiar DetalleVenta, huellas o vínculos. Cantidad operativa determina importe; cantidad base determina stock. Una línea → un movimiento total → varias asignaciones de lote. Confirmación siempre FEFO, anulación siempre origen original; devolución histórica exige la asignación verificada del contrato y queda marcada como tal. Nunca llamar registrar_movimiento como usuario con permiso manual ficticio para vender: usar primitivas internas desde el servicio de ventas autorizado.

Idempotencia reconoce solo la constraint que representa la colisión esperada; no convertir todos los IntegrityError en 409. El rollback del savepoint precede a conciliar la operación ganadora. Revalidar acceso después de espera por unicidad, incluso en replay. No usar precio, nombre o factor actual para devolver una venta confirmada.

### APIs y lecturas implementadas

`ventas/services/fase4.py` normaliza los campos nuevos y prepara conversión y
FEFO usando `catalogo.unidades` e `inventario.lotes`. `devoluciones.py` identifica
el origen y valida las devoluciones históricas. Confirmación/anulación conservan
sus firmas anteriores y agregan los parámetros opcionales documentados arriba.
No se agregan migraciones ni se reescriben detalles o huellas v1.

Las opciones de venta exponen stock **vendible**, configuración, presentaciones
y código de barras. El detalle agrega snapshots, asignaciones originales y
`requiere_asignacion_historica`; el historial de movimientos muestra el origen de
cada devolución. La nueva ruta de opciones de devolución exige solo
`anular_venta`, filtra por venta/detalle/producto/negocio y no expone saldos.

Ver [guía operativa y ejemplos](VENTAS_FASE4.md). La ampliación de datos de B12
(#131) y el cierre B4 (#123) conservan su alcance y dependencias.

## Almacenamiento privado

B2 prepara `catalogo/almacenamiento.py`: storage sin URL pública, raíz configurable por `DJANGO_PRIVATE_MEDIA_ROOT`, fuera de rutas estáticas públicas; desarrollo puede usar `backend/private_media/`, excluido de Git. El .env.example documenta la variable sin datos reales. B7 agrega validadores de contenido y dependencias necesarias, límites y limpieza de huérfanos; B2 no afirma haber validado uploads que aún no existen.

`AlmacenamientoPrivado` resuelve la raíz al usarlo, incluido el storage del FileField, para que los tests puedan sustituirla mediante override_settings. Su método url() no está disponible. `ruta_archivo_producto` genera una clave aleatoria que no usa el nombre aportado por el cliente.

El modelo guarda una clave interna generada por servidor, nunca una ruta aportada por cliente. Descarga con FileResponse/autorización y cabeceras del contrato; ni `MEDIA_URL` ni Vite sirven los archivos directamente. Pruebas usan almacenamiento temporal propio, no archivos de la base local.

Limpieza B7: modo de inspección predeterminado y confirmación explícita para ejecutar; antigüedad mínima de 24 horas, revalidación de referencias y ruta absoluta contenida en las carpetas privadas gestionadas. No eliminar archivos de otras aplicaciones, registros activos o claves cuyo commit esté todavía incierto. Capturar la compensación en los tests de fallo; no prometer atomicidad de filesystem y DB.

## Datos de desarrollo y pruebas

Los cuatro pasos, IDs y opción futura de ampliación están definidos en el contrato común. B2 prepara `desarrollo/ampliaciones/` y `aplicar_paso` sin ejecutar pasos incompletos ni cambiar v1. `aplicar_paso(clave, *, dependencias, ejecutar)` serializa cargas, comprueba manifiestos y ejecuta una transacción por paso; el callback usa servicios y devuelve IDs/fecha_base. Claves únicas versionadas; `CargaDesarrollo.version` sigue 1 en cada manifiesto.

El callback devuelve exclusivamente `fecha_base` ISO y `referencias`, dict de etiqueta `app.Model` a lista de IDs positivos únicos. Ejemplo de metadatos de un paso (no datos para una pantalla):

```json
{"fecha_base":"2026-12-04","referencias":{"catalogo.Marca":[42]}}
```

El helper exige la clave v1 entre las dependencias, comprueba que sus registros y los pasos anteriores existan y rechaza metadatos extra donde podrían terminar credenciales. El comando de #131 ya publica `--ampliar-fase4`: ejecuta los callbacks de catálogos, productos, archivos e inventario en ese orden.

Cada ampliación se apoya en los IDs originales, no en que el negocio se llame igual después de editarlo. Si una precondición no se cumple, devolver CommandError con explicación y rollback del paso. Preservar pasos ya completados; reanudar el faltante sin restaurar credenciales/configuración. El manifiesto v1 y su modo sin ampliación conservan su contrato público.

| Bloque | Evidencia mínima |
|---|---|
| B2 | Modelos/constraints, conversiones extremas, tipos inválidos, configuración inicial, permisos mínimos preservados y migración desde F3 con v1. No sustituye pruebas de API que todavía no implementa. |
| Catálogo | Campos opcionales/obligatorios, cambio de categoría, códigos reservados, factor usado y opciones mínimas; relaciones ajenas y rollback. |
| Archivos | Contenido/tamaño/cuotas, GET protegido/ajeno, fallo DB/almacenamiento, replay y huérfanos con storage temporal. |
| Inventario | Suma de asignaciones/saldos, versión tras transición, fechas de corte, carrera transición/venta y ajuste parcial sin movimiento cero. |
| Ventas | Subtotal por presentación y stock base, FEFO con empate/sin fecha/vencido, devolución a origen, histórica identificada, claves F3/F4 y permisos separados. |
| Dataset | Migrar/cargar/ampliar/repetir, 80 lotes reales, concurrencia, rollback y conservación de ediciones. |

En pruebas de concurrencia, conexiones PostgreSQL distintas y barreras en puntos reales; nunca SQLite para demostrar locks. Los tests son aislados y no requieren ejecutar seeder contra la base personal. `fecha_operacion` acepta un instante controlado para probar medianoche/corte sin depender del día de CI.

## Comandos y entrega

Desde backend, con dependencias locales instaladas:

```powershell
# Base real ya disponible, sin activar funcionalidades todavía pendientes.
.\.venv\Scripts\python.exe tools/verificar_postgres.py desarrollo --seed-desarrollo

# Base B2: conversiones/modelos, locks reales, pasos versionados y upgrade F3/v1.
.\.venv\Scripts\python.exe tools/verificar_postgres.py tests.test_base_fase4 tests.test_concurrencia_base_fase4 tests.test_pasos_desarrollo tests.integration.test_migracion_fase4

# Cierre B4 por HTTP real, OpenAPI y seeder v1/F4, con storage temporal.
.\.venv\Scripts\python.exe tools/verificar_postgres.py tests.integration.test_fase4 api.common.test_schema.DocumentacionTests --seed-desarrollo

# Regresión completa, formularios React y dataset ampliado.
.\.venv\Scripts\python.exe tools/verificar_postgres.py --integracion-frontend --seed-desarrollo
.\.venv\Scripts\python.exe manage.py spectacular --validate --fail-on-warn
node tools/verificar_swagger.mjs
```

El cierre #123 revisa el contrato implementado, seguridad, migraciones, seeder ampliado y pruebas antes de habilitar frontend. No cerrar por una suite de modelos si aún faltan endpoints o por pruebas HTTP con respuestas sustituidas. Registrar en el PR issue, módulos, comandos/resultados, escenario y límites. Las revisiones de las bases de Romel se coordinan con otro integrante según la guía GitHub; no declarar revisión de Henry sin que haya ocurrido.

La [guía de cierre](CIERRE_FASE4.md) detalla la copia limpia, el aislamiento de
base/archivos, la conciliación por procesos separados y los contratos operativos
que Henry debe consumir. La opción `--seed-desarrollo` verifica v1 y los cuatro
pasos ampliados: 214 productos, 49 ventas/13 anuladas y 80 lotes.
