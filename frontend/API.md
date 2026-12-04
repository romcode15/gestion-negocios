# API tipada, simulación y cliente HTTP

## Estado y alcance

La fase 1 incluye funciones tipadas, simulación, transporte HTTP, provider de sesión/negocio y pantallas funcionales. Los tipos coinciden con [el contrato backend](../backend/Fase1.md). Las pruebas de `npm test` usan simulación o fetch sustituido; la comprobación integral con Django y PostgreSQL se ejecuta por separado según el README.

## Modo central

Copiar `.env.example` a `.env.local` dentro de frontend y reiniciar Vite:

```dotenv
VITE_API_MODE=mock
```

Valores: `mock` (predeterminado) y `http`. La selección está solo en `src/api/client.ts`. Ambos transportes implementan `Transport.request<T>()`; las páginas solo importan sus funciones de `features/<modulo>/api.ts`. No deben importar datos semilla, llamar fetch ni seleccionar modo.

Para el modo HTTP usar `VITE_API_MODE=http`. Vite reenvía `/api` a `http://127.0.0.1:8000` manteniendo el host de origen. Abrir frontend siempre con el mismo hostname (por ejemplo, `http://localhost:5173`) y acceder a Django desde el proxy `/api`. No alternar localhost y 127.0.0.1 durante la sesión. Django debe permitir el host y confiar en el origen de Vite para CSRF según su configuración. En producción se necesita un proxy del mismo origen; el proxy de Vite solo opera en desarrollo.

## Firmas públicas

Todos los módulos usan los tipos únicos ya existentes. Los resultados son promesas; los IDs son números. Las opciones de petición son `{ signal?: AbortSignal }`; las de listado añaden `page?: number`.

| Import desde | Función y resultado |
| --- | --- |
| `features/auth/api` | `obtenerCsrf(opciones?): Promise<void>` |
| `features/auth/api` | `iniciarSesion({ username, password }, opciones?): Promise<Sesion>` |
| `features/auth/api` | `obtenerSesion(opciones?): Promise<Sesion>` |
| `features/auth/api` | `cerrarSesion(opciones?): Promise<void>` |
| `features/usuarios/api` | `listarUsuarios(opciones?): Promise<Pagina<Usuario>>` |
| `features/usuarios/api` | `crearUsuario({ username, password }, opciones?): Promise<Usuario>` |
| `features/negocios/api` | `listarNegocios(opciones?): Promise<Pagina<Negocio>>` |
| `features/negocios/api` | `crearNegocio({ nombre, tipo, administrador_id }, opciones?): Promise<Negocio>` |
| `features/roles/api` | `listarPermisos(negocioId, opciones?): Promise<Pagina<Permiso>>` |
| `features/roles/api` | `listarRoles(negocioId, opciones?): Promise<Pagina<Rol>>` |
| `features/roles/api` | `listarRolesAsignables(negocioId, opciones?): Promise<Pagina<Rol>>` |
| `features/roles/api` | `crearRol(negocioId, { nombre, permiso_ids }, opciones?): Promise<Rol>` |
| `features/membresias/api` | `listarMembresias(negocioId, opciones?): Promise<Pagina<Membresia>>` |
| `features/membresias/api` | `crearMembresia(negocioId, { username, rol_id, password? }, opciones?): Promise<Membresia>` |
| `features/membresias/api` | `cambiarRolMembresia(negocioId, membresiaId, { rol_id }, opciones?): Promise<Membresia>` |

Para membresías, enviar password únicamente al crear cuenta nueva. La cuenta existente conserva su contraseña. Las respuestas nunca incluyen password. Kelvin puede consumir listarRoles sin esperar ninguna pantalla de Diana.

`listarRolesAsignables()` consulta `GET /negocios/{negocio_id}/roles/asignables/` con `crear_membresia` o `asignar_rol`. Devuelve solo roles delegables del negocio, sin exigir `listar_roles`. Los selectores acumulan sus páginas; los nombres del listado de miembros pueden resolverse con el catálogo general únicamente si existe `listar_roles`. Cada mutación vuelve a validarse en Django.

## Sesión, CSRF y errores

`iniciarSesion` obtiene CSRF antes de enviar credenciales. En HTTP, cada POST/PATCH lee de nuevo la cookie csrftoken y envía X-CSRFToken, con credentials=include. Así se respeta la rotación después del login. Un 204 devuelve undefined sin intentar parsear JSON.

`ApiException` implementa `ApiError`: code, detail y errors (listas por campo). Su propiedad status es metadato del transporte, no un campo añadido a las respuestas del contrato. Errores de red usan network_error/status 0; respuesta ilegible usa invalid_response; HTTP sin el contrato usa http_error.

Ante csrf_failed se obtiene de nuevo el token y se propaga el error. El consumidor ofrece reenvío manual; la mutación nunca se repite automáticamente. La sesión compartida limpia su estado ante not_authenticated. La pantalla maneja permission_denied, not_found y errors por campo. Cancelaciones conservan AbortError y no deben presentarse como fallo de API.

## Cancelación al cambiar de negocio

```ts
import { crearContextoSolicitudes } from '../../api/context'
import { listarRoles } from '../roles/api'

// Una instancia por consumidor. Conservarla entre cargas.
const contexto = crearContextoSolicitudes()
const resultado = listarRoles(1, { signal: contexto.signal })
contexto.cambiar() // cancela la petición anterior antes de cargar otro negocio
const siguiente = listarRoles(2, { signal: contexto.signal })
// Manejar ambas promesas; ignorar AbortError.
// Limpiar selecciones y resultados anteriores desde el consumidor.
```

Cada operación recibe el ID de negocio explícitamente. El mock valida permisos y membresía activa de ese ID; no mantiene una segunda selección global. El provider comparte la selección activa. Cancelar evita recibir respuestas del contexto anterior; no garantiza revertir una mutación que el servidor real ya haya confirmado.

## Datos y persistencia simulados

Los datos y credenciales ficticias viven en memoria; las altas y cambios se reflejan en siguientes consultas durante la ejecución. Al recargar se restaura la semilla. Solo la identidad ficticia de una cuenta inicial se conserva en sessionStorage para que auth/me pueda restaurar su sesión. No se guardan contraseñas ni tokens de sesión en el navegador. Las cuentas creadas durante la ejecución desaparecen al recargar. reiniciarMocks también elimina la identidad guardada y cierra la sesión simulada.

### Usuarios y contraseñas de prueba

Estas cuentas solo funcionan con `VITE_API_MODE=mock`; no son cuentas de Django/PostgreSQL.

| Usuario | Contraseña | Acceso |
| --- | --- | --- |
| `plataforma` | `Demo-12345!` | Administración de plataforma; sin negocios asignados |
| `admin_tienda` | `Demo-12345!` | Administrador de Tienda Central, ID 1 |
| `admin_ferreteria` | `Demo-12345!` | Administrador de Ferretería Norte, ID 2 |
| `compartido` | `Demo-12345!` | Consulta en tienda; sin permisos en ferretería |
| `existente` | `Demo-12345!` | Cuenta activa sin negocios asignados |

La contraseña es exclusivamente de demostración. El mock exige 8 caracteres al crear una cuenta; no reproduce todos los validadores de contraseñas de Django.

Se validan unicidad de username, nombre de rol por negocio, membresía por usuario/negocio, pertenencia del rol y permisos delegables. Al crear o cambiar membresías se rechazan roles con permisos superiores a los del actor. No se puede degradar al último Administrador de negocio activo; una cuenta inactiva no cuenta como respaldo. El alta de negocio crea su rol administrador y membresía tras validar la entrada. El alta de cuenta y membresía valida todo antes de modificar las colecciones. La seguridad real depende de Django.

## Paginación

Mock: tamaño fijo de **2**, orden ascendente por id (la semilla y las altas mantienen ese orden). Respuestas con count, next, previous y results; página fuera de rango devuelve not_found. Backend y simulación usan actualmente tamaño 2 y orden ascendente por ID, según el contrato de fase 1.

Los enlaces next/previous usan el esquema no HTTP `mock:/api/v1/...`. No se deben pasar a fetch. Incrementar/decrementar page y volver a llamar la misma función tipada mientras next/previous no sea null. Esto permite pasar a Django sin cambiar firmas ni seguir enlaces simulados hacia un servidor.

## Escenarios reproducibles

En una composición de desarrollo o consola de Vite:

```js
const { reiniciarMocks, configurarMocks } =
  await import('/src/mocks/services/transport.ts')
const auth = await import('/src/features/auth/api.ts')
const roles = await import('/src/features/roles/api.ts')
reiniciarMocks()
await auth.iniciarSesion({ username: 'admin_tienda', password: 'Demo-12345!' })
configurarMocks({ latencia: 1000 })
await roles.listarRoles(1) // permite observar carga al integrar una pantalla
configurarMocks({ latencia: 0, escenario: 'empty' })
await roles.listarRoles(1) // lista vacía con contrato Pagina
```

`configurarMocks({ escenario })` afecta solo la siguiente solicitud que llegue al servicio. Usarlo después del login para no consumirlo en la obtención de CSRF. Los escenarios admitidos son normal, empty, validation_error, invalid_credentials, not_authenticated, permission_denied, csrf_failed y not_found. La latencia persiste hasta cambiarla o reiniciar.

- validation_error forzado devuelve errors.non_field_errors; entradas inválidas reales del mock devuelven campos concretos: username, password, rol_id, permiso_ids, administrador_id o nombre.
- invalid_credentials también se reproduce iniciando sesión con contraseña incorrecta.
- not_authenticated cierra la sesión; obtenerSesion vuelve a fallar hasta iniciar sesión.
- permission_denied también se reproduce con compartido intentando crear un rol o consultar roles del negocio 2.
- csrf_failed recupera el token para el siguiente envío manual.
- not_found se reproduce modificando una membresía inexistente dentro de un negocio autorizado.
- empty vacía solo la respuesta de listado, sin borrar datos.
- normal permite probar altas y siguientes consultas con estado actualizado.

No hay llamadas HTTP en modo mock. sessionStorage conserva únicamente la identidad ficticia descrita arriba; los datos y contraseñas no persisten.

## Verificación ejecutada

Desde frontend:

```powershell
node tests/verificar-api.mjs
npm.cmd run lint
npm.cmd run build
```

tests/verificar-api.mjs ejecuta las funciones públicas con mocks y prueba el transporte HTTP con fetch sustituido. Verifica payloads, 204, cookies, rotación de CSRF, errores, paginación, permisos, contexto, mutaciones, validaciones, altas conjuntas, cancelación y reinicio.

`npm test` no necesita Django. Comprueba los formularios con DOM, las reglas del simulador y el transporte HTTP con fetch sustituido. Para comprobar las pantallas con solicitudes reales, ejecutar `tools/verificar_postgres.py --integracion-frontend` desde backend con las dependencias de frontend instaladas. La política completa de contraseñas sigue perteneciendo a Django.

## Pantallas de plataforma y membresías

Las pantallas de #14 y #15 consumen estas firmas. Componentes compartidos y contratos de contexto: [COMPONENTES.md](COMPONENTES.md). Ejecutar `npm.cmd test` para todas las comprobaciones automatizadas; la revisión visual y la integración real con Django/PostgreSQL se verifican por separado.

Para simular cuentas inactivas: `configurarMocks({ usuariosInactivos: [5] })` marca la cuenta existente como inactiva hasta `reiniciarMocks()`. No cambia el contrato público de la API ni agrega campos a respuestas.

## Fase 2: catálogo e inventario (#50)

Los tipos pertenecen a `features/{categorias,productos,existencias,movimientos}/types.ts`;
cada módulo expone sus servicios desde `api.ts`. Las respuestas, solicitudes de
alta, PATCH, opciones y filtros tienen tipos separados. Los IDs y `version` son
números; precios, cantidades y saldos son cadenas decimales; `creado_en` es texto ISO.
Las páginas consumen estos servicios y no importan la semilla ni el transporte.

Todas las rutas siguientes tienen el prefijo `/api/v1/negocios/{negocioId}`.
Las listas reciben `(negocioId, { page?, signal?, ...filtros }?)` y devuelven
`Promise<Pagina<T>>`. Los detalles reciben `(negocioId, id, { signal? }?)`;
las escrituras `(negocioId, input, { signal? }?)`, salvo PATCH, que también recibe
el ID antes de input. Las escrituras y detalles devuelven el recurso tipado.

| Módulo | Funciones públicas | Ruta y filtros de listado |
|---|---|---|
| categorías | `listarCategorias`, `obtenerCategoria`, `crearCategoria`, `actualizarCategoria` | `/categorias/`, `search`, `activo`; detalle/PATCH `/{id}/` |
| categorías | `listarCategoriasOpciones` | `/categorias/opciones/`, `search` |
| productos | `listarProductos`, `obtenerProducto`, `crearProducto`, `actualizarProducto` | `/productos/`, `search`, `categoria_id`, `activo`; detalle/PATCH `/{id}/` |
| productos | `listarProductosOpciones` | `/productos/opciones/`, `search` |
| existencias | `listarExistencias`, `obtenerExistencia` | `/existencias/`, `search`, `categoria_id`, `activo`, `bajo_minimo`; detalle `/{producto_id}/` |
| movimientos | `listarMovimientos`, `registrarMovimiento` | `/movimientos/`, `search`, `producto_id`, `tipo`, `desde`, `hasta` |
| movimientos | `registrarAjuste` | POST `/ajustes/` |

Los filtros se codifican con `URLSearchParams`; `desde` es inclusivo y `hasta`
exclusivo, con fecha/hora y zona horaria. La simulación rechaza parámetros
desconocidos, repetidos o inválidos. Las páginas contienen dos registros;
catálogo se ordena por ID, existencias por producto e historial por fecha/ID
descendentes. Sus enlaces `mock:` conservan filtros y no se envían a fetch.

Las opciones de categorías requieren `crear_producto` o `editar_producto`;
las de productos, `registrar_entrada`, `registrar_salida` o `ajustar_inventario`.
El detalle de existencia acepta `consultar_existencias` o `ajustar_inventario`.
Estos selectores no requieren permisos para los listados generales.

### Decimales y operaciones reintentables

`lib/decimales.ts` publica `aEnteroEscalado`, `formatearDecimal` y
`normalizarDecimal`. Validan cadenas sin exponentes/comas, signo, rango,
precisión y cantidades enteras cuando la unidad es `unidad`.
Cantidad/stock: `{ escala: 3, precision: 14 }`; precio:
`{ escala: 2, precision: 12 }`. `unidad` admite `unidad`, `kg` y `litro`.
Los cálculos usan enteros escalados internamente y siempre devuelven cadenas
al contrato; no se serializan bigint ni se calculan saldos con float.

```ts
import { normalizarDecimal } from './lib/decimales'
import { crearOperacionInventario } from './api/operacionInventario'
import { registrarMovimiento } from './features/movimientos/api'
import type { RegistrarMovimientoSolicitud } from './features/movimientos/types'

// Conservar una instancia por formulario, por ejemplo mediante useRef.
const operacion = crearOperacionInventario<
  Omit<RegistrarMovimientoSolicitud, 'clave_operacion'>
>()
const payload = operacion.preparar({
  producto_id: 1,
  tipo: 'entrada',
  cantidad: normalizarDecimal('2', { escala: 3, precision: 14, unidad: 'unidad' }),
  motivo: 'Recepción',
})
await registrarMovimiento(1, payload)
operacion.nueva() // Solo después del éxito o al comenzar otra operación.
```

`generarClaveOperacion()` genera UUID con `crypto.randomUUID()`. `preparar`
conserva UUID y una copia del payload para el reintento manual idéntico;
cambiar datos genera otra clave. Conservar la instancia y los datos ante un
fallo de red; limpiar al cambiar negocio/sesión. No hay reenvíos automáticos.

La simulación compara actor y contenido normalizado por negocio/UUID:
una repetición compatible devuelve el mismo movimiento y fecha con 201, sin
afectar otra vez saldo o versión. Un contenido/actor incompatible devuelve
`409`, `code: 'conflict'`, `errors: {}`. Un ajuste nuevo con versión obsoleta
también devuelve 409; primero se resuelve la idempotencia de un reintento.
El cliente común conserva ese error y ApiFeedback muestra su detalle.
El consumidor puede recargar el saldo y pedir una nueva confirmación manual.

### Semilla, aislamiento y límites

Hay categorías/productos de dos negocios, incluyendo SKU iguales entre
negocios, categoría y producto inactivos, existencias con versión e historial
coherentes. La cuenta ficticia `inactivo` está deshabilitada y no inicia sesión.
Los administradores de negocio reciben los once permisos nuevos (dieciséis en
total); los roles limitados anteriores conservan sus permisos. Administrar la
plataforma no concede acceso implícito a un negocio. Un negocio nuevo recibe
su administrador con los nuevos permisos y catálogo vacío.

`reiniciarMocks()` reinicia fase 1 y fase 2 juntas. `configurarMocks` conserva
latencia, cancelación y escenarios previos; `conflict` fuerza un 409 en la
siguiente solicitud. `empty` solo modifica la respuesta, sin borrar datos.
Las escrituras validan una copia y solo la publican al terminar: los errores
no dejan productos sin existencia, cambios parciales ni historial sin saldo.
Las existencias no tienen POST/PATCH; solo cambian con movimientos y ajustes.
No se permite desactivar categorías con productos activos ni cambiar unidad
de productos con historial. Se comprueban pertenencia, actividad, stock
insuficiente, precisión y versión antes de guardar.

La simulación vive en memoria y serializa sus mutaciones en JavaScript; su
comparación de contenido no implementa un hash criptográfico ni bloqueos de
PostgreSQL. Esto permite desarrollar módulos sin backend y no acredita la
integración ni concurrencia transaccional real de Django/PostgreSQL.

### Verificación de fase 2

```powershell
npm.cmd run test:fase2
npm.cmd test
npm.cmd run lint
npm.cmd run build
```

`tests/verificar-fase2.mjs` comprueba validaciones, filtros/paginación, decimales,
permisos mínimos, actor permitido/denegado, negocio ajeno, cancelación,
idempotencia y conflictos de saldo/versión; compara saldo e historial tras
errores para detectar cambios parciales. Los permisos nuevos se buscan por
código, sin fijar sus IDs. `tests/verificar-http-fase2.mjs` sustituye fetch para
comprobar rutas, query strings, payloads, signal, CSRF y ausencia de reintentos.
`npm.cmd test` incluye ambas pruebas y las regresiones de fase 1.
La integración real se verifica por separado mediante F3, descrita a continuación;
los resultados del mock por sí solos no prueban persistencia real.

## F3 · Integración HTTP real (#57)

Base revisada: `dev` en `d4afe3c`. Incluye F6 (#53, commits `e1b075f`,
`96e4d8f`, `41c4933`, integrado en PR #74), F9 (#56, PR #67) y B3 (#48,
PR #76), además de sus dependencias. B3 conserva sus pruebas propias y no
depende de este verificador frontend.

Desde `backend`, con Python/dependencias y PostgreSQL instalados:

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py --integracion-frontend
```

El comando crea un clúster y una base temporales, aplica migraciones y ejecuta
la suite backend. Después prepara una cuenta temporal de plataforma y arranca
Django y Vite en puertos libres. `tests/verificar-integracion.mjs` renderiza la
aplicación React en jsdom en modo HTTP. Su adaptador de fetch reenvía las
solicitudes por el proxy real de Vite y conserva cookies y Origin; los cuerpos,
estados y errores proceden de Django, sin respuestas de API inventadas.
Las cuentas, roles, negocios y catálogo siguientes se crean mediante los servicios
y formularios reales. Las contraseñas temporales no se imprimen ni se guardan
en documentos; las cuentas demo de mock no se importan a PostgreSQL.

| Caso | Comprobación |
|---|---|
| Fase 1 | Login/CSRF, plataforma, roles, dos modalidades de membresía, último administrador, mínimos, recarga y logout |
| Catálogo | Alta/edición en modales, duplicado con datos conservados y stock inicial cero |
| Inventario | Entrada/salida/ajuste persistidos, saldo insuficiente y conflicto de versión con actualización explícita |
| Respuesta perdida | Django confirma; se interrumpe la entrega al cliente; reintento manual conserva UUID y devuelve el mismo registro |
| CSRF | Se omite una cabecera para obtener el 403 real, se recupera el token y se repite manualmente sin escritura parcial |
| Envío único | Dos submit seguidos y una respuesta retenida producen un único POST; busy bloquea cierre por Escape |
| Permiso mínimo | Crear producto con opciones sin listar catálogo; entrada/ajuste sin listados; historial sin consultar opciones de productos |
| Sin permiso | Escritura denegada y rechazo de acceso a otro negocio; no se elevan roles para ejecutar estas acciones |
| Inactivos | Conservan saldo/historial; un movimiento nuevo falla y un reintento confirmado devuelve el original |
| Contexto ajeno | Producto homónimo en otro negocio; ID ajeno 404/relación ajena 400 y saldo/historial intactos |
| Contexto y sesión | Modal desmontado al cambiar negocio o salir, respuesta anterior descartada y recarga con datos persistidos |

Para las respuestas tardías se retiene el cuerpo real ya recibido de Django;
no se añade latencia a producción ni se supone que abortar HTTP deshace un commit.
Las verificaciones de error comparan saldo, versión e historial antes/después.
Al terminar, un proceso Python con otra conexión consulta los modelos y concilia
todos los deltas con los saldos, cuenta versiones y comprueba que reintento y
doble envío dejaron un solo movimiento. Los servidores y el clúster temporal
se cierran en bloques `finally`, también ante fallos.

Resultado automatizado del 23/11/2026: suite frontend, lint, build y ejecución
React → Vite → Django → PostgreSQL correctas. La suite backend contiene 307
pruebas. La revisión de layout en navegador se registra por separado en
[COMPONENTES.md](COMPONENTES.md); jsdom no acredita apariencia ni layout móvil.

Para repetir la revisión visual con los datos temporales del flujo, definir
`INTEGRACION_PASSWORD` en la terminal con una contraseña exclusivamente de prueba,
sin publicarla ni guardarla en el repositorio, y ejecutar:

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py --integracion-frontend --revision-visual
```

El comando muestra una URL temporal y la cuenta de revisión después de aprobar
las pruebas. Abrir esa URL, usar el valor privado de la variable y revisar los
modales. Pulsar Enter en la terminal al terminar elimina la base temporal.
No usar credenciales de producción para esta variable ni para estas pruebas.

## Fase 3 · Contratos y simulación de ventas (#90)

Base: `dev` en `e572140`, con F1 (#89) integrada por PR #104. Fuentes:
[contrato común](../fase3.md) y [guía frontend](fase3.md). Los tipos únicos
están en `features/ventas/types.ts` y las funciones en `features/ventas/api.ts`.
`ProductoVentaDraft` reutiliza `VentaProductoOpcion`; no hay otro modelo para
el carrito. IDs/versiones son números; cantidades, precios e importes son
cadenas. VentaDetalle conserva snapshots originales al cambiar catálogo/anular.

### Funciones públicas

Prefijo `/api/v1/negocios/{negocioId}/ventas`. Las opciones admiten `signal?`;
las listas añaden `page?` y filtros declarados. Se usa el cliente central mock/http.

| Función | Método/ruta | Respuesta y permiso |
|---|---|---|
| `listarProductosVentaOpciones(negocioId, opciones?)` | GET `/productos/opciones/` | Pagina<VentaProductoOpcion>; registrar_venta; search/page |
| `obtenerProductoVenta(negocioId, productoId, opciones?)` | GET `/productos/{id}/` | VentaProductoOpcion; registrar_venta |
| `registrarVenta(negocioId, input, opciones?)` | POST `/` | 201 VentaDetalle; registrar_venta |
| `listarVentas(negocioId, opciones?)` | GET `/` | Pagina<VentaResumen>; listar_ventas; search/estado/desde/hasta/page |
| `obtenerVenta(negocioId, ventaId, opciones?)` | GET `/{id}/` | VentaDetalle; cualquiera de los tres permisos |
| `anularVenta(negocioId, ventaId, input, opciones?)` | POST `/{id}/anulacion/` | 200 VentaDetalle; anular_venta |
| `listarMovimientosVenta(negocioId, ventaId, opciones?)` | GET `/{id}/movimientos/` | Pagina<MovimientoVenta>; cualquiera de los tres permisos; solo page |

Las opciones no exigen permisos de catálogo/existencias/listar ventas. Incluyen
stock cero y excluyen producto/categoría inactivos; detalle de opción
inactivo/ajeno/inexistente da 404. La búsqueda de opciones por nombre/SKU se
resuelve antes de paginar. Ventas: fecha/ID descendentes; detalles: ID;
vínculos: fecha/ID de movimiento ascendentes. Páginas de 2, enlaces mock con
filtros conservados; incrementar page con la función tipada, no seguir URLs mock.

Filtros mediante URLSearchParams: desde inclusivo, hasta exclusivo, con zona
horaria y desde < hasta. Parámetros desconocidos/repetidos o inválidos dan 400;
page inválida/fuera de rango da 404. No hay PATCH/DELETE de ventas: 405 común.
Registro/anulación tienen inputs separados y estrictos, también dentro de
líneas. No enviar actor, tenant, stock, total, subtotal, estado ni auditoría.
Errores planos `detalles.N.producto_id`, `detalles.N.cantidad`,
`detalles.N.precio_unitario_esperado` se mapean según el snapshot enviado con
`erroresLineaVenta`. Un 409 usa `conflict` y `errors: {}`.

### Importes y reintentos manuales

`lib/decimales.ts` añade `subtotalVenta(cantidad, precioUnitario, unidad?)`
y `totalVenta(subtotales)`. Usan enteros escalados: HALF_UP una vez por línea,
suma de subtotales ya redondeados y límites Decimal(14,3), Decimal(12,2) y
Decimal(14,2). Precio/total cero son válidos. No hay float ni bigint en respuestas.
El cálculo frontend es informativo; el importe definitivo procede del servidor.

`features/ventas/draft` publica `solicitudDesdeDraft`, `crearOperacionVenta` y
`crearOperacionAnulacion`. Conservar una instancia por formulario/contexto y,
para anular, por venta seleccionada; descartarla al cambiar negocio/sesión.

```ts
import { crearOperacionVenta } from './features/ventas/draft'
import { registrarVenta } from './features/ventas/api'

// Conservar la instancia, por ejemplo mediante useRef dentro del formulario.
const operacion = crearOperacionVenta()
const payload = operacion.preparar({
  observaciones: '',
  detalles: [{ producto_id: 1, cantidad: '1.000', precio_unitario_esperado: '12.50' }],
})
const venta = await registrarVenta(1, payload)
// Mostrar ID/estado/total canónicos; limpiar el borrador solo tras éxito.
operacion.nueva()
```

`preparar` valida/normaliza, genera UUID y congela profundamente el payload.
Entrada equivalente (cantidades/precios normalizados, textos recortados, líneas
reordenadas) conserva UUID y snapshot ORIGINAL, incluido su orden para errores.
Cambiar carrito/precio esperado/observaciones/motivo genera otra operación;
`nueva()` descarta la anterior. Para el carrito:
`preparar(solicitudDesdeDraft(provider.snapshot()))`. Para anular, conservar
`crearOperacionAnulacion()` y llamar `preparar({ motivo })`.

Ante red/CSRF conservar instancia/payload y permitir retry manual idéntico; no
repetir POST automáticamente. Un 409 requiere revisión explícita, sin aceptar
precios ni confirmar de nuevo automáticamente. Misma clave con otro actor o
contenido da conflicto. El registro reintentado tras anular devuelve la misma
venta actualizada, sin otra salida. Registro/anulación tienen espacios de
claves separados, únicos por negocio; cada reintento exige autorización actual.

### Inventario compartido y semilla

`mocks/services/almacen.ts` mantiene un único estado de inventario y ventas.
Fases 2/3 operan sobre copias síncronas que se publican completas solo tras
éxito. Precio, stock, segunda línea, importe o excepción fallidos no dejan
encabezados, líneas, vínculos, movimientos ni saldos parciales. No se llama al
endpoint manual ni se conceden permisos de movimientos para vender/anular.

Cada línea confirmada genera salida, UUID interno independiente, vínculo y
aumento de versión. Anular crea entradas compensatorias conservando importes,
snapshots y auditoría, incluso con producto/categoría posteriormente inactivos.
Desbordamiento en una línea revierte toda la anulación. No hay segunda anulación
con otra clave. Consultas posteriores de fase 2 ven los mismos saldos/movimientos.

La semilla conserva las seis cuentas ficticias y los dos negocios anteriores:

- Tienda mantiene catálogo/saldos originales y comienza sin ventas.
- Ferretería tiene una venta confirmada y otra anulada con vínculos. El producto
  homónimo conserva saldo `3.500`, con cinco movimientos históricos y versión 5
  conciliados desde cero.
- Ferretería incluye roles nuevos `Solo registrar_venta`, `Solo listar_ventas`
  y `Solo anular_venta`, sin asignación automática. Incorporar cuentas de prueba
  mediante membresías para reproducir cada permiso mínimo.
- Administradores predefinidos tienen 19 permisos de negocio, también en negocios
  nuevos. Roles limitados anteriores y plataforma conservan sus permisos.
- La cuenta inactiva anterior sigue deshabilitada. No se persisten ventas,
  contraseñas o carritos en el navegador.

`reiniciarMocks()` restablece identidad/inventario/ventas juntos. Se conservan
escenarios empty/conflict/csrf_failed y cancelación; abortar después de un commit
no acredita rollback. La simulación serializa en JavaScript y compara contenido
canónico; no prueba bloqueos PostgreSQL ni el hash/servicio real de Django.

### Verificación de F2

```powershell
npm.cmd run test:ventas-api
npm.cmd run lint
npm.cmd run build
npm.cmd test
```

`tests/verificar-ventas-api.mjs` comprueba mock y HTTP con fetch sustituido: siete rutas,
query strings, payloads, cookies/CSRF/204, señales y errores 400/403/404/409 sin
retry automático. Incluye HALF_UP/límites, reintentos reordenados, actor/tenant,
permiso mínimo/denegado/revocado, precio cambiado, inactivos, segunda línea
inválida, excepción tras primer delta y reversión fuera de rango. Compara saldo,
versión, historial, ventas y vínculos antes/después de errores. La suite incluye
regresiones de fases 1/2 y de la base #89.

Esta entrega no implementa pantallas F4–F9 ni modifica OpenAPI/backend. La
integración HTTP real y revisión visual de ventas corresponden a F3 (#97)
después de sus dependencias; mock/fetch sustituido no acreditan PostgreSQL real.

Resultado del 26/11/2026: `npm.cmd run test:ventas-api`, `npm.cmd run lint`,
`npm.cmd run build` y `npm.cmd test`, correctos. Las regresiones consultan el
catálogo de permisos y la versión real de la semilla, sin fijar los antiguos
16 permisos o versión 1 de Ferretería. No se retiraron pruebas de acceso denegado.

## Cierre HTTP de ventas y revisión integrada (#97/#116)

El alcance limitado de F2 descrito arriba corresponde a su entrega histórica.
F3 está integrado mediante PR #115. Desde `backend`,
`tools/verificar_postgres.py --integracion-frontend` ejecuta las pruebas Django,
`frontend/tests/verificar-integracion.mjs` y el bloque
`frontend/tests/verificar-ventas-integracion.mjs` contra servidores reales y
PostgreSQL temporal; no sustituye respuestas para inventar persistencia.

El flujo comprueba HALF_UP multilínea, roles registrar/listar/anular separados,
stock insuficiente, precio 409, catálogo inactivo, CSRF, pérdida de respuesta
después del commit, reintentos manuales y doble envío, detalle/vínculos,
recarga y cambios de negocio/sesión con respuestas tardías. Otro proceso
concilia seis ventas, cinco anulaciones, trece vínculos, snapshots y saldos.

La revisión #116 conserva el cuerpo y UUID de reintento y toma de ese cuerpo
el orden de los índices `detalles.N.campo`. El borrador es la única fuente de
los avisos del selector. Retirar una línea en conflicto, después de revisar
precios, no bloquea las restantes ni acepta precios automáticamente.

Regresiones DOM en `tests/verificar-ventas-confirmacion-dom.mjs` y
`tests/verificar-ventas-selector-dom.mjs`, incluidas en `npm.cmd test`.
La evidencia de navegador se registra separadamente en
[COMPONENTES.md](COMPONENTES.md#revisión-integrada-de-fase-3-116).
