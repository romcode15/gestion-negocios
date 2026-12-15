# Cierre del backend de fase 4 · #123

Este cierre reúne las entregas de Romel (#120–#123), Sebastián (#124–#127) y
Diego (#128–#131). El [contrato común](../fase4.md#contrato-técnico-b1--versión-1)
y Swagger describen los campos, rutas, permisos y errores reales. El frontend
puede iniciar #132 cuando el PR de #123 esté integrado y comprobado en `dev`.
La fase completa también requiere terminar sus issues de frontend.

## Qué verifica el cierre

| Comprobación | Evidencia ejecutable |
|---|---|
| Sesión y CSRF por TCP real | `tests/integration/test_fase4.py`, usando `LiveServerTestCase` en `127.0.0.1`, CookieJar y peticiones HTTP reales. |
| Configuración y catálogo | Producto básico, activación opcional, marca/fabricante, atributo booleano `false`, presentación y códigos con ceros iniciales. |
| Archivos privados | Multipart con imagen/PDF, replay sin duplicados, contenido/hash/cabeceras, rechazo de SVG, permisos y aislamiento por producto/negocio. |
| Inventario | Entrada básica, transición auditada, entrada por presentación, stock físico frente a vendible y lote vencido. |
| Venta y anulación | Conversión de presentación, FEFO entre lotes, HALF_UP, rollback, reintentos, devolución al origen e identificación de devolución histórica. |
| Seguridad | Roles creados por API con un solo permiso, cuenta compartida con permisos distintos, CSRF ausente, IDs ajenos, cuenta y negocio inactivos. |
| Migraciones y regresión | Suite F1–F4, actualización desde F3, conservación de v1 y concurrencia con conexiones PostgreSQL independientes. |
| Seeder ampliado | Primera carga v1, ampliación a 80 lotes, lectura por el cliente HTTP real, auditoría por ORM en otro proceso y replay sin escrituras. |
| Contrato OpenAPI | Validación sin advertencias antes de las pruebas, además de pruebas de solicitudes, respuestas y Swagger. |

Solo el arranque de plataforma y las fixtures de cuenta/negocio inactivos se
preparan por ORM en el recorrido HTTP: no existe una API F1 para esas operaciones
de desactivación. Los roles, membresías, configuración, catálogo y operaciones
del recorrido se crean por API. No se sustituyen respuestas o servicios de negocio.
La auditoría consulta desde una conexión distinta de la del servidor HTTP.

## Ejecutar desde una copia limpia

Requisitos: Git, Python, PostgreSQL con `initdb/pg_ctl/psql`, Node y npm según
los README. El verificador puede recibir `--pg-bin` con la carpeta de PostgreSQL.
Ejemplo para PowerShell:

```powershell
git clone https://github.com/romcode15/gestion-negocios.git gestion-negocios-cierre
cd gestion-negocios-cierre
git switch dev
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ../frontend
npm.cmd ci
npm.cmd run lint
npm.cmd run build
npm.cmd test
cd ../backend
.\.venv\Scripts\python.exe tools/verificar_postgres.py --integracion-frontend --seed-desarrollo
node tools/verificar_swagger.mjs
```

Para comprobar únicamente el recorrido nuevo, el esquema y la carga ampliada:

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py tests.integration.test_fase4 api.common.test_schema.DocumentacionTests --seed-desarrollo
```

Las etiquetas acotan el diagnóstico; antes de integrar debe pasar la suite
completa. No hace falta crear usuarios, ejecutar SQL ni preparar `.env` para
estos comandos temporales: el verificador crea sus credenciales, instancia,
puertos, base y raíz privada. Para trabajar con Django normalmente sí se usa el
`.env` y el [procedimiento del seeder](SEED_DESARROLLO.md).

Para ejecutar la suite con dos procesos, agregar `--procesos 2` al comando
integral. El valor por defecto es 1; el rango es 1–8. Django aísla los datos
de cada proceso en una base propia dentro de la misma instancia descartable.

## Aislamiento y orden de ejecución

`tools/verificar_postgres.py` configura `DB_NAME`, usuario, contraseña, host y
puerto propios, `DJANGO_SECRET_KEY` aleatoria y `DJANGO_PRIVATE_MEDIA_ROOT` dentro
de su carpeta temporal. Aplica migraciones desde cero, comprueba que no falten
migraciones y valida OpenAPI. La instancia y sus archivos se eliminan al finalizar.
Dentro de esa instancia, Django usa `--keepdb`: la base de tests no se borra en
medio del flujo ni se reutiliza entre ejecuciones, porque cada instancia es nueva.
Se exige un `CHECKPOINT` real antes de continuar con HTTP y al terminar; no se
deshabilita `fsync`. Si falla una ejecución, se conserva un diagnóstico local en
la carpeta temporal del sistema antes de eliminar la instancia, sin imprimir su
contenido ni publicarlo en GitHub.
La prueba del comando ampliado también usa storage propio cuando se ejecuta
directamente con `manage.py test`.

Con `--integracion-frontend`, primero ejecuta las regresiones de formularios React
contra Vite/Django/PostgreSQL y concilia sus datos. Con `--seed-desarrollo`, después:

1. Carga v1 y la repite sin contraseña nueva: 200 productos, 40 ventas y 10
   anulaciones. Verifica paginación, roles y aislamiento mediante el cliente HTTP.
2. Guarda una huella privada del catálogo/historia v1 y de las cuentas/roles.
   No imprime contraseñas, hashes de usuario, cookies ni tokens.
3. Ejecuta los cuatro pasos de `--ampliar-fase4` y exige conservar esos datos.
4. Recorre por HTTP el conjunto ampliado: **214 productos, 49 ventas, 13
   anulaciones y 80 lotes** (20 tienda, 30 ferretería, 30 farmacia). Comprueba
   cantidades base, dinero, saldos físicos/vendibles y devoluciones a origen.
5. Edita un nombre por API. Audita, en otro proceso y con consultas independientes,
   cadenas de movimientos, versiones, asignaciones, dinero y vínculos.
6. Repite el comando sin aportar contraseña. Observa las consultas SQL y exige
   cero escrituras; compara IDs, fechas base, ediciones, credenciales y archivos,
   incluido contenido y fecha de modificación. No restaura valores iniciales.

`tools/auditar_fase4.py` no llama servicios de inventario para reconstruir el
resultado. Para cada producto concilia la existencia con sus movimientos y la
versión con movimientos más transiciones. Para cada lote concilia las cantidades
y versiones con sus asignaciones. Para cada venta recalcula HALF_UP, verifica
el total y un vínculo por detalle/operación; las devoluciones conocidas deben
referenciar su asignación original y su cantidad exacta.

## Contrato para iniciar el frontend

- HTTP usa sesión y CSRF; cantidades, factores y dinero son cadenas decimales.
  Una respuesta incierta conserva cuerpo y UUID; un 409 exige revisión del operador.
- Inventario consulta `GET productos/opciones/{producto_id}/` con el permiso de
  entrada/salida/ajuste. Recibe política, configuración, presentaciones, unidades
  compatibles y existencia/versiones, sin exigir permisos de listado ni precios.
- Ventas consulta sus rutas `ventas/productos/`; devuelve el servidor el precio,
  cantidad base y distribución FEFO. El carrito no asigna lotes.
- Los archivos se cargan como `FormData` sin fijar manualmente el boundary y se
  descargan autenticados; no existen URLs públicas de storage.
- Las listas son paginadas, de dos registros: recorrer las páginas. La cuenta
  que solo registra una operación no necesita permisos administrativos adicionales.
- Henry implementa tipos/transporte en #132 y componentes base en #133 antes
  de los módulos de Diana y Kelvin. El retiro del modo simulado pertenece a #132;
  esta entrega no modifica la interfaz ni declara revisión visual de fase 5.

## Entrega y límites

El PR del cierre debe registrar comandos, resultados y evidencia de la copia
limpia. No cerrar #123 hasta integrarlo y comprobarlo en `dev`. La omisión de una
prueba de enlaces simbólicos en Windows sin ese privilegio queda identificada;
la limpieza general y el resto de casos se ejecutan normalmente.

La revisión visual de uso corresponde a fase 5. Esta evidencia valida el backend
y la compatibilidad del frontend existente; los módulos ampliados F4 aún deben
implementarse y comprobarse en sus propios issues.
