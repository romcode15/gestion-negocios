# API tipada y cliente HTTP

## Equipo, planes y paginación

`Equipo y accesos` mantiene las relaciones usuario/local/rol. `Membresías y
planes` presenta los paquetes mensuales desde `features/suscripciones/api.ts`:
GET `/negocios/{id}/suscripcion/` devuelve `{planes,solicitud}` y POST envía
`{plan_id}`. La respuesta 201 es una solicitud pendiente, nunca un pago.
Precios como cadenas decimales, cookies/CSRF y cancelación comunes. Véase
[PLANES.md](PLANES.md) para propuesta, permisos y preparación.

El transporte solicita `page_size=40`; la tabla compartida presenta 10 filas y
navega localmente dentro del bloque. El carrito admite enteros positivos y
muestra `1`, conservando el payload decimal exacto `1.000`. Omite la columna
de unidad y mantiene las conversiones e históricos del contrato de ventas.

## Sucursales · #169

`features/sucursales/api.ts` consume GET/POST
`/negocios/{negocio_id}/sucursales/` desde la principal. El alta usa un UUID
estable por cuerpo, cuenta nueva/existente y el rol asignado por el servidor.
La sesión agrega `matriz_id`, `matriz_nombre` y `acceso_heredado`; el selector se
actualiza mediante `store.actualizarSesion()`, conservando el local activo.
Campos, errores, permisos y ejemplos: [contrato de sucursales](../backend/SUCURSALES.md).

## Ejecución HTTP única · Fase 4 / #132

Base: `origin/dev` en `8742c86`, cierre B4 #123 integrado mediante PR #156.
`src/api/client.ts` consume exclusivamente `httpTransport`. No hay selector
de modo, cuentas ficticias, reinicio de simulador ni fallback operativo.
Preparar Django/PostgreSQL con [el seeder](../backend/SEED_DESARROLLO.md):
`migrate`, `seed_desarrollo --confirmar-desarrollo` y `--ampliar-fase4` para
los escenarios ampliados. Usar cuentas `seed_admin_*`; la contraseña se elige
localmente. Los IDs se obtienen de la API, nunca se fijan ni se lee el manifiesto
desde las pantallas. Los dobles de pruebas viven exclusivamente en
`tests/doubles/`; su inyección se configura en `tests/helpers/vite.mjs`.

Todas las llamadas usan `/api/v1`, cookies de sesión, `AbortSignal` y errores
`ApiException`. Antes del login se obtiene CSRF; cada escritura lee de nuevo
`csrftoken`. `csrf_failed` renueva el token y conserva el error para reintento
manual: nunca repite una mutación. `204` no se interpreta como JSON.
`not_authenticated` limpia el contexto mediante los eventos comunes.
El cliente rechaza rutas externas o que escapen del prefijo de API.

No se guardan datos operativos ni credenciales en localStorage/sessionStorage.
El tema visual es la única preferencia persistida del frontend.

## Contratos públicos nuevos para Diana y Kelvin

Tipos únicos en el módulo dueño; `types.ts` reexporta los contratos de atributos,
presentaciones/archivos y lotes. Cantidades/precios/factores son strings,
fechas son strings y versiones/IDs son números seguros. Los campos de lectura
son obligatorios incluso cuando su valor puede ser `null`; omitir un campo en
PATCH conserva su valor. Las funciones devuelven `Promise` del recurso indicado.

Convención: listados `(negocioId, { page?, signal?, ...filtros }?)`;
detalle `(negocioId, id, { signal? }?)`; alta `(negocioId, input, opciones?)`;
PATCH agrega `id` antes de `input`. En colecciones hijas se agrega primero
el ID del padre: categoría, producto o venta. No seguir enlaces de otros
orígenes: solicitar otra página con la función tipada. Tamaño de página: 2.

| Import `features/.../api` | Funciones | Respuesta |
|---|---|---|
| `configuracion` | `obtenerConfiguracionProductos`, `actualizarConfiguracionProductos` | `ConfiguracionProductos`; PATCH incluye `version_esperada` |
| `marcas` | `listarMarcas`, `obtenerMarca`, `crearMarca`, `actualizarMarca`, `listarMarcasOpciones` | `Marca` o `Pagina<Marca>` |
| `fabricantes` | `listarFabricantes`, `obtenerFabricante`, `crearFabricante`, `actualizarFabricante`, `listarFabricantesOpciones` | `Fabricante` o `Pagina<Fabricante>` |
| `categorias` | `listarAtributos`, `obtenerAtributo`, `crearAtributo`, `actualizarAtributo`, `listarAtributosOpciones` | `DefinicionAtributo` o su página; recibe `categoriaId` |
| `productos` | `obtenerProductoOperacion(negocioId, productoId, opciones?)` | `ProductoOperacion` sin precios; permisos de entrada/salida/ajuste |
| `productos` | `listarPresentaciones`, `obtenerPresentacion`, `crearPresentacion`, `actualizarPresentacion`, `listarPresentacionesOpciones` | `Presentacion` o su página; recibe `productoId` |
| `productos` | `listarArchivosProducto`, `obtenerArchivoProducto`, `subirArchivoProducto`, `actualizarArchivoProducto` | `ArchivoProducto` o su página; recibe `productoId` |
| `productos` | `descargarArchivoProducto(negocioId, productoId, archivoId, opciones?)` | `Blob` autenticado; los errores siguen siendo `ApiException` |
| `existencias` | `listarLotes`, `obtenerLote` | `LoteSaldo` o su página; recibe `productoId` |
| `existencias` | `listarVencimientos` | `Pagina<LoteSaldo>` |
| `existencias` | `obtenerTransicionLotes`, `transicionarLotes` | `TransicionLotes`; recibe `productoId` |
| `ventas` | `listarLotesDevolucionOpciones(negocioId, ventaId, detalleId, opciones?)` | Página de ID/producto/código/fecha; solo `anular_venta` |

Catálogos, presentaciones y archivos filtran por `search,activo`; atributos
agregan `tipo,obligatorio`. Opciones activas no admiten `activo=false`.
Productos agregan `marca_id,fabricante_id,control_lotes,control_vencimiento,
codigo_barras`. Lotes: `search,estado,con_stock`; vencimientos agregan
`producto_id,categoria_id`. `URLSearchParams` conserva `false`, cero y texto
con caracteres especiales. Las opciones operativas no exigen listados generales.

`ValorAtributo` discrimina booleano frente a texto/decimal/selección. El cuerpo
contiene solo `{atributo_id,valor}`, sin enviar el discriminante al servidor;
un opcional vacío se omite y `false` sigue siendo un valor válido.

### Diferencias detectadas entre especificación B1 y API integrada

El backend integrado admite `valor:null` para archivar un atributo existente
y `archivar_atributos_anteriores:true` al cambiar de categoría con valores.
El contrato común indica omitir opcionales vacíos y rechaza null. Este cliente
publica la confirmación explícita de archivo de categoría que exige la API,
y mantiene el input de valor sin null según B1. La pantalla incorporada en #137
omite opcionales vacíos y solicita confirmación para archivar los atributos al
cambiar de categoría. La diferencia sobre `valor:null` sigue registrada para
coordinar contrato/OpenAPI con Romel y Henry: este cierre no añade el envío de
null ni un comportamiento implícito de borrado de valores.

### Multipart, descarga y ciclo de vida

`subirArchivoProducto` recibe `{ archivo: File, tipo, clave_operacion }` y crea
FormData con esos tres campos. No fija Content-Type: el navegador genera el
boundary. JSON conserva `application/json` y el mismo manejo de CSRF/errores.
Una carga fallida no borra el producto ni muestra éxito. Conservar archivo,
clave y payload para el reintento manual de una operación incierta.

La descarga se solicita por IDs al endpoint privado, sin URL pública en el DTO.
Para preview usar `crearArchivoTemporal(blob, { signal })` de `api/archivos`;
devuelve `{ url, liberar }`. Llamar `liberar()` al reemplazar/cerrar/desmontar,
y pasar el signal del contexto para revocar al cambiar negocio o sesión.
Es idempotente. Para documentos, usar un enlace de descarga; no insertar HTML
del archivo en la página. No persistir Blob/ObjectURL en almacenamiento local.

```ts
import { descargarArchivoProducto } from './features/productos/api'
import { crearArchivoTemporal } from './api/archivos'

// Dentro de un consumidor con IDs de la API y signal del contexto actual:
const blob = await descargarArchivoProducto(negocioId, productoId, archivoId, { signal })
const temporal = crearArchivoTemporal(blob, { signal })
// Usar temporal.url en <img> o <a download>; liberar también en el cleanup:
temporal.liberar()
```

### Precisión, snapshots y reintentos

`lib/decimales` conserva validación y HALF_UP exactos: cantidad 14/3,
precio 12/2 y factor/atributo decimal 18/6. La unidad cerrada incluye
`unidad,kg,g,litro,ml,m,cm,mm,m2,m3`. Los helpers de operación conservan UUID
y payload por intento; abortar una petición no demuestra rollback.
Un 409 exige revisión explícita, sin recargar y reenviar automáticamente.

Inventario agrega cantidades operativas, equivalentes base y asignaciones por
lote. Ventas agrega versión de configuración, presentación/factor/unidad
esperados, snapshots, origen y requisitos de devolución histórica. Las
ampliaciones de entrada son opcionales para conservar compatibilidad F2/F3;
los nuevos formularios F4 deben enviar los valores esperados conforme a B1.
Esta base no implementa las pantallas de #133–#143 ni calcula FEFO en React.

### Verificación reproducible

Desde `frontend/`: `npm.cmd run test:http-fase4`, `npm.cmd test`,
`npm.cmd run lint`, `npm.cmd run build`. Las regresiones usan dobles de test;
las pruebas HTTP unitarias sustituyen fetch. No constituyen evidencia de BD.

Desde `backend/`:
`.\.venv\Scripts\python.exe tools/verificar_postgres.py --integracion-frontend --seed-desarrollo`
y `node tools/verificar_swagger.mjs`. El verificador usa PostgreSQL/Django
temporales, el cliente HTTP de producción y el seeder v1 + ampliaciones.
Los resultados ejecutados se registran en el PR, sin credenciales.

Resultados de esta entrega:

- Lint, build y suite frontend aprobados; `test:http-fase4` verifica los nuevos
  contratos, multipart/JSON, red sin fallback, errores, cancelación y ObjectURL.
- Suite PostgreSQL: 717 pruebas, sin fallos; una omitida porque Windows no
  permite crear el enlace simbólico de ese escenario de almacenamiento.
- React DOM → Vite → Django → PostgreSQL: regresiones F1–F3 aprobadas y carga
  PNG por API de producto, replay con mismo ID, descarga de bytes idénticos,
  rechazo de producto ajeno, permiso mínimo y sesión cerrada comprobados.
- Seeder v1: 200 productos y 40 ventas, 10 anuladas; ampliado: 214 productos,
  49 ventas, 13 anuladas y 80 lotes. Descarga autenticada con SHA-256 verificada;
  conciliación desde otro proceso, v1 preservado y replay sin escrituras.
- `node tools/verificar_swagger.mjs`: aprobado. No se afirma revisión visual;
  esta entrega corresponde al transporte y contratos de #132.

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


## Catalogo e inventario de fases anteriores

| Módulo | Funciones públicas | Ruta y filtros de listado |
|---|---|---|
| categorías | `listarCategorias`, `obtenerCategoria`, `crearCategoria`, `actualizarCategoria` | `/categorias/`, `search`, `activo`; detalle/PATCH `/{id}/` |
| categorías | `listarCategoriasOpciones` | `/categorias/opciones/`, `search` |
| productos | `listarProductos`, `obtenerProducto`, `crearProducto`, `actualizarProducto` | `/productos/`, `search`, `categoria_id`, `activo`; detalle/PATCH `/{id}/` |
| productos | `listarProductosOpciones` | `/productos/opciones/`, `search` |
| existencias | `listarExistencias`, `obtenerExistencia` | `/existencias/`, `search`, `categoria_id`, `activo`, `bajo_minimo`; detalle `/{producto_id}/` |
| movimientos | `listarMovimientos`, `registrarMovimiento` | `/movimientos/`, `search`, `producto_id`, `tipo`, `desde`, `hasta` |
| movimientos | `registrarAjuste` | POST `/ajustes/` |

## Ventas

Prefijo `/api/v1/negocios/{negocioId}/ventas`.

| Función | Método/ruta | Respuesta y permiso |
|---|---|---|
| `listarProductosVentaOpciones(negocioId, opciones?)` | GET `/productos/opciones/` | Pagina<VentaProductoOpcion>; registrar_venta; search/page |
| `obtenerProductoVenta(negocioId, productoId, opciones?)` | GET `/productos/{id}/` | VentaProductoOpcion; registrar_venta |
| `registrarVenta(negocioId, input, opciones?)` | POST `/` | 201 VentaDetalle; registrar_venta |
| `listarVentas(negocioId, opciones?)` | GET `/` | Pagina<VentaResumen>; listar_ventas; search/estado/desde/hasta/page |
| `obtenerVenta(negocioId, ventaId, opciones?)` | GET `/{id}/` | VentaDetalle; cualquiera de los tres permisos |
| `anularVenta(negocioId, ventaId, input, opciones?)` | POST `/{id}/anulacion/` | 200 VentaDetalle; anular_venta |
| `listarMovimientosVenta(negocioId, ventaId, opciones?)` | GET `/{id}/movimientos/` | Pagina<MovimientoVenta>; cualquiera de los tres permisos; solo page |
## Cierre HTTP de fase 4 · #135

El recorrido real, preparación y límites de evidencia están en
[CIERRE_FASE4.md](CIERRE_FASE4.md). Se ejecuta mediante
`backend/tools/verificar_postgres.py --integracion-frontend --seed-desarrollo`.
Las pantallas siguen utilizando únicamente HTTP.

`leerTodasLasPaginas` se importa de `src/api/pagination.ts`: recibe una función
tipada `(page: number) => Promise<Pagina<T>>` y un `AbortSignal` opcional.
Recorre números de página en la función del módulo; no sigue URLs arbitrarias
de `next`. Descarta cancelaciones y detecta enlaces repetidos/páginas vacías
inconsistentes. Se usa para opciones completas, no para eliminar la paginación
visible de las tablas.

Las opciones de devolución histórica usan la respuesta de Django
`{ id, producto_id, codigo, fecha_vencimiento }`. No incluyen saldo sugerido ni
un campo `lote_id`: este último pertenece al cuerpo de asignación elegido por
la persona. La anulación conserva `asignaciones_historicas` y su clave para
reintentar exactamente la misma operación; cambiar el cuerpo genera otra clave.
