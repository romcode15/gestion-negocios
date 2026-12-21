# Negocios y sucursales · #169

Un negocio existente conserva su ID y sus datos y se presenta como **Principal**.
Su administrador puede crear locales desde **Sucursales**, sin intervención del
superadministrador. Cada sucursal mantiene productos, configuración, inventario,
ventas y miembros independientes. Esta entrega no comparte catálogos ni realiza
transferencias o reportes consolidados entre locales.

## Roles y acceso

| Rol predefinido | Alcance |
|---|---|
| Superadministrador | Registra negocios principales y sus administradores. Sus permisos de plataforma no conceden acceso operativo a los locales. |
| Administrador de negocio | Administra su sede principal y hereda acceso operativo a sus sucursales. Lista y crea sucursales desde la principal. |
| Administrador de sucursal | Opera su local con los 28 permisos de catálogo, configuración, inventario, ventas y miembros. No lista ni crea sucursales. |

`listar_sucursales` y `crear_sucursal` se agregan al administrador predefinido de
la matriz (30 permisos en total). No aparecen en permisos delegables y no se
pueden guardar en roles personalizados o de sucursal. Para nombrar otro
administrador general se asigna el rol predefinido de la matriz, siguiendo las
reglas de delegación y conservación del último administrador.

La membresía de un administrador local solo autoriza su local. Puede tener otras
membresías independientes, con distintos roles, usando la misma cuenta.

El acceso general se resuelve en cada petición desde la membresía de la matriz;
no se copian membresías del propietario a las sucursales. Cambiar su rol o
desactivar su membresía elimina la herencia. Desactivar su cuenta también la
bloquea, incluso con un contexto previamente capturado. Los permisos heredados
están limitados por los permisos actuales del rol general y los del rol local.
Las membresías locales otorgadas explícitamente siguen sus propias reglas.

Ventas, archivos y transiciones reconocen también la relación del administrador
con la matriz para registrar al actor heredado. Esa relación histórica no
autoriza operaciones: los servicios comprueban los permisos vigentes. Los
registros y sus autores se conservan después de revocar el rol general.

Si la matriz está inactiva, ninguno de sus locales puede operarse. Un local
inactivo tampoco se publica como contexto autorizado de sesión. La API vuelve
a validar pertenencia y permisos en todas las rutas existentes, incluyendo
lecturas, archivos privados, escrituras, ventas y anulaciones.

El último Administrador de sucursal activo no se puede degradar. Primero se
asigna otro administrador local. El acceso general heredado no sustituye esa
responsabilidad local ni genera una fila adicional en el listado de miembros.

## Modelo y actualización

`Negocio` conserva la frontera operativa identificada por `negocio_id`:

- `matriz_id = null`: sede principal; todos los registros previos mantienen este valor.
- `matriz_id = <id principal>`: sucursal directa. No se permiten sucursales anidadas ni cambiar la matriz de un local existente.
- `direccion`: texto opcional, hasta 250 caracteres.
- `clave_creacion` y `huella_creacion`: campos internos del alta idempotente; nunca se publican en los DTO.

El nombre de sucursal es único por matriz sin distinguir mayúsculas. Tampoco
puede repetir el nombre de la principal. Dos negocios diferentes pueden tener
locales con el mismo nombre. La clave de creación es única por matriz.

Actualizar el backend antes de iniciar las pantallas nuevas:

```powershell
cd backend
.\.venv\Scripts\python.exe manage.py migrate
```

Las migraciones son aditivas. No mueven productos, stock, ventas, credenciales o
membresías. Los permisos nuevos solo se agregan a administradores generales
predefinidos, conservando los permisos e IDs de los demás roles. No se necesita
reiniciar el seeder. La reversión del modelo se rechaza si ya existen sucursales,
para evitar perder sus relaciones con la matriz.

## Contrato HTTP

Base: `/api/v1/negocios/{negocio_id}/sucursales/`. El ID de la ruta debe ser el de
la principal. Requiere sesión y, para POST, CSRF. No se acepta `matriz_id`,
`tipo`, `rol_id` ni privilegios enviados por el cliente.

| Método | Resultado |
|---|---|
| GET | Lista paginada de la principal y todas sus sucursales, incluidas las inactivas, ordenadas por ID. Dos registros por página. Solo `listar_sucursales` en la matriz. |
| POST | Crea local, configuración básica, rol local y membresía de administrador en una sola transacción. Solo `crear_sucursal` en la matriz. Devuelve 201, también al repetir una operación confirmada. |

Ejemplo usando una cuenta activa existente:

```json
{
  "nombre": "Tienda Hugo 2",
  "direccion": "Dirección ficticia del segundo local",
  "username": "administrador_local",
  "crear_cuenta": false,
  "clave_operacion": "a49ea77b-684f-4c73-b219-40c9dc778c53"
}
```

Para una cuenta nueva, enviar `crear_cuenta: true` y `password`, sujeto a los
validadores de Django. Para una cuenta existente, omitir `password`; sus
credenciales y otros accesos no se modifican. `direccion` puede omitirse o quedar
vacía. El tipo del local se hereda de la matriz y el rol se asigna en el servidor.

Respuesta de local: `{id, nombre, tipo, activo, direccion, matriz_id}`. Para la
principal, `matriz_id` es null. GET mantiene el sobre `{count, next, previous,
results}` del resto de la API.

- 400: campos desconocidos/inválidos, nombre repetido, cuenta inexistente/inactiva, contraseña inválida o contraseña enviada para una cuenta existente. No deja cuentas ni locales parciales.
- 403: sesión, CSRF, permisos, matriz/local inactivo, ID ajeno o intento desde una sucursal, incluso por el administrador general.
- 409 `conflict`: la misma clave fue utilizada con otro cuerpo. Requiere revisar la solicitud, sin reintentos automáticos con una clave nueva.

Conservar cuerpo y UUID tras una respuesta incierta. El mismo cuerpo y clave
devuelve el local ya creado, sin duplicar usuarios, roles o membresías ni
restaurar nombres/credenciales editados después. El servidor serializa las altas
por matriz y comprueba de nuevo los permisos tras adquirir el bloqueo. La huella
interna usa HMAC de Django; la contraseña no se almacena como texto en el local.

`GET /api/v1/auth/me/` y el login agregan a cada contexto de negocio:

```json
{
  "id": 24,
  "nombre": "Tienda Hugo 2",
  "rol_id": 31,
  "permisos": ["listar_productos", "crear_producto"],
  "matriz_id": 12,
  "matriz_nombre": "Tienda Hugo",
  "acceso_heredado": true
}
```

Es un ejemplo abreviado de permisos, no IDs fijos. La principal devuelve
`matriz_id`/`matriz_nombre` null y `acceso_heredado: false`. El contexto heredado
publica el rol operativo de la sucursal. La plataforma lista negocios principales;
las sucursales se consultan dentro de su matriz.

## Frontend y comprobación manual

1. Actualizar Django con `migrate` y levantar backend y Vite según sus README.
2. Entrar con un Administrador de negocio; el seeder permite usar `seed_admin_tienda` y la contraseña elegida localmente.
3. Abrir **Sucursales → Crear sucursal**. Elegir cuenta nueva o existente por nombre de usuario; no requiere consultar el catálogo global de usuarios.
4. Crear el local. El selector **Local activo** se actualiza sin volver a iniciar sesión y conserva la principal seleccionada. Usar **Abrir local** o seleccionar el local.
5. Entrar con la cuenta local. Debe ver las operaciones de su sucursal y carecer del módulo Sucursales y del panel de plataforma.

El modal usa `FormModal`, validación por campo, foco, envío único y bloqueo de
cierre mientras guarda. Un error conserva los datos y la clave del mismo cuerpo.
Cambiar el cuerpo genera otra clave. No se persisten contraseñas ni formularios
en el almacenamiento del navegador. Al cambiar de contexto se descartan las
respuestas tardías; una operación confirmada en el servidor puede seguir
existiendo y se consulta nuevamente desde su matriz.

Si el alta se confirmó pero falla la lectura de sesión, el local sigue guardado.
**Actualizar accesos** reintenta esa lectura; no vuelve a crear el local. El
selector solo habilita contextos autorizados por el servidor.

## Verificaciones reproducibles

Reglas al ampliar este módulo: autorizar con `resolver_contexto_negocio`, nunca
con el comprobador de relación histórica; no copiar membresías del propietario;
y mantener las consultas limitadas al local del contexto. Una migración que agregue
permisos operativos debe actualizar ambos administradores predefinidos. Los
permisos exclusivos de gestión general deben permanecer fuera del rol local.

Con dependencias de Python, PostgreSQL y `npm.cmd ci` preparados:

```powershell
# Desde backend: permisos, aislamiento, idempotencia, concurrencia y upgrade.
.\.venv\Scripts\python.exe tools/verificar_postgres.py api.sucursales.tests negocios.tests.test_migracion_sucursales api.auth.tests api.roles.tests api.membresias.tests api.common.test_schema

# App completa con HTTP real (requiere Node y dependencias frontend).
.\.venv\Scripts\python.exe tools/verificar_postgres.py tests.integration.http_sucursales

# Regresión general, integración F1–F4 y seeder sin modificar la DB personal.
.\.venv\Scripts\python.exe tools/verificar_postgres.py --procesos 2 --integracion-frontend --seed-desarrollo

# Desde frontend.
npm.cmd run lint
npm.cmd run build
npm.cmd test
```

El recorrido nuevo prueba cuentas nuevas/existentes, errores, doble envío,
respuesta perdida/replay, paginación, actualización de accesos, selección de local,
respuesta tardía y denegación al administrador local. Es una comprobación
funcional DOM/HTTP; la revisión visual de uso conserva su alcance de fase 5.
