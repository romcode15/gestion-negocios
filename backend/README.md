# Backend · Gestión de Negocios

API con Django REST Framework, PostgreSQL y sesiones de Django. Para instalar Python, preparar PostgreSQL y configurar .env, seguir el [README principal](../README.md).

La [guía de sucursales](SUCURSALES.md) explica el alta desde el negocio, el nuevo
Administrador de sucursal y el acceso heredado del administrador general.
Después de actualizar, ejecutar `manage.py migrate` antes de usar la pantalla.

## Actualizar el entorno

Swagger está configurado y versionado dentro del proyecto. No se instala globalmente en Windows. Cada integrante necesita instalar las dependencias en su propio entorno virtual, como el resto de Django; no debe repetir la configuración de Swagger.

Desde la raíz del repositorio, con tus cambios guardados en su rama:

```powershell
git switch dev
git pull --ff-only origin dev
cd backend
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py check
```

Si todavía no existe .venv o .env, prepararlos primero según el README principal. Nunca sobrescribir un .env existente con valores de otro integrante.

Al actualizar una base de fase 1, `migrate` aplica la migración nueva de permisos de fase 2. Agrega once permisos de negocio y los asigna a los administradores de negocio predefinidos existentes; conserva roles personalizados y los permisos de plataforma. Los negocios nuevos reciben el mismo catálogo mediante la preparación idempotente existente. No editar migraciones aplicadas ni otorgar permisos manualmente a todos los roles.

La base de fase 3 agrega `ventas.0001_initial` y
`accesos.0003_permisos_fase3`. El mismo `migrate` crea las tablas de venta,
detalle, anulación y vínculos y prepara `registrar_venta`, `listar_ventas` y
`anular_venta`: ese incremento completa 19 permisos de negocio en los administradores
predefinidos. La base F4 agrega los nueve siguientes, como se explica más abajo.
Conserva roles personalizados y permisos de plataforma.
No asumir IDs fijos del catálogo de permisos ni usar las cuentas mock en Django.
Las operaciones de ventas están implementadas y aparecen en Swagger.

El servicio de confirmación B2 (#81) ya está implementado para su consumo por
los módulos HTTP, junto con `ventas.services.anulacion.anular_venta` de B7.
La [guía backend](fase3.md) documenta firmas, validación e idempotencia.
Para verificar únicamente el servicio de confirmación en
PostgreSQL temporal:

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py ventas.tests.test_confirmacion
```

POST `ventas/` responde 201 al confirmar o repetir una venta autorizada.
POST `ventas/{venta_id}/anulacion/` responde 200 al anular o repetir su anulación.

Las ampliaciones de ventas de fase 4 (#122) incorporan presentaciones, descuento
de cantidad base, FEFO y devolución al lote original. Las ventas anteriores
mantienen sus datos y sus claves de reintento. Consultar
[ventas F4 y comprobación manual](VENTAS_FASE4.md), incluido el procedimiento
para anular una venta histórica cuyo producto comenzó a controlar lotes.

## Base técnica de fase 4 · #121

Después de actualizar `dev`, ejecutar el mismo `manage.py migrate` del inicio. Las migraciones `catalogo.0002_base_fase4`, `catalogo.0003_configuracion_inicial`, `inventario.0002_base_fase4`, `ventas.0002_base_fase4` y `accesos.0004_permisos_fase4` agregan configuración básica, catálogos opcionales, presentaciones/archivos privados, lotes y snapshots sin reemplazar datos existentes. Los administradores predefinidos reciben **28 permisos**; los roles personalizados del seeder mantienen sus permisos mínimos.

Las capacidades empiezan deshabilitadas y los productos/ventas anteriores conservan unidades, cantidades, precios, huellas e historial. Sobre esta base, #124–#126 y #128–#130 agregan las APIs de catálogo e inventario ampliados, y #122 incorpora ventas por presentación/lote. Swagger documenta las rutas implementadas. Imports, firmas, estado, propiedad y pruebas: [guía backend F4](fase4.md).

El [cierre backend de fase 4 · #123](CIERRE_FASE4.md) reúne el flujo HTTP real,
permisos mínimos, archivos privados, auditoría de inventario/ventas y preparación
desde una copia limpia. `--seed-desarrollo` ahora comprueba primero v1 y después
`--ampliar-fase4`: **214 productos, 49 ventas/13 anuladas y 80 lotes**, conservando
la carga anterior. PostgreSQL y los archivos privados usan carpetas temporales;
no se requiere `.env` para ejecutar el verificador. La integración del cierre
en `dev` habilita el trabajo de frontend #132.

El almacenamiento privado usa `backend/private_media/`, excluido de Git, o una ruta absoluta en `DJANGO_PRIVATE_MEDIA_ROOT`. No agregar un servidor público de MEDIA. Los uploads/descargas autenticadas y validación del contenido se implementan en #126. El seeder v1 se conserva; sus pasos futuros usan `desarrollo.ampliaciones.aplicar_paso` y no requieren resetear la base local.

## Preparar la cuenta inicial

Para trabajar con escenarios comunes del equipo, usar el [seeder de desarrollo](SEED_DESARROLLO.md): tres negocios, 200 productos, 12 cuentas y 40 ventas, incluidas 10 anuladas, en PostgreSQL real. Incluye instrucciones de primera carga, repetición sin duplicados y consumo desde React por HTTP. Esta alternativa ya prepara sus propias cuentas; no requiere ejecutar `createsuperuser` para esas cuentas.

```powershell
.\.venv\Scripts\python.exe manage.py createsuperuser
.\.venv\Scripts\python.exe manage.py preparar_accesos --username tu_usuario
```

Introducir las credenciales de forma interactiva. Sustituir tu_usuario por el username creado. Si la cuenta activa ya existe, ejecutar solo preparar_accesos; tener is_superuser de Django no sustituye la asignación de rol global. Detalles en [MODELOS.md](MODELOS.md).

## Abrir Swagger UI

Desde backend:

```powershell
.\.venv\Scripts\python.exe manage.py runserver
```

- [Swagger UI](http://127.0.0.1:8000/api/docs/): explorar campos, respuestas y probar endpoints.
- [Esquema OpenAPI en JSON](http://127.0.0.1:8000/api/schema/?format=json): contrato generado a partir de las vistas y serializers.

Usar siempre el mismo hostname durante la sesión. Los recursos de Swagger se sirven desde el paquete sidecar instalado, sin depender de un CDN. La documentación está habilitada cuando DEBUG=True y responde 404 cuando DEBUG=False.

### Probar el backend desde Swagger

Expandir un endpoint, pulsar **Try it out**, completar el cuerpo si corresponde y pulsar **Execute**.

1. Ejecutar GET /api/v1/auth/csrf/. Debe devolver 204 sin cuerpo y preparar la cookie CSRF. Abrir Swagger ya prepara esa cookie, pero este endpoint permite obtenerla de nuevo.
2. Ejecutar POST /api/v1/auth/login/ con username y password de tu cuenta local. Debe devolver 200 con Sesion. No usar las cuentas de demostración de frontend: pertenecen únicamente a la simulación.
3. Ejecutar GET /api/v1/auth/me/ para comprobar la sesión y permisos actuales.
4. Probar GET/POST de usuarios y negocios según los permisos de la cuenta. Para crear un negocio, usar el ID de una cuenta activa existente como administrador_id.
5. Iniciar sesión como administrador de negocio para probar roles y membresías. `roles/asignables/` devuelve solo los roles delegables y requiere `crear_membresia` o `asignar_rol`. El listado general de roles requiere `listar_roles`; crear roles requiere únicamente `crear_rol`.
6. Al incorporar miembros, enviar `password` solo para una cuenta nueva. La respuesta 201 es una `Membresia`, con usuario anidado. Probar un rol ajeno, un rol superior a los permisos del actor y la degradación del último administrador: deben rechazarse sin guardar cambios.
7. Ejecutar POST /api/v1/auth/logout/. Debe devolver 204. La siguiente consulta auth/me debe devolver 403 not_authenticated.

No necesitas pegar cookies en **Authorize**: la sesión se obtiene mediante login. El navegador conserva la cookie de sesión y Swagger lee la cookie CSRF actual antes de cada escritura, incluso después de la rotación del login. No se utiliza JWT ni se desactiva CSRF.

Las operaciones de Swagger son reales: crean o modifican datos en la base configurada en tu .env. Utilizar cuentas y negocios de desarrollo. Para comprobar rollback y concurrencia, utilizar la suite automatizada aislada.

### Interpretar errores

| Resultado | Qué revisar |
|---|---|
| 400 validation_error | Campos indicados en errors. |
| 400 invalid_credentials | Username y contraseña de tu cuenta Django local. |
| 403 not_authenticated | Iniciar sesión. |
| 403 permission_denied | Rol global o membresía y permiso de esa operación. |
| 403 csrf_failed | Ejecutar csrf y volver a enviar manualmente. Mantener el mismo hostname. |
| 404 not_found | ID/página/ruta dentro del contexto autorizado. |
| 409 conflict | Clave reutilizada para otra solicitud, precio cambiado, venta ya anulada o versión de ajuste desactualizada. Revisar antes de realizar una nueva operación. |

No confundir un 204 correcto con un error por no mostrar JSON. Si se recibe 201, el alta se guardó. Si falla la carga de Swagger después de actualizar el código, revisar que se ejecutó pip install -r requirements.txt y reiniciar Django.

## Incorporar nuevos endpoints

No volver a instalar ni configurar Swagger para cada issue. Definir vistas, serializers y URLs del módulo indicado; el generador los incorpora. Cuando la inferencia no describa exactamente el contrato, usar extend_schema o extend_schema_view como en auth y plataforma:

- Resumen, grupo y permiso necesario en la descripción.
- Tipos de solicitud y respuesta separados cuando sean distintos.
- Respuestas paginadas, errores y estados HTTP reales. Un 204 se documenta sin contenido.
- Reutilizar ErrorSerializer de api/common/schema.py para errores comunes.
- No documentar endpoints ficticios antes de implementarlos ni cambiar permisos para que una prueba funcione.

Verificar antes del PR:

```powershell
.\.venv\Scripts\python.exe manage.py spectacular --validate --fail-on-warn
```

Probar además desde Swagger un caso permitido, otro sin permiso y, para módulos de negocio, un caso con datos ajenos. Registrar los pasos y resultados en el PR, sin credenciales. Swagger complementa las pruebas automatizadas; no las sustituye.

## Documentación y pruebas

La API de existencias de fase 2 ya está disponible: lista con `consultar_existencias` y detalle por `producto_id` con ese permiso o `ajustar_inventario`. Los resúmenes permiten consultar saldo y mínimo sin permisos de catálogo. Ver [API y seguridad](API.md) y el [contrato común](../fase2.md).

- [Fase 1](Fase1.md): contrato y criterios de cierre.
- [Fase 2](fase2.md): guía de catálogo/inventario y reparto de backend; leer también el [contrato común](../fase2.md).
- [Fase 3](fase3.md): ventas, servicios, primitivas, fixtures y cierre backend B3; [contrato común](../fase3.md).
- [Fase 4](fase4.md): guía backend de modelos, migraciones, firmas, bloqueos y pruebas; [contrato común B1](../fase4.md#contrato-técnico-b1--versión-1) con campos, rutas, permisos y ejemplos. Sus funcionalidades se implementan en #121 y siguientes.
- [Estructura](ESTRUCTURA.md): carpetas y responsabilidades.
- [Modelos](MODELOS.md): integridad y preparación inicial.
- [API y seguridad](API.md): sesiones, permisos, transacciones e imports compartidos.
- [Guía GitHub](../guiagithub.md): ramas, commits y revisión.

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py
node tools/verificar_swagger.mjs
```

El primer comando verifica migraciones y toda la suite en PostgreSQL temporal aislado. El segundo, opcional y con Node.js, comprueba el interceptor JavaScript de Swagger y la lectura del token rotado; no exige instalar paquetes npm ni abre un navegador.

Para ejecutar únicamente el cierre de backend B3, conservando una base temporal aislada:

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py tests.integration.test_fase2
```

Estas pruebas crean cuentas, negocios, categorías y productos por API con sesiones y CSRF reales. Comprueban entradas/salidas/ajustes, auditoría, cuenta compartida, errores sin escrituras parciales, idempotencia y peticiones concurrentes con conexiones PostgreSQL distintas. La suite completa añade el contrato OpenAPI de las quince operaciones de fase 2 y las regresiones de fase 1. Las etiquetas opcionales permiten acotar una ejecución, pero no sustituyen la suite completa antes de integrar.

Para ejecutar también los formularios React con HTTP real, instalar primero las dependencias de frontend (`npm.cmd ci`) y ejecutar desde backend:

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py --integracion-frontend
```

La opción ejecuta las pruebas del backend y luego levanta Django y Vite en puertos temporales. Verifica los formularios con DOM automatizado contra PostgreSQL: cuentas, dos negocios, roles, altas de membresía, cambio de rol, último administrador, aislamiento, recarga y cierre de sesión. También verifica categorías, productos, existencias, entradas/salidas, ajustes, conflictos de versión e historial de fase 2. Usa cuentas y contraseña temporales; no modifica la base del `.env` ni abre un navegador. La revisión visual manual se realiza desde React en modo HTTP según el [README frontend](../frontend/README.md).

El cierre backend #48 no espera el cierre frontend #57. La evidencia de API, esquema y concurrencia permite continuar F3; Henry conserva la revisión visual y los criterios de cierre de frontend. Registrar los resultados del comando integral en el PR y verificar ambos cierres antes de considerar terminada la fase completa.

## Ventas: comprobación de fase 3

Las rutas usan `/api/v1/negocios/{negocio_id}/ventas/`, sesión y CSRF. El
[contrato común](../fase3.md) define campos, filtros y permisos. Para comprobar
solo el cierre backend #88 y el esquema, desde `backend`:

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py tests.integration.test_fase3 tests.integration.test_concurrencia_ventas api.common.test_schema
```

El comando crea PostgreSQL temporal, aplica las migraciones y ejecuta el flujo
con cuentas ficticias, sin tocar la base del `.env`: login → opciones → venta
de varios productos → listado/detalle → movimientos → anulación → stock
devuelto. Comprueba permisos mínimos separados, aislamiento de dos negocios,
CSRF, inactivos, snapshots y reintentos. Las carreras HTTP usan conexiones
PostgreSQL distintas. Se concilian saldos, versiones y deltas persistidos y se
demuestra rollback ante fallos, no solo respuestas correctas de la API.

Antes de integrar ejecutar la suite completa y las regresiones React existentes
con `tools/verificar_postgres.py --integracion-frontend`, además de OpenAPI y
Swagger indicados arriba. Esa opción cubre los formularios HTTP de fases 1/2
y de ventas, incorporados por #97 (Henry, PR #115). El escenario de ventas
concilia en otro proceso seis ventas, cinco anulaciones, trece vínculos,
snapshots, saldos y versiones. La revisión visual en navegador se registra
aparte en [componentes frontend](../frontend/COMPONENTES.md#revisión-integrada-de-fase-3-116).

Para probar ventas manualmente con Swagger:

1. Actualizar dependencias y ejecutar `migrate` según «Actualizar el entorno».
   Preparar en desarrollo un negocio y productos ficticios. Crear saldo mediante
   entradas de inventario con una cuenta autorizada; crear un producto no añade stock.
2. Iniciar sesión. Con `registrar_venta`, consultar `ventas/productos/opciones/`
   y `ventas/productos/{producto_id}/`; conservar ID y `precio_venta` de la respuesta.
3. Ejecutar POST `ventas/`, reemplazando ID, UUID y precio por valores válidos:

   ```json
   {"clave_operacion":"b2467ef2-1b30-4a2d-bc3d-d8ffaf393e82","observaciones":"Prueba local","detalles":[{"producto_id":12,"cantidad":"1.000","precio_unitario_esperado":"2.50"}]}
   ```

4. Guardar el ID de venta de la respuesta 201. Repetir exactamente el envío:
   devuelve la misma venta y no descuenta otra vez. Un precio diferente al actual
   devuelve 409; no sustituirlo y confirmar automáticamente.
5. Consultar `ventas/{venta_id}/` y `ventas/{venta_id}/movimientos/` con cualquiera
   de los tres permisos de ventas. GET `ventas/` exige `listar_ventas`.
6. Con `anular_venta`, enviar POST `ventas/{venta_id}/anulacion/` con un **nuevo**
   UUID textual y `motivo`: devuelve 200, repone el stock y conserva el historial.
   Repetir el mismo envío no vuelve a reponer. Otra clave para esa venta ya
   anulada devuelve 409.

No conceder `registrar_salida`, `registrar_entrada`, `listar_productos` ni
`consultar_existencias` solo para registrar/anular ventas. Los actores y precios
persistidos los decide Django; no enviar total, estado, negocio ni usuario en el
cuerpo. Un carrito o una opción consultada no reserva stock.
