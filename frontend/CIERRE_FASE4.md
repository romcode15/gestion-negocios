# Cierre funcional HTTP de fase 4 · #135

## Alcance y dependencias

Base comprobada: `origin/dev` en `470dd13986f744f08c8b697512b1e6403468cc96`.
Los 23 módulos previos están integrados en esa base. Este cierre es la entrega
24: requiere su propio PR, revisión, integración y comprobación posterior en
`dev` antes de cerrar #135. No se declara integrada por estar implementada en una rama.

| Módulo | Issue | PR integrado |
|---|---|---|
| B1 · Contrato | #120 | #144 |
| B2 | #121 | #145 |
| B3 | #122 | #153 |
| B4 · Cierre backend | #123 | #156 |
| B5 | #124 | #147 |
| B6 | #125 | #148 |
| B7 | #126 | #150 |
| B8 | #127 | #155 |
| B9 | #128 | #149 |
| B10 | #129 | #151 |
| B11 | #130 | #152 |
| B12 · Lotes de desarrollo | #131 | #154 |
| F1 · Cliente y contratos | #132 | #157 |
| F2 · Componentes | #133 | #158 |
| F3 · Configuración | #134 | #159 |
| F5 | #136 | #160 |
| F6 | #137 | #161 |
| F7 | #138 | #162 |
| F8 · Ficha y archivos | #139 | #163 |
| F9 | #140 | #146 |
| F10 | #141 | #165 |
| F11 | #142 | #164 |
| F12 · Trazabilidad y devolución | #143 | #166 |

Se contrastaron los PR fusionados con el historial de `dev`; las dependencias
directas son #134, #139 y #143. B4 no depende de este cierre.

## Preparación reproducible

Seguir el [README principal](../README.md), las dependencias del
[backend](../backend/README.md) y la [guía del seeder](../backend/SEED_DESARROLLO.md).
Desde un clon limpio, instalar `backend/requirements.txt` en un entorno virtual
y ejecutar `npm.cmd ci` desde `frontend/`. Preparar las variables locales de
Django/PostgreSQL según `.env.example`; no versionar `.env`, contraseñas o medios privados.

Para desarrollar sobre una base local autorizada, desde `backend/`:

```powershell
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py seed_desarrollo --confirmar-desarrollo --ampliar-fase4
.\.venv\Scripts\python.exe manage.py runserver
```

La contraseña se elige localmente siguiendo la guía del seeder. Utilizar
`seed_admin_tienda`, `seed_admin_ferreteria` o `seed_admin_farmacia` para administrar;
`seed_compartido` para contextos con permisos distintos; las cuentas mínimas
conservan sus permisos originales. Consultar IDs por API o mediante `--json`.
No modificar la base manualmente, fijar IDs ni conceder permisos adicionales.

En otra terminal, desde `frontend/`, ejecutar `npm.cmd run dev`.
El proxy `/api` apunta a Django en `127.0.0.1:8000`. Conservar el mismo hostname
durante la sesión. No se configura `VITE_API_MODE`: HTTP es el único transporte
operativo y no hay datos alternativos cuando falla la red.

La carga v1 contiene 200 productos y 40 ventas, 10 anuladas. La ampliación
idempotente de fase 4 añade 14 productos y 9 ventas, 3 anuladas: el conjunto
ampliado suma 214 productos, 49 ventas y 13 anulaciones. Sus 80 lotes proceden
de B12, no de v1. Repetir el comando conserva los datos y las operaciones;
no debe utilizarse para regenerar IDs al cambiar de página.

## Verificación automática

Desde `frontend/`:

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd test
```

Desde `backend/`:

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py --integracion-frontend --seed-desarrollo
node tools/verificar_swagger.mjs
```

El primer comando crea PostgreSQL, Django y medios privados temporales, aplica
migraciones y ejecuta las regresiones backend y los recorridos React DOM →
Vite → Django → PostgreSQL. No utiliza la base de `.env`. El cierre de fase 4
corre después de conciliar las cantidades específicas del recorrido de fases
1–3; un segundo proceso Django comprueba las escrituras de fase 4 desde otra
conexión. El seeder verifica v1, ampliación, paginación, permisos y conservación.

Para diagnosticar únicamente el recorrido nuevo puede añadirse
`--solo-cierre-frontend-f4 --integracion-frontend`, junto con una selección
explícita de pruebas backend. Esa ejecución acotada no sustituye el comando
integral anterior. `npm.cmd run test:cierre-fase4` comprueba normalización,
precisión, claves, paginación y rutas de manera aislada; tampoco acredita
integración real.

| Escenario real | Comprobación |
|---|---|
| Configuración → catálogos → producto | Formulario de configuración, tres marcas/fabricantes, atributos booleano `false`, decimal `0`, texto y producto avanzado. Opciones de páginas posteriores. |
| Producto básico | Mismo formulario, categoría sin atributos obligatorios y unidad `m` habilitada por configuración. |
| Archivos privados | Carga multipart, respuesta perdida después del commit, reintento manual con la misma clave, un solo archivo y descarga binaria idéntica. |
| Inventario por lotes | Entrada de 2 cajas de 12: 24 bases físicas, 18 vendibles; 6 vencidas no se venden. |
| Venta con permiso mínimo | Actor con solo `registrar_venta`, búsqueda por código de presentación y media caja equivalente a 6 bases. No consulta listados administrativos. |
| Conflicto y respuesta perdida | Cambio de precio confirmado por otra cuenta, 409 sin venta parcial, revisión y aceptación explícitas; pérdida de respuesta del nuevo commit y replay sin duplicar. |
| Cuenta compartida | En el segundo negocio puede listar ventas, pero no registrar. La navegación y las llamadas respetan el contexto autorizado. |
| Transición y devolución histórica | Venta anterior al control de lotes, transición de saldo existente a tres lotes; opciones paginadas y selección explícita del tercer lote para devolver. |
| Anulación mínima | Actor con solo `anular_venta`; devolución al lote original y asignación histórica, con reintento sin movimiento duplicado. |
| Persistencia e aislamiento | Recarga, respuesta de ficha retenida, cambio de negocio con modal abierto, descarte de respuesta y limpieza de scroll/URLs; recurso ajeno 404 y saldo del otro negocio intacto; logout. |
| Conciliación independiente | Dos ventas y dos anulaciones; importes y conversión exactos; stock final 24/7; sumas de lotes, historial y versiones; relación con la asignación original y marca de devolución histórica. |

Las cuentas `cierre_f4_*` son fixtures temporales creadas por API para este
recorrido. Sus claves se generan para cada ejecución y no se publican.
La instrumentación puede retener o perder una respuesta **real** ya recibida;
no fabrica respuestas de Django ni reemplaza PostgreSQL.

## Correcciones funcionales del cierre

- Rutas y navegación de marcas/fabricantes con permisos alternativos por acción.
- Lectura de todas las páginas de opciones avanzadas, presentaciones, archivos
  y lotes autorizados para devoluciones históricas.
- Unidades del formulario procedentes de la configuración; bloqueo mientras no
  está disponible. Transición con identificación real de lotes, sin códigos ficticios.
- Una línea por producto, cantidades fraccionarias de presentación con conversión
  exacta y selección de presentación por código de barras.
- Revisión de precio, unidad, factor y versión; reintento disponible después de
  revisar un conflicto. Claves conservadas solo para el mismo payload.
- DTO de opciones históricas ajustado al servidor y conservación de asignaciones
  en el cuerpo de anulación; errores de carga visibles.
- Modales ocupados protegidos y errores de carga de archivos que no desaparecen
  por una lectura anterior que termina tarde.

No se cambian modelos, migraciones ni reglas transaccionales del backend.

## Evidencia de ejecución · 2026-12-19

Se creó un clon local separado y se copió únicamente el árbol propuesto de
archivos versionados/nuevos no ignorados. No se copiaron `.env`, `node_modules`,
entornos virtuales ni medios privados. Se instalaron las dependencias con
`npm.cmd ci --prefer-offline` y un entorno virtual nuevo con
`pip install -r backend/requirements.txt`. Entorno: Windows, Node 22.19.0,
Python 3.14.4 y PostgreSQL 18.

| Verificación | Resultado |
|---|---|
| Instalación desde la copia limpia | Correcta, sin ajustes manuales de base. |
| `npm.cmd run lint` | Correcto; sin avisos en la revisión final. |
| `npm.cmd run build` | Correcto; TypeScript y bundle de producción. |
| `npm.cmd test` | 38 scripts de regresión completados. |
| Unidad inicial de producto | DOM enfocado: negocio con solo `kg` habilitado crea en `kg`; doble envío y validación conservados. |
| Suite backend completa | 717 pruebas, `OK (skipped=1)`. La omisión corresponde a enlaces simbólicos sin permiso de Windows. |
| Recorridos HTTP de fases 1–4 | Correctos, incluida conciliación independiente y las dos ventas/anulaciones nuevas. |
| Seeder HTTP v1 | 200 productos, 40 ventas/10 anuladas; 170 peticiones reales. |
| Seeder HTTP ampliado | 214 productos, 49 ventas/13 anuladas y 80 lotes; 295 peticiones reales. |
| Auditoría del seeder | v1 conservado, repetición sin escrituras ni restauraciones de ediciones. |
| `node tools/verificar_swagger.mjs` | Correcto: cookie actual, rotación CSRF, mismo origen y sin credenciales persistidas. |
| Bundle operativo | Sin `mockTransport`, reinicio del simulador, selector `VITE_API_MODE` ni contraseña demo. |

El comando integral final terminó con código 0 en la copia limpia:

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py --integracion-frontend --seed-desarrollo --procesos 2
```

`--procesos 2` distribuye las mismas 717 pruebas backend entre dos bases
temporales; no omite grupos. Después ejecuta todos los recorridos HTTP, la
conciliación independiente y el seeder. También se comprobó la suite backend
secuencial y el recorrido HTTP/seeder acotado durante la verificación.
Estas evidencias no se presentan como revisión visual ni como PR integrado.

## Entrega para fase 5

Las pruebas DOM no equivalen a una revisión visual en navegador. Para esa revisión,
preparar los datos ampliados o mantener el entorno temporal con `--revision-visual`
y una contraseña local en `INTEGRACION_PASSWORD`. No incluirla en capturas o PR.

Recorrer configuración → marcas/fabricantes → categorías/atributos → producto →
presentaciones/archivo → inventario/lotes → venta/detalle → anulación/historial.
Registrar navegador, viewport y resultados para escritorio y móvil:

- Teclado, foco inicial/atrapado/restaurado y cierre de modal.
- Etiquetas, errores por campo, anuncios de carga, contraste y estado deshabilitado.
- Scroll de modal, fondo bloqueado, controles táctiles, tablas y nombres largos.
- Red lenta/error, doble envío, recarga, cambio de negocio y logout.

La revisión visual de fase 5 queda pendiente como actividad diferenciada.
No sustituye una conexión funcional pendiente ni permite cerrar #135 antes
de revisar e integrar su PR en `dev`.
