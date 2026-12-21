# Frontend · Gestión de Negocios

Aplicación de fases 1–4 con React, TypeScript y Vite: acceso, administración, configuración, catálogo, archivos privados, inventario por lotes, ventas y anulación. Las pantallas consumen exclusivamente la API HTTP de Django.

La [ampliación de sucursales #169](../backend/SUCURSALES.md) permite crear locales
desde la sede principal, asignar un administrador local y actualizar el selector
sin volver a iniciar sesión. Requiere aplicar las migraciones nuevas del backend.

La base HTTP de #132 parte del cierre backend #123 integrado en dev mediante
PR #156. Los contratos públicos están en [API.md](API.md); los módulos visuales
posteriores siguen la [guía de fase 4](fase4.md) y el [contrato B1](../fase4.md).

## Preparar el entorno

1. Preparar PostgreSQL y Django siguiendo el [README principal](../README.md).
2. Desde `backend/`, ejecutar `migrate` y `seed_desarrollo --confirmar-desarrollo`
   siguiendo [SEED_DESARROLLO.md](../backend/SEED_DESARROLLO.md). Para los datos
   de fase 4, agregar `--ampliar-fase4`.
3. Mantener Django en `http://127.0.0.1:8000`.
4. Desde `frontend/`, ejecutar `npm.cmd ci` y `npm.cmd run dev`.
5. Abrir la URL de Vite y entrar con `seed_admin_tienda`,
   `seed_admin_ferreteria` o `seed_admin_farmacia` y la clave elegida localmente.

El cliente usa HTTP siempre, sin selector de modo. El proxy reenvía `/api` a
Django. Mantener el mismo hostname durante la sesión. Producción requiere un
proxy del mismo origen. No poner claves en archivos versionados o variables
`VITE_`. Los IDs se consultan por API; las pantallas no leen el manifiesto.
Un fallo de red muestra el error: no ofrece datos simulados.

El acceso operativo se conserva en cookies de Django; los formularios y el
negocio activo permanecen en memoria. Solo la preferencia visual de tema se
conserva en localStorage. Los dobles de regresión están en `tests/doubles/`
y se inyectan mediante `tests/helpers/vite.mjs`, fuera del bundle operativo.

## Permisos de las pantallas

| Acción | Permiso |
|---|---|
| Listar negocios o usuarios | `listar_negocios` o `listar_usuarios`, respectivamente |
| Crear negocio o usuario | `crear_negocio` o `crear_usuario`, respectivamente |
| Listar/crear sucursales | `listar_sucursales` / `crear_sucursal`; exclusivos del Administrador de negocio en su principal |
| Listar roles | `listar_roles` |
| Crear rol y consultar permisos delegables | `crear_rol`, sin exigir `listar_roles` |
| Listar miembros | `listar_membresias` |
| Incorporar miembro | `crear_membresia` |
| Cambiar el rol de un miembro | `asignar_rol`; la tabla que permite elegir al miembro requiere `listar_membresias` |
| Consultar opciones de rol para membresías | `crear_membresia` o `asignar_rol`, sin exigir `listar_roles` |

El selector de membresías consulta `roles/asignables/`: solo ofrece roles del negocio con permisos incluidos en los del actor. Django vuelve a validar cada escritura y protege al último Administrador de negocio activo. Para probar una degradación propia permitida, debe existir otro administrador activo.

## Verificar los cambios

El recorrido y los límites del cierre funcional #135 están en
[CIERRE_FASE4.md](CIERRE_FASE4.md). Incluye preparación, comprobación de
dependencias, permisos mínimos, reintentos y entrega a la revisión visual de fase 5.

La base de formularios configurables de #133 se documenta en
[COMPONENTES.md](COMPONENTES.md#formularios-configurables--fase-4--133).
`npm.cmd run test:formularios-configurables` ejecuta sus pruebas DOM y forma
parte de la suite común. La integración temporal compone los mismos controles
con las opciones, escritura y descarga privadas de Django.

La pantalla de configuración de #134 (`/negocio/configuracion`) se describe en
[ESTRUCTURA.md](ESTRUCTURA.md#configuración-de-productos--fase-4--134).
`npm.cmd run test:configuracion` ejecuta sus pruebas DOM; el verificador
PostgreSQL la recorre con la App completa contra Django.

Desde frontend:

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd test
```

Las pruebas incluyen funciones de API, sesión, rutas, formularios, paginación, cancelación, errores y restricciones del simulador. Las pruebas HTTP de esta suite sustituyen fetch y no reemplazan la integración con Django.

`npm.cmd run test:filtros-catalogo` comprueba que crear/editar categorías y
productos conserva filtros y página válida, recupera páginas que quedan fuera
de rango y limpia el estado al cambiar de negocio. También forma parte de la
suite completa. El cierre visual confirmado por Romel se registra en
[COMPONENTES.md](COMPONENTES.md#verificación-de-integración-f3-57).

Para ejecutar las pantallas de React mediante DOM con HTTP real y PostgreSQL temporal, desde backend:

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py --integracion-frontend --seed-desarrollo
```

Se necesitan las dependencias de ambos proyectos y PostgreSQL disponible. El comando aplica migraciones, ejecuta las pruebas del backend y el flujo de frontend contra un servidor Django y una base temporales; no usa la base de `.env`. Usa un DOM automatizado, sin abrir un navegador.

Para una revisión visual manual, usar modo HTTP: crear una cuenta administradora y dos negocios desde plataforma; iniciar sesión como administrador; crear un rol, incorporar una cuenta existente y otra nueva; comprobar errores de permisos, último administrador, recarga, cambio de negocio y cierre de sesión.

### Integración de fase 2 (#57)

El mismo comando también ejecuta los modales de categorías/productos y el flujo
saldo cero → entrada → salida → ajuste → historial, con datos persistidos.
Comprueba permisos mínimos, CSRF real, conflicto de versión, respuesta perdida
con reintento sin duplicado, inactivos, recarga y cambio de negocio/sesión con
consultas pendientes. Otra conexión consulta PostgreSQL para conciliar saldos,
versiones e historial. No usa la base de `.env` ni convierte los datos demo en
cuentas reales. Preparación, casos y resultados: [API.md](API.md#verificación-reproducible).

Para revisar en navegador los mismos datos temporales, definir en la terminal
`INTEGRACION_PASSWORD` con un valor privado exclusivo de prueba y añadir
`--revision-visual` al comando. Se muestran URL y cuenta temporal; no se imprime
la contraseña. Pulsar Enter al terminar detiene los servidores y elimina la base.
La revisión visual es independiente de las pruebas DOM; su registro está en
[COMPONENTES.md](COMPONENTES.md).

Las pantallas de fase 2 usan funciones tipadas sobre el cliente HTTP común.
Aplicar todas las migraciones para disponer de los once permisos nuevos en los
administradores predefinidos; los roles personalizados conservan sus permisos.
Las opciones de categorías requieren crear/editar producto y las de productos
algún permiso de escritura de inventario, sin exigir los listados generales.

### Ventas conectadas de fase 3 (#97)

La integración HTTP de ventas está implementada en
`tests/verificar-ventas-integracion.mjs`, ejecutada por el mismo comando
PostgreSQL de arriba junto con las fases 1/2. Recorre búsqueda → carrito →
confirmación → listado/detalle → movimientos → anulación y stock restituido,
con roles mínimos separados, CSRF, inactivos, conflictos, reintentos después
de un commit sin respuesta y cambios de negocio/sesión. Otro proceso concilia
lo guardado: seis ventas, cinco anulaciones y trece vínculos en ese escenario.

La opción `--revision-visual` mantiene Vite/Django y PostgreSQL temporales para
comprobar pantallas en navegador después del flujo automático. Las pruebas
DOM y la revisión visual son evidencias diferentes. Registro de revisión:
[COMPONENTES.md](COMPONENTES.md#revisión-integrada-de-fase-3-116).

## Documentación y trabajo en equipo

- [Fase 1](fase1.md): contrato y criterios.
- [Fase 2](fase2.md): módulos, componentes y modales; leer también el [contrato común](../fase2.md).
- [Fase 3](fase3.md): ventas, carrito, anulación, cierre HTTP y revisión integrada; [contrato común](../fase3.md).
- [Estructura](ESTRUCTURA.md): módulos y responsabilidades.
- [API](API.md): contratos y transporte HTTP; dobles aislados de pruebas.
- [Componentes](COMPONENTES.md): interfaces compartidas.
- [Guía de GitHub](../guiagithub.md): una rama por issue desde `dev`, PR hacia `dev` y revisión del equipo.
