# Datos comunes de desarrollo

El comando `seed_desarrollo` carga datos ficticios en **la base PostgreSQL configurada en tu entorno local**. Cada integrante ejecuta el mismo comando en su propia base: comparten escenarios, nombres y cantidades iniciales, sin compartir un servidor ni credenciales. React consume estos registros mediante la API real de Django.

## 1. Preparar la base

Actualizar `dev` con el trabajo anterior guardado en su rama. Instalar las dependencias, crear `.venv` y configurar `backend/.env` según el [README principal](../README.md). Desde `backend/`:

```powershell
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py check
```

Revisar `DB_NAME`, `DB_HOST` y `DB_PORT`: deben identificar tu base de desarrollo. El comando requiere PostgreSQL, `DEBUG=True` y la confirmación explícita `--confirmar-desarrollo`. No carga datos automáticamente durante las migraciones o al arrancar Django.

## 2. Ejecutar la primera carga

Elegir una contraseña temporal que cumpla los validadores de Django. Todas las cuentas ficticias iniciales reciben esa contraseña; cada desarrollador elige la suya. Este bloque de PowerShell solicita la contraseña sin mostrarla, la transmite por el entorno y la retira al finalizar:

```powershell
$seedPassword = Read-Host 'Contraseña para las cuentas ficticias' -AsSecureString
try {
    $env:SEED_DESARROLLO_PASSWORD = [System.Net.NetworkCredential]::new('', $seedPassword).Password
    .\.venv\Scripts\python.exe manage.py seed_desarrollo --confirmar-desarrollo
} finally {
    Remove-Item Env:SEED_DESARROLLO_PASSWORD -ErrorAction SilentlyContinue
    Remove-Variable seedPassword -ErrorAction SilentlyContinue
}
```

El comando muestra los nombres de las cuentas y los IDs reales de los negocios. No imprime contraseñas ni hashes. No guardar la contraseña en archivos versionados, capturas o descripciones de PR.

## 3. Qué contiene la versión 1

| Negocio ficticio | Categorías | Productos y existencias | Ventas | De ellas, anuladas |
|---|---:|---:|---:|---:|
| DEMO · Tienda | 6 | 60 | 14 | 4 |
| DEMO · Ferretería | 6 | 80 | 14 | 3 |
| DEMO · Farmacia | 6 | 60 | 12 | 3 |
| **Total** | **18** | **200** | **40** | **10** |

Las 40 ventas incluyen las 10 anuladas: quedan 30 confirmadas. Hay productos activos e inactivos, una categoría archivada por negocio, saldos cero y bajos, precios cero, cantidades fraccionarias y ejemplos de redondeo `ROUND_HALF_UP`. El stock inicial entra mediante movimientos auditados; las ventas lo descuentan y las anulaciones lo restituyen mediante los mismos servicios que utiliza la API.

Los SKU `DEMO-001`, etc., y algunos nombres se repiten **entre negocios** para comprobar aislamiento. No se repiten dentro del mismo negocio. Las unidades son las que existen actualmente: `unidad`, `kg` y `litro`. Las fechas corresponden a la primera ejecución local; los IDs pueden diferir entre bases.

La versión 1 no crea marcas, fabricantes, presentaciones, atributos, archivos, lotes o vencimientos: requieren los modelos y servicios de fase 4. Estos escenarios se agregarán mediante ampliaciones del mismo seeder cuando existan sus funcionalidades. El objetivo de esa ampliación incluye **80 lotes**; no hay lotes simulados en esta entrega.

## 4. Cuentas y permisos

Hay 12 cuentas. Sustituir `{tipo}` por `tienda`, `ferreteria` o `farmacia` en las tres filas indicadas.

| Usuario | Acceso inicial |
|---|---|
| `seed_plataforma` | Superadministrador de plataforma, sin membresías de negocio implícitas. |
| `seed_admin_{tipo}` | Administrador del negocio correspondiente; permite recorrer catálogo, inventario y ventas. Tres cuentas. |
| `seed_vendedor_{tipo}` | Solo `registrar_venta` en ese negocio: puede utilizar las opciones de venta, sin listar ventas o administrar productos. Tres cuentas. |
| `seed_consulta_{tipo}` | Solo `listar_ventas` en ese negocio. Tres cuentas. |
| `seed_compartido` | Tienda: solo registrar; ferretería: solo listar; farmacia: solo anular. Permite comprobar el cambio de negocio con permisos diferentes. |
| `seed_inactivo` | Cuenta desactivada; el inicio de sesión debe ser rechazado. |

Las cuentas con permisos mínimos no deben recibir permisos adicionales para facilitar una prueba. Cambiar de cuenta o utilizar un administrador cuando el escenario lo requiera.

## 5. Usarlos desde React y Swagger

En una terminal, desde `backend/`:

```powershell
.\.venv\Scripts\python.exe manage.py runserver
```

En `frontend/.env.local`, establecer `VITE_API_MODE=http`. En otra terminal, desde `frontend/`, ejecutar `npm.cmd ci` y `npm.cmd run dev`; reiniciar Vite si ya estaba iniciado. Entrar con `seed_admin_tienda` y la contraseña elegida. Cambiar de cuenta para probar los demás negocios o usar `seed_compartido` para comprobar sus tres membresías. Mantener el mismo hostname de React durante la sesión.

También se puede iniciar sesión y probar las rutas en [Swagger UI](http://127.0.0.1:8000/api/docs/) siguiendo el [README backend](README.md). El cliente obtiene CSRF y utiliza cookies de sesión. Las cuentas del simulador de frontend (`admin_tienda`, etc.) son distintas y no existen por ejecutar este comando.

No fijar `negocio_id=1` ni IDs de productos en código. Para consultar el manifiesto inicial:

```powershell
.\.venv\Scripts\python.exe manage.py seed_desarrollo --confirmar-desarrollo --json
```

El JSON contiene `usuarios`, `negocios` y sus IDs de categorías, productos, roles, membresías, ventas y anulaciones. Es información inicial de referencia; las pantallas deben seguir consultando la API, no leer este manifiesto como fuente de datos.

## 6. Repetición, errores y conservación

Se puede repetir el comando sin definir la contraseña. Una carga ya completada **no escribe ni repone stock**, no cambia claves o permisos y no deshace las pruebas que hayas realizado. Los conteos del informe describen la carga inicial, no la cantidad actual después de crear nuevas operaciones.

La tabla `desarrollo.CargaDesarrollo` guarda un manifiesto versionado de IDs, sin credenciales. La primera carga es una sola transacción: un error revierte todo. Un bloqueo transaccional de PostgreSQL serializa dos primeras cargas simultáneas para evitar duplicados.

Si ya existen los nombres reservados de cuentas o negocios sin manifiesto, el comando se detiene sin reutilizarlos ni conceder privilegios. Si alguien eliminó una referencia del manifiesto, informa el problema y no reconstruye datos parcialmente. Conservar esa base y revisar la causa; para comenzar desde cero, preparar otra base local y aplicar migraciones. No borrar ventas, movimientos, saldos o el manifiesto para forzar una recarga.

## 7. Verificación automatizada

Desde `backend/`, con PostgreSQL instalado y las dependencias de frontend preparadas:

```powershell
# Pruebas específicas: repetición, rollback, concurrencia, permisos y API real.
.\.venv\Scripts\python.exe tools/verificar_postgres.py desarrollo

# Regresión completa + formularios React por HTTP + lectura del dataset desde el cliente frontend.
.\.venv\Scripts\python.exe tools/verificar_postgres.py --integracion-frontend --seed-desarrollo
```

El verificador crea y elimina su propia instancia PostgreSQL temporal; no utiliza la base del `.env`. La segunda opción comprueba además los 200 productos paginados, 40 ventas, 10 anuladas y 12 cuentas mediante el cliente HTTP de producción y el proxy real de Vite. No es una revisión visual. Para acotar esa comprobación se puede ejecutar `tools/verificar_postgres.py desarrollo --seed-desarrollo`.

## 8. Reglas para ampliar el seeder en fase 4

El [contrato B1](../fase4.md#puesta-en-marcha-y-ampliación-del-dataset) fija las claves de los cuatro pasos y la distribución futura de 80 lotes (20 tienda, 30 ferretería, 30 farmacia). La [guía backend](fase4.md#datos-de-desarrollo-y-pruebas) define su preparación por #121 e implementación posterior. La opción `--ampliar-fase4` pertenece a #131 y todavía no está disponible; el comando v1 de esta guía sigue siendo el que se ejecuta actualmente.

La base #121 ya prepara configuración para negocios existentes/nuevos y agrega permisos solo a sus administradores predefinidos. No cambia los 200 productos o las 40 ventas iniciales ni activa capacidades. Para las ampliaciones está disponible `aplicar_paso(clave, dependencias=[...], ejecutar=callback)`; el callback debe usar servicios reales y devolver exclusivamente fecha_base y referencias `app.Model` → IDs. Primera carga, replay sin escrituras, dependencia ausente, rollback y concurrencia tienen pruebas propias en `tests.test_pasos_desarrollo`.

1. Leer esta guía y el contrato de fase 4 antes de agregar datos. Reutilizar los tres negocios y los 200 productos; conservar sus IDs y el manifiesto v1.
2. Registrar las ampliaciones mediante pasos versionados e idempotentes. Coordinar las modificaciones de `desarrollo/services.py` con Romel; preferir módulos de ampliación separados para catálogo e inventario. No cambiar `VERSION` de v1 haciendo que las cargas existentes dejen de funcionar.
3. Usar servicios de dominio, permisos y transacciones reales. No importar factories de tests, asignar existencias directamente o reemplazar la API por JSON en las pantallas.
4. Añadir marcas, atributos y presentaciones cuando estén integrados sus modelos; después, 80 lotes con fechas futuras, próximas y vencidas, conservando los movimientos previos y documentando la fecha base de la ampliación. Las fechas se fijan al crear cada paso; no se renuevan al repetirlo.
5. Los lotes iniciales deben obtenerse mediante el procedimiento auditado de transición de stock existente definido en fase 4. Su suma debe coincidir con el saldo del producto; no sumar dos veces las existencias v1.
6. Probar primera carga, ampliación desde v1, repetición, dos ejecuciones concurrentes, fallo intermedio, conservación de ediciones y conciliación de ventas/anulaciones por lote. Documentar los comandos y escenarios nuevos en este archivo.
7. En el PR indicar cuenta, negocio, escenario, resultado y pruebas ejecutadas, sin contraseñas. Las pruebas de cierre usan HTTP real; los dobles de prueba quedan limitados a tests.

### Paso B5 · `gestion-negocios-demo-f4-catalogos-v1` (#124)

Implementado en `desarrollo/ampliaciones/catalogos.py` (`aplicar_catalogos()`), con dependencia de la carga v1. Se ejecutará con la opción `--ampliar-fase4` que publica #131; hasta entonces se comprueba mediante sus pruebas. Usa el administrador de cada negocio y los servicios reales de la API:

| Negocio | Capacidades habilitadas | Unidades agregadas | Catálogos |
|---|---|---|---|
| DEMO · Tienda | marcas, presentaciones, códigos de barras | g, ml | 3 marcas activas y 1 inactiva |
| DEMO · Ferretería | marcas, fabricantes, atributos, presentaciones, códigos de barras, imágenes | g, m, cm, mm, m2, m3 | 3 marcas; 2 fabricantes activos y 1 inactivo |
| DEMO · Farmacia | fabricantes, presentaciones, códigos de barras, imágenes, documentos, lotes, vencimientos (alerta 60 días) | g, ml | 2 laboratorios activos y 1 inactivo |

La marca `Andina` se repite entre Tienda y Ferretería para comprobar aislamiento. Las unidades v1 se conservan y las cuentas mínimas no reciben permisos. Si la configuración de un negocio ya fue editada localmente (versión distinta de 0), el administrador perdió el acceso o un nombre ya existe, el paso se detiene con la explicación y revierte todo, sin restablecer decisiones locales. Repetirlo no escribe ni restaura ediciones.

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py desarrollo.tests.test_ampliacion_catalogos
```

### Paso B6 · `gestion-negocios-demo-f4-productos-v1` (#125)

Implementado en `desarrollo/ampliaciones/productos.py` (`aplicar_productos()`), con dependencias de la carga v1 y del paso B5. Conserva los 200 productos v1 con sus IDs y agrega productos nuevos con SKU `F4-###` usando el administrador de cada negocio y los servicios reales:

| Negocio | Productos nuevos | Presentaciones (dimensión) | Otros casos |
|---|---|---|---|
| DEMO · Tienda | 4 (1 básico) | botella 500 ml y paquete x6 (volumen), caja x12 (conteo), funda 500 g y saco 25 kg (masa) | marcas, códigos con ceros iniciales |
| DEMO · Ferretería | 6 (1 básico) | rollo 100 m y tramo 50 cm (longitud), bolsa 500 g (masa), galón y cuarto (volumen), tubo 3 m en cm | atributos texto/decimal/booleano/selección (con opción inactiva), obligatorios en Herramientas y Electricidad |
| DEMO · Farmacia | 4 (1 básico) | frascos 250 ml/1 L (volumen), cajas x10/x100 (conteo), frasco 200 g (masa) | fabricantes, control de lotes y de lotes + vencimiento |

Los productos v1 de Herramientas quedan sin el atributo obligatorio `material` para mostrar `atributos_faltantes` sin invalidarlos. Si ya existen SKU `F4-` locales, falta una marca/fabricante activo de B5 o el administrador perdió permisos, el paso se detiene y revierte todo. Repetirlo no escribe ni restaura ediciones locales.

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py desarrollo.tests.test_ampliacion_productos
```

### Paso B7 · `gestion-negocios-demo-f4-archivos-v1` (#126)

Implementado en `desarrollo/ampliaciones/archivos.py` (`aplicar_archivos()`), con dependencias de la carga v1 y de los pasos B5 y B6. Las muestras se generan en memoria (`desarrollo/ampliaciones/muestras.py`): imágenes de color sólido con un rótulo y PDF de una página, todos ficticios y de pocos KB. Se cargan con el servicio real y el administrador DEMO de cada negocio, usando claves de operación deterministas:

| Negocio | Archivos |
|---|---|
| DEMO · Tienda | Ninguno: no habilitó imágenes ni documentos (sirve para probar la capacidad apagada). |
| DEMO · Ferretería | 5 imágenes PNG/JPEG/WebP en F4-001, F4-004 y DEMO-001; una dada de baja. |
| DEMO · Farmacia | 2 imágenes y 3 PDF en F4-001, F4-002 y DEMO-002; un PDF dado de baja. |

Los contenidos se guardan en `DJANGO_PRIVATE_MEDIA_ROOT` (por defecto `backend/private_media/`). Antes de escribir comprueba capacidades, productos (por ID del manifiesto, no por nombre) y cupos; si algo no cumple se detiene sin registrar archivos. Repetirlo no escribe ni duplica, y nunca sobrescribe archivos cargados por desarrolladores. Si un fallo intermedio deja contenidos sin registro, `python manage.py limpiar_archivos_privados --confirmar` los elimina después de 24 horas.

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py desarrollo.tests.test_ampliacion_archivos
```
