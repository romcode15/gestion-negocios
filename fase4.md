# Fase 4 · Aplicación funcional con catálogo configurable y API real

La [ampliación de sucursales #169](backend/SUCURSALES.md) complementa los issues
originales de esta fase: locales independientes ligados a su principal,
Administrador de sucursal y acceso heredado del administrador general.
Conserva los contratos operativos previos y agrega su propia ruta, permisos y
metadatos de sesión; no incorpora catálogo compartido ni transferencias.

## Objetivo y alcance

Terminar los flujos funcionales de administración, catálogo, inventario y ventas con React → Django → PostgreSQL. El formulario básico de producto sigue siendo sencillo; cada negocio habilita capacidades adicionales desde Configuración. No se elige un perfil de farmacia, tienda o ferretería ni se crean módulos diferentes para cada tipo de negocio.

La fase 5 queda destinada a revisión visual, accesibilidad, pruebas de uso y correcciones de los flujos ya terminados. La integración HTTP y las pruebas funcionales automatizadas pertenecen a fase 4.

El alcance incorpora unidades y conversiones compatibles, marcas, fabricantes o laboratorios, atributos por categoría, presentaciones, códigos de barras, imágenes/documentos y trazabilidad de inventario por lote y vencimiento. Se conservan categorías, productos, existencias, movimientos y ventas de fases anteriores. No incorpora facturación fiscal, contabilidad, proveedores/compras, recetas médicas ni devoluciones parciales de venta.

## Documentos obligatorios

- [README](README.md), [guía de GitHub](guiagithub.md) y contratos [fase 2](fase2.md) y [fase 3](fase3.md).
- Guías [backend](backend/README.md), [frontend](frontend/README.md), [modelo](backend/MODELOS.md) y [seguridad de API](backend/API.md).
- [Seeder común](backend/SEED_DESARROLLO.md): primera carga, cuentas, HTTP y reglas de ampliación.

Este documento fija el **contrato B1, versión 1, del issue #120**: campos, rutas, permisos y reglas definitivos para implementar fase 4. Es una especificación para revisión e integración; no afirma que los endpoints nuevos ya existan. Swagger sigue describiendo únicamente las vistas implementadas. B2 comienza después de integrar B1. Cualquier cambio posterior de contrato se acuerda entre Romel y Henry y se documenta antes de modificar consumidores. Las guías de [backend](backend/fase4.md) y [frontend](frontend/fase4.md) detallan implementación y comprobación sin redefinir el contrato.

## Orden de trabajo y ramas

1. Integrar el seeder de #118 en `dev` y comprobar la carga v1.
2. Backend: B1 fija el contrato; B2 prepara modelos/migraciones. Sebastián y Diego continúan en sus módulos; Romel implementa ventas y coordina el cierre B4.
3. **Frontend comienza después del cierre B4**, con la API validada. Henry crea primero la base HTTP y los componentes; Diana y Kelvin implementan sus módulos cuando sus dependencias estén integradas.
4. F4 valida los flujos completos en modo HTTP, documenta la puesta en marcha y entrega la fase para revisión visual.

Cada dependencia significa **PR integrado y verificado en `dev`**, no solo trabajo empezado o issue cerrado. Crear la rama desde `dev` actualizada, una por issue; abrir el PR hacia `dev`. No integrar directamente a `main`. Los PR de backend los revisa Romel y los de frontend Henry; quien desarrolla una base compartida coordina sus cambios con los consumidores.

Los 24 issues se reparten en cuatro por integrante. El seeder #118 es una preparación adicional, no sustituye una tarea de la fase.

Milestones: [Backend](https://github.com/romcode15/gestion-negocios/milestone/8) y [Frontend](https://github.com/romcode15/gestion-negocios/milestone/9). Las dependencias de la tabla también están registradas como bloqueos nativos en GitHub.

<!-- DISTRIBUCION_FASE4 -->

| Código / issue | Responsable | Entrega | Depende de |
|---|---|---|---|
| B1 · [#120](https://github.com/romcode15/gestion-negocios/issues/120) | Romel | Contrato de configuración, catálogo ampliado, lotes y ventas | [#118](https://github.com/romcode15/gestion-negocios/issues/118) |
| B2 · [#121](https://github.com/romcode15/gestion-negocios/issues/121) | Romel | Modelos, migraciones y primitivas compartidas de fase 4 | [#120](https://github.com/romcode15/gestion-negocios/issues/120) |
| B3 · [#122](https://github.com/romcode15/gestion-negocios/issues/122) | Romel | Ventas y anulación con presentaciones, FEFO y lotes originales | [#125](https://github.com/romcode15/gestion-negocios/issues/125), [#130](https://github.com/romcode15/gestion-negocios/issues/130) |
| B4 · [#123](https://github.com/romcode15/gestion-negocios/issues/123) | Romel | Cierre backend: contrato HTTP, seguridad y ejecución reproducible | [#127](https://github.com/romcode15/gestion-negocios/issues/127), [#131](https://github.com/romcode15/gestion-negocios/issues/131) |
| B5 · [#124](https://github.com/romcode15/gestion-negocios/issues/124) | Sebastián | API de configuración del negocio y marcas/fabricantes | [#121](https://github.com/romcode15/gestion-negocios/issues/121) |
| B6 · [#125](https://github.com/romcode15/gestion-negocios/issues/125) | Sebastián | Productos con unidades, atributos, presentaciones y códigos | [#124](https://github.com/romcode15/gestion-negocios/issues/124) |
| B7 · [#126](https://github.com/romcode15/gestion-negocios/issues/126) | Sebastián | Imágenes y documentos privados asociados al producto | [#125](https://github.com/romcode15/gestion-negocios/issues/125) |
| B8 · [#127](https://github.com/romcode15/gestion-negocios/issues/127) | Sebastián | Consultas y opciones completas de catálogo para operar y vender | [#126](https://github.com/romcode15/gestion-negocios/issues/126), [#122](https://github.com/romcode15/gestion-negocios/issues/122), [#130](https://github.com/romcode15/gestion-negocios/issues/130) |
| B9 · [#128](https://github.com/romcode15/gestion-negocios/issues/128) | Diego | Existencias por lote y primitivas de trazabilidad | [#121](https://github.com/romcode15/gestion-negocios/issues/121) |
| B10 · [#129](https://github.com/romcode15/gestion-negocios/issues/129) | Diego | Entradas, salidas y ajustes por lote con presentaciones | [#128](https://github.com/romcode15/gestion-negocios/issues/128), [#125](https://github.com/romcode15/gestion-negocios/issues/125) |
| B11 · [#130](https://github.com/romcode15/gestion-negocios/issues/130) | Diego | Vencimientos, alertas y transición auditada de stock previo | [#129](https://github.com/romcode15/gestion-negocios/issues/129), [#124](https://github.com/romcode15/gestion-negocios/issues/124) |
| B12 · [#131](https://github.com/romcode15/gestion-negocios/issues/131) | Diego | Ampliar seeder a 80 lotes y validar concurrencia y conciliación | [#130](https://github.com/romcode15/gestion-negocios/issues/130), [#122](https://github.com/romcode15/gestion-negocios/issues/122) |
| F1 · [#132](https://github.com/romcode15/gestion-negocios/issues/132) | Henry | Cliente HTTP único y contratos TypeScript de fase 4 | [#123](https://github.com/romcode15/gestion-negocios/issues/123) |
| F2 · [#133](https://github.com/romcode15/gestion-negocios/issues/133) | Henry | Componentes reutilizables para formularios configurables | [#132](https://github.com/romcode15/gestion-negocios/issues/132) |
| F3 · [#134](https://github.com/romcode15/gestion-negocios/issues/134) | Henry | Pantalla de configuración del negocio y navegación | [#133](https://github.com/romcode15/gestion-negocios/issues/133) |
| F4 · [#135](https://github.com/romcode15/gestion-negocios/issues/135) | Henry | Cierre funcional HTTP y entrega para revisión visual de fase 5 | [#134](https://github.com/romcode15/gestion-negocios/issues/134), [#139](https://github.com/romcode15/gestion-negocios/issues/139), [#143](https://github.com/romcode15/gestion-negocios/issues/143) |
| F5 · [#136](https://github.com/romcode15/gestion-negocios/issues/136) | Diana | Catálogos de marcas/fabricantes y atributos por categoría | [#133](https://github.com/romcode15/gestion-negocios/issues/133) |
| F6 · [#137](https://github.com/romcode15/gestion-negocios/issues/137) | Diana | Formulario básico de producto con campos dinámicos por configuración | [#136](https://github.com/romcode15/gestion-negocios/issues/136), [#134](https://github.com/romcode15/gestion-negocios/issues/134) |
| F7 · [#138](https://github.com/romcode15/gestion-negocios/issues/138) | Diana | Presentaciones, conversión visible y códigos de barras | [#137](https://github.com/romcode15/gestion-negocios/issues/137) |
| F8 · [#139](https://github.com/romcode15/gestion-negocios/issues/139) | Diana | Ficha de producto, archivos privados y filtros de catálogo | [#138](https://github.com/romcode15/gestion-negocios/issues/138) |
| F9 · [#140](https://github.com/romcode15/gestion-negocios/issues/140) | Kelvin | Modales de inventario por presentación y lote | [#133](https://github.com/romcode15/gestion-negocios/issues/133) |
| F10 · [#141](https://github.com/romcode15/gestion-negocios/issues/141) | Kelvin | Lotes, alertas de vencimiento y transición del stock existente | [#140](https://github.com/romcode15/gestion-negocios/issues/140) |
| F11 · [#142](https://github.com/romcode15/gestion-negocios/issues/142) | Kelvin | Selector, carrito y venta con presentaciones y lotes | [#141](https://github.com/romcode15/gestion-negocios/issues/141), [#138](https://github.com/romcode15/gestion-negocios/issues/138) |
| F12 · [#143](https://github.com/romcode15/gestion-negocios/issues/143) | Kelvin | Detalle de venta, trazabilidad y devolución a lotes originales | [#142](https://github.com/romcode15/gestion-negocios/issues/142) |

<!-- FIN_DISTRIBUCION_FASE4 -->

No trabajar por adelantado sobre interfaces supuestas. Entre B2 y B4 pueden avanzar los dos módulos backend señalados; no se exige independencia artificial si una regla afecta catálogo, inventario y ventas.

## Configuración de producto

### Comportamiento por defecto

El alta básica conserva `categoria_id`, `sku`, `nombre`, `descripcion`, `unidad`, `precio_venta` y `stock_minimo`, con los contratos actuales. Los productos de fases anteriores conservan su unidad y datos; no se les obliga a completar información nueva.

La configuración por negocio define capacidades `marcas`, `fabricantes`, `atributos`, `presentaciones`, `codigos_barras`, `imagenes`, `documentos`, `lotes` y `vencimientos`, inicialmente deshabilitadas. La lista de unidades habilitadas incluye las ya utilizadas para mantener compatibilidad. Las capacidades son independientes excepto `vencimientos`, que requiere `lotes`.

Habilitar una capacidad permite utilizarla, no obliga a todos los productos a adoptarla. Cada producto indica si controla lotes y vencimiento; las obligaciones se aplican a sus nuevas operaciones cuando se haya completado la transición de stock. El vencimiento y el lote se registran en la recepción de inventario, no como una fecha fija del producto.

Deshabilitar oculta nuevas capturas, pero no borra datos ni historial. Rechazar una desactivación incompatible con stock o transacciones que todavía dependan de ella; devolver motivo y procedimiento necesario, no convertir cantidades silenciosamente. Las lecturas históricas muestran sus snapshots aunque cambie la configuración.

### Catálogos y datos opcionales

| Elemento | Reglas del contrato B1 |
|---|---|
| Marca | Catálogo del negocio con nombre y estado. Una marca opcional por producto; desactivar conserva relaciones históricas. |
| Fabricante/laboratorio | Un único catálogo con nombre y estado; una relación opcional por producto. No crear catálogos paralelos según tipo de negocio. |
| Atributos de categoría | Definición dentro de las categorías existentes: código estable, etiqueta, tipo, obligatorio y opciones si aplica. Tipos acotados: texto, decimal, booleano y selección. Validar valor/tipo y pertenencia; no crear tablas o campos SQL dinámicamente. |
| Presentación | Nombre, factor positivo respecto de unidad base, precio de venta, código opcional y estado. Precio de presentación explícito, sin calcularlo en el navegador. El factor no cambia tras utilizarse en movimientos o ventas; crear otra presentación para cambios. |
| Código de barras | Texto, preserva ceros iniciales; único dentro del negocio entre productos y presentaciones. No asumir códigos exclusivamente numéricos ni usar el ID como código. |
| Imagen/documento | Archivo asociado al producto del mismo negocio, con tipo, nombre y metadatos. Descarga autenticada con permisos, nunca una URL pública predecible. |

Al cambiar de categoría, comprobar los atributos de destino y preservar el historial; las reglas concretas de obligatoriedad y archivo se detallan más abajo.

### Unidades, cantidades y dinero

- Catálogo cerrado de conteo, masa, volumen, longitud y superficie: `unidad`, `kg`, `g`, `litro`, `ml`, `m`, `cm`, `mm`, `m2` y `m3`. Habilitar solo lo que usa cada negocio, conservando las unidades actuales de sus productos.
- La unidad base del producto determina el stock. Convertir mediante `Decimal` en Django; enviar cantidades y precios como cadenas decimales. Mantener dinero de dos decimales y `ROUND_HALF_UP`, y cantidades base de tres decimales según fase 3.
- No permitir conversiones entre dimensiones incompatibles: kg → litro requiere una regla física externa que queda fuera del alcance. Las presentaciones como caja de 12 se expresan como factor de unidad base, no como unidad universal.
- Rechazar operaciones cuya conversión no sea representable en la precisión base; no redondear stock en silencio. Conteo exige cantidades base enteras. Mostrar el resultado antes de confirmar y validarlo otra vez en servidor.
- Impedir cambiar la unidad base de un producto con movimientos o ventas. Mantener snapshots de unidad, presentación, factor y precio aplicados para conservar el historial.

## Inventario, lotes y ventas

1. `Existencia` mantiene el saldo total por producto. El saldo por lote lo desglosa, no constituye otro inventario independiente. Comprobar la suma por lote tras cada operación y no permitir negativos.
2. El lote pertenece a negocio y producto; tiene identificador y vencimiento opcional o requerido según la configuración del producto. Ingresar un lote existente con fecha diferente debe rechazarse, no sobrescribirlo. Es único por negocio/producto/código y el corte diario usa `America/Guayaquil`.
3. Para productos con stock previo, activar lotes requiere una transición auditada: distribuir el saldo disponible entre lotes sin aumentar el total, con control de versión, bloqueo, idempotencia y conciliación. No reescribir movimientos o ventas anteriores.
4. Entradas/salidas/ajustes registran autor, motivo, unidad/presentación, factor y asignación por lote. Conservar los permisos existentes, rechazo por versión desactualizada y `clave_operacion` de fases anteriores.
5. Los lotes vencidos se muestran en consultas y alertas, pero no son vendibles. El umbral de alerta es configurable por negocio. La selección automática FEFO y el tratamiento de lotes sin fecha se fijan en la sección de operaciones. En esta fase, las ventas usan FEFO automático; la asignación manual corresponde a entradas, salidas, ajustes y devoluciones históricas.
6. La venta valida configuración, unidades, presentaciones, disponibilidad vendible y precio esperado dentro de una transacción. La API decide precio, conversión y distribución de lotes. Ante cambio de precio o disponibilidad se solicita confirmación nuevamente sin una venta parcial.
7. La anulación total devuelve exactamente la cantidad base a los lotes originales mediante vínculos auditados, aunque hoy estén vencidos o el producto esté desactivado. El vencimiento impide vender nuevamente ese stock, no conservarlo. Mantener las reglas actuales sobre negocio, sesión y permisos activos.
8. Una clave repetida con la misma operación autorizada no duplica saldos, ventas o archivos; una clave incompatible genera conflicto. Bloquear productos/lotes en orden estable y probar peticiones concurrentes con conexiones PostgreSQL distintas.
9. Las ventas antiguas conservan sus snapshots y su trazabilidad existente. El nuevo esquema debe distinguir una línea histórica sin lotes de una operación nueva que sí los exige. Anular una venta histórica después de activar lotes debe tener un procedimiento explícito en B1/B11; no inventar un lote sin fecha ni duplicar stock.

## Contrato HTTP y permisos

Mantener `/api/v1`, sesiones/cookies, CSRF, errores estructurados, paginación y aislamiento del negocio de las fases anteriores. No cambiar rutas existentes para acomodar cada pantalla.

Las siguientes familias se detallan en el contrato técnico de abajo, bajo `/negocios/{negocio_id}/`:

| Familia | Propósito y autorización |
|---|---|
| `configuracion/productos/` | Consultar configuración efectiva / modificar capacidades. Permisos nuevos separados de lectura y administración; los actores operativos pueden obtener solo la configuración necesaria para su acción. |
| `marcas/`, `fabricantes/` | CRUD lógico y opciones acotadas por permiso; reutilizar el patrón de opciones para usuarios con permiso de crear/editar producto. |
| `categorias/{id}/atributos/` | Definiciones y opciones tipadas; no exigir administración de categoría a quien solo completa un producto. |
| `productos/`, `productos/{id}/` | Ampliación compatible de campos opcionales y consulta del producto; relaciones del mismo negocio. |
| `productos/{id}/presentaciones/`, `productos/{id}/archivos/` | Administración y consulta; definir carga multipart y descarga protegida sin cambiar el cliente JSON global. |
| `productos/{id}/lotes/`, `vencimientos/` | Consulta y opciones operativas por lote; paginación y filtros documentados. |
| `productos/{id}/transicion-lotes/` | Distribución auditada del stock previo, protegida por permiso específico, versión y clave de operación. |
| `movimientos/`, `existencias/` | Ampliar con cantidad base, presentación, asignaciones y filtros sin perder auditoría previa. |
| `ventas/` y sus rutas actuales | Ampliar opciones, confirmación, detalle, movimientos y anulación. El permiso mínimo de cada acción debe seguir bastando. |

Los permisos nuevos se agregan mediante migración al catálogo y a los administradores de negocio predefinidos existentes/nuevos, conservando roles personalizados. No concederlos globalmente a todas las cuentas. Ni el superadministrador obtiene membresía operativa implícita ni se permite delegar más permisos de los que tiene el actor.

Para archivos, limitar imágenes JPEG/PNG/WebP a 5 MiB y documentos PDF a 10 MiB, comprobando contenido y tamaño en backend. No aceptar SVG/HTML ni confiar solo en la extensión/MIME enviado por el navegador. Proteger carga, consulta, descarga y baja lógica; las reglas concretas aparecen más abajo.

## Organización de código y prevención de conflictos

- **Romel:** modelos y migraciones compartidas, `backend/config/`, catálogo de permisos y servicios de `backend/ventas/`. B2 prepara las primitivas que necesitan los otros dos desarrolladores. No editar migraciones ya aplicadas; cualquier ajuste posterior se coordina y crea una migración nueva.
- **Sebastián:** configuración y catálogos/productos en `backend/api/catalogo/`, consultas y archivos en módulos separados. Añadir servicios del dominio en las ubicaciones acordadas por B1; no editar el servicio principal de inventario para implementar conversiones.
- **Diego:** servicios y API de `backend/inventario/` y `backend/api/inventario/`, lotes, transiciones y vencimientos. Consumir conversiones compartidas; no duplicar cálculo de precio o conversión.
- **Henry:** `frontend/src/api/`, contratos compartidos, componentes de formulario, navegación y configuración. Ampliar `FormModal` y componentes existentes antes de crear duplicados.
- **Diana:** módulos de catálogo/productos en `frontend/src/features/`, sus formularios, ficha y archivos.
- **Kelvin:** módulos de inventario y ventas en `frontend/src/features/`, sus modales y trazabilidad.

Coordinar cambios de archivos de rutas, estilos, tipos compartidos y seeder en el PR base de su responsable. Los módulos nuevos deben seguir la estructura existente, sin una reorganización general del repositorio.

## Datos y comprobaciones por issue

Usar el [seeder](backend/SEED_DESARROLLO.md), no una segunda fuente de datos. Las cuentas `seed_admin_*` sirven para operar; `seed_compartido`, `seed_vendedor_*`, `seed_consulta_*` y `seed_inactivo` permiten probar permisos mínimos y aislamiento. No cambiar esos permisos para que una pantalla pase su prueba. Los nuevos permisos operativos se definen y prueban mediante cuentas/casos adicionales, conservando estos escenarios mínimos.

Sebastián amplía el dataset con configuración, marcas/fabricantes, atributos, presentaciones y archivos ficticios. Diego incorpora 80 lotes mediante transiciones auditadas sobre stock existente y movimientos reales. Romel valida que ventas/anulaciones mantengan el saldo y los vínculos. Las ampliaciones deben ser idempotentes, conservar la carga v1 y las ediciones locales, y no publicar credenciales.

En todo PR indicar cuenta, negocio, escenario y resultado. Agregar pruebas de dominio/API necesarias: éxito, validación sin cambios parciales, permiso mínimo, referencias de otro negocio, idempotencia y concurrencia cuando afecta stock. Los tests crean sus datos aislados; no dependen del estado mutable de la base personal.

Comprobación integral desde `backend/`:

```powershell
.\.venv\Scripts\python.exe tools/verificar_postgres.py --integracion-frontend --seed-desarrollo
node tools/verificar_swagger.mjs
```

Desde `frontend/`: `npm.cmd run lint`, `npm.cmd run build` y `npm.cmd test`. Ampliar el verificador HTTP para los casos de fase 4; mantener separados los dobles de pruebas unitarias y las comprobaciones contra Django real. Ninguna pantalla final debe depender de `VITE_API_MODE=mock`, de respuestas de emergencia simuladas ni de datos operativos en almacenamiento del navegador.

## Criterios de cierre

- Todos los issues y dependencias integrados y verificados en `dev`; los 12 de backend cierran antes de comenzar la implementación frontend.
- Clon limpio → dependencias → migraciones → seeder/ampliaciones → Django/Vite → login y operaciones reales siguiendo los README.
- Formulario básico sencillo; las capacidades activadas muestran los campos correspondientes, con validación del servidor y errores por campo. Las altas y ediciones utilizan modales reutilizables.
- Flujo HTTP completo: configuración → catálogo → presentación/archivo → recepción/transición por lote → venta → historial → anulación y devolución a lotes de origen.
- Existencias totales y por lote conciliadas; producto vencido no vendible; precisión y dinero sin cálculos divergentes; ventas históricas legibles y anulables según el contrato.
- Permisos mínimos, cambio de negocio, respuestas tardías y datos de otro tenant verificados; archivos protegidos y configuración aislada.
- Seeder base y ampliaciones repetibles y documentados; toda la regresión pasa. La fase 5 recibe una aplicación funcional para su revisión visual y de uso.

## Contrato técnico B1 · Versión 1

### Convenciones y compatibilidad

Todo endpoint nuevo requiere sesión y negocio activo con membresía activa. Escrituras: CSRF obligatorio. Prefijo completo: `/api/v1/negocios/{negocio_id}/`. Las rutas terminan en `/`. No se aceptan campos desconocidos, booleanos como IDs, números JSON para decimales ni IDs fuera de `1..9007199254740991`. Las versiones son enteros JSON en `0..9007199254740991`.

| Dato | Entrada y salida |
|---|---|
| Cantidad/stock | String decimal finito, hasta 14 dígitos totales y 3 decimales; salida con 3 decimales. Máximo `99999999999.999`. |
| Precio | String decimal no negativo, hasta 12 dígitos y 2 decimales; salida con 2 decimales. |
| Factor/atributo decimal | String decimal, hasta 18 dígitos y 6 decimales; factor estrictamente positivo. Salida con 6 decimales. |
| Total/subtotal | Solo lectura, hasta 14 dígitos y 2 decimales; `ROUND_HALF_UP` por línea y suma de líneas redondeadas. |
| Fecha | `YYYY-MM-DD` validada como fecha real. Instantes de auditoría: ISO 8601 con zona. |
| Clave | UUID textual canónico con guiones. No aceptar UUID abreviado o numérico. |
| Referencia opcional | ID positivo o `null`; `null` quita la relación cuando está permitido. Omitir conserva el valor en PATCH. |
| Texto | Recortar extremos; rechazar vacío en campos obligatorios, NUL, controles y Unicode inválido. Conservar tildes. |

No admitir comas, exponentes, NaN, infinitos, redondeo implícito de entradas o campos calculados enviados por cliente. Atributos decimales pueden ser negativos; cantidades de entrada/salida/venta son positivas; stock objetivo puede ser cero. JSON `false` es un valor de atributo válido, no ausencia.

Listas nuevas conservan `{count,next,previous,results}`, páginas de **2** registros y `page` entero positivo. Sin `page_size`, alias `last` ni cursores. Catálogos: orden `id`; lotes: vencimiento ascendente con `null` al final y luego `id`; vencimientos: el mismo orden. Los históricos conservan el orden de fase 3. `search`: texto de hasta 150 caracteres; `activo`: `true|false`; parámetros desconocidos o inválidos: 400. Página inexistente: 404.

Las rutas y campos F1–F3 conservan su significado salvo la ampliación explícita de detalle de venta descrita abajo. No cambiar el tamaño de página ni la forma de errores por pantalla. Una línea continúa siendo única por producto en cada venta, con máximo 100 productos; cambiar presentación modifica esa línea, no crea otra del mismo producto.

### Configuración y unidades

`ConfiguracionProductos` contiene `negocio_id`, `version` inicial 0, `unidades_habilitadas` inicial `["unidad","kg","litro"]`, las nueve capacidades booleanas iniciales `false` y `dias_alerta_vencimiento` entero entre 0 y 365, inicial 30. Se prepara para negocios existentes mediante migración y para los nuevos dentro de su preparación administrativa; GET no crea filas.

| Código | Dimensión | Factor a referencia de su dimensión |
|---|---|---:|
| `unidad` | conteo | `1.000000` unidad |
| `kg` | masa | `1.000000` kg |
| `g` | masa | `0.001000` kg |
| `litro` | volumen | `1.000000` litro |
| `ml` | volumen | `0.001000` litro |
| `m` | longitud | `1.000000` m |
| `cm` | longitud | `0.010000` m |
| `mm` | longitud | `0.001000` m |
| `m2` | superficie | `1.000000` m² |
| `m3` | volumen | `1000.000000` litros |

La respuesta agrega `unidades_disponibles`, lista de `{codigo,nombre,dimension,factor_referencia}` con ese orden. No hay CRUD de unidades o fórmulas libres en fase 4. La lista habilitada debe ser no vacía, sin duplicados, y contener toda unidad base actualmente usada por productos, incluso inactivos. No se elimina una unidad necesaria para interpretar stock o histórico.

PATCH exige `version_esperada`; permite modificar cualquiera de las otras propiedades, nunca `negocio_id`, `version` o `unidades_disponibles`. Incrementa versión una vez si hay un cambio efectivo; un no-op conserva la versión. Una versión distinta de la actual produce 409. Habilitar vencimientos exige lotes. No deshabilitar lotes/vencimientos mientras algún producto conserve el control correspondiente; tampoco retirar una capacidad que tenga que completar una transición en curso. Otras capacidades pueden deshabilitarse: impiden nueva captura, conservan datos y lecturas autorizadas, y PATCH omitiendo sus campos mantiene lo existente.

### Marcas, fabricantes, atributos y códigos

`Marca` y `Fabricante` comparten `{id,negocio_id,nombre,activo}`. `nombre`: 1–150, único dentro de su negocio sin distinguir mayúsculas y con extremos recortados, incluyendo inactivos. Crear recibe `nombre`; PATCH recibe `nombre` y/o `activo`. No DELETE. Un producto admite una marca y un fabricante opcionales. Referencias inactivas pueden conservarse, pero no asignarse a otro producto o alta nueva. No exigir categoría o marca para crear el fabricante.

Definición de atributo: `{id,negocio_id,categoria_id,codigo,etiqueta,tipo,obligatorio,activo,opciones}`. `codigo`: 1–50, patrón `^[a-z][a-z0-9_]{0,49}$`, único por categoría incluso archivado; `etiqueta`: 1–100; `tipo`: `texto|decimal|booleano|seleccion`; estados iniciales `obligatorio=false`, `activo=true`. POST requiere codigo/etiqueta/tipo; PATCH admite etiqueta/obligatorio/activo/opciones y cambio de codigo/tipo solo mientras no existan valores. `opciones` solo en selección, entre 1 y 50 objetos `{codigo,etiqueta,activo}`: código con el mismo patrón, etiqueta 1–100, códigos únicos y al menos una opción activa. Los otros tipos usan `[]`.

No cambiar código/tipo de una definición con valores; no quitar códigos de opción usados: desactivarlos. No borrar definiciones usadas. Un valor de producto se representa como `{atributo_id,valor}`: texto de 1–255, decimal string de hasta 18/6, booleano JSON u opción por su código. `valor:null` es inválido: un opcional vacío se omite de la lista. No lista heterogénea libre ni JSON arbitrario. Máximo 50 definiciones activas por categoría.

En alta o edición que envíe `atributos`, la lista representa todos los valores activos de la categoría de destino: sin duplicados, con obligatorios completos y tipos válidos. Omitir `atributos` en PATCH conserva valores; si se cambia categoría y esta exige atributos, se debe enviar la lista válida de destino. Los valores anteriores se archivan, no desaparecen. Los obligatorios nuevos se exigen en altas, cambios de categoría y en la próxima edición de atributos; no bloquean lectura, venta, inventario o una edición de precio sin tocar atributos. Una definición/opción inactiva se conserva para lectura, sin nuevas asignaciones. Mientras la capacidad esté apagada, no se crean definiciones o valores nuevos.

`codigo_barras`: texto de 1–100, opcional; conservar ceros iniciales, mayúsculas y minúsculas. Un registro central `CodigoBarras` reserva cada código por negocio entre productos y presentaciones, incluso después de archivarlo. Como máximo un código activo por producto base y uno por presentación. Cambiar/quitar el código archiva la reserva anterior; no la reasigna a otro artículo. Se puede reactivar la misma reserva del mismo producto/presentación. La API lo expresa como string o `null`; no expone un CRUD independiente de reservas. Buscar por código considera solo reservas activas.

### Producto y presentación

Los campos base, límites y permisos de fase 2 se conservan. Ampliaciones de Producto:

| Campo | Entrada | Lectura |
|---|---|---|
| `marca_id`, `fabricante_id` | ID o null, si capacidad habilitada | Siempre; agregar `marca_nombre` y `fabricante_nombre`, null si no aplica. |
| `codigo_barras` | String o null, si habilitado | Código activo o null. |
| `atributos` | Lista tipada anterior | Valores activos; `atributos_archivados` solo en detalle, con etiqueta/tipo de referencia. |
| `control_lotes` | Booleano en alta, inicial false | Booleano persistido. Activación posterior solo por transición. |
| `control_vencimiento` | Booleano en alta, inicial false | Requiere control_lotes y ambas capacidades del negocio. |
| `presentaciones` | No anidar escrituras en POST/PATCH producto | En detalle, presentaciones autorizadas; lista normal no incluye la colección. |

No guardar lote, vencimiento, precio derivado o saldo en Producto. Para habilitar controles en un producto existente usar transición, no PATCH. Una vez creado cualquier lote, no se retira ni cambia su política de vencimiento: conserva trazabilidad. Si un negocio quiere dejar de utilizar ese esquema en nuevas operaciones, archiva ese producto y crea uno básico; no convierte historial de lotes en stock sin identificación. Antes de cualquier lote, un cambio de política requiere el procedimiento de transición y versión de existencia, no un booleano aislado.

Presentación: `{id,negocio_id,producto_id,nombre,factor,precio_venta,codigo_barras,activo}`. Nombre 1–100, único por producto sin distinguir mayúsculas, incluyendo inactivas. Factor decimal 18/6, positivo, respecto de la unidad base. Ejemplo: caja de 12 unidades → `12.000000`; bolsa de 500 g de un producto en kg → `0.500000`. Precio explícito 12/2, puede ser cero. Crear recibe `nombre,factor,precio_venta,codigo_barras?`; PATCH recibe esos campos y/o `activo`. No DELETE.

No modificar factor o producto después de su primer movimiento o venta; nombre y precio pueden cambiar, conservando snapshots. Desactivar impide nuevas operaciones, no anulación/lectura histórica. Conservar precio de producto base: no calcularlo dividiendo precio de presentación. Gestionar presentaciones y archivos de un producto ya creado requiere `editar_producto`; `crear_producto` basta para el alta y sus campos opcionales permitidos, sin obligar a gestionar estas colecciones posteriores.

### Matriz de rutas y permisos

Los nueve permisos nuevos de negocio son `consultar_configuracion_productos`, `editar_configuracion_productos`, `listar_marcas`, `crear_marca`, `editar_marca`, `listar_fabricantes`, `crear_fabricante`, `editar_fabricante` y `transicionar_lotes`. B2 los agrega mediante migración a administradores predefinidos existentes y nuevos: 28 permisos de negocio en total. Roles personalizados y los cuatro permisos de plataforma se conservan.

En la tabla, `P` es cualquiera de `crear_producto|editar_producto`; `I` es cualquiera de `registrar_entrada|registrar_salida|ajustar_inventario`; `V` es cualquiera de `registrar_venta|listar_ventas|anular_venta`. `C` es cualquiera de los 23 permisos de negocio relacionados con configuración, catálogo, inventario o ventas: los 28 menos `listar_roles`, `crear_rol`, `listar_membresias`, `crear_membresia` y `asignar_rol`. Así también un usuario que solo crea marcas obtiene las reglas necesarias para esa acción. Son OR, nunca requisitos acumulados. Configuración no expone cuentas, credenciales o permisos administrativos.

| Método | Ruta relativa | Permiso | Éxito y cuerpo |
|---|---|---|---|
| GET / PATCH | `configuracion/productos/` | GET: C; PATCH: editar_configuracion_productos | 200 ConfiguracionProductos; PATCH exige version_esperada. |
| GET / POST | `marcas/` | listar_marcas / crear_marca | 200 página / 201 Marca. |
| GET / PATCH | `marcas/{id}/` | listar_marcas o editar_marca / editar_marca | 200 Marca. |
| GET | `marcas/opciones/` | P o crear_marca o editar_marca | 200 página Marca, solo activas. |
| GET / POST | `fabricantes/` | listar_fabricantes / crear_fabricante | 200 página / 201 Fabricante. |
| GET / PATCH | `fabricantes/{id}/` | listar_fabricantes o editar_fabricante / editar_fabricante | 200 Fabricante. |
| GET | `fabricantes/opciones/` | P o crear_fabricante o editar_fabricante | 200 página Fabricante, solo activos. |
| GET / POST | `categorias/{id}/atributos/` | listar_categorias o editar_categoria / editar_categoria | 200 página / 201 DefinicionAtributo. |
| GET / PATCH | `categorias/{id}/atributos/{atributo_id}/` | listar_categorias o editar_categoria / editar_categoria | 200 DefinicionAtributo. |
| GET | `categorias/{id}/atributos/opciones/` | P o editar_categoria | 200 página de definiciones activas, con opciones activas. |
| GET / POST / PATCH | Rutas existentes de productos | Permisos F2 sin cambios | Producto ampliado; POST 201, GET/PATCH 200. |
| GET | `productos/opciones/{producto_id}/` | I | 200 ProductoOperacion: política, configuración, presentaciones y existencia para recibir/retirar/ajustar sin permisos administrativos. |
| GET / POST | `productos/{id}/presentaciones/` | listar_productos o editar_producto / editar_producto | 200 página / 201 Presentacion. |
| GET / PATCH | `productos/{id}/presentaciones/{presentacion_id}/` | listar_productos o editar_producto / editar_producto | 200 Presentacion. |
| GET | `productos/{id}/presentaciones/opciones/` | P o I o registrar_venta | 200 página de presentaciones activas. |
| GET / POST | `productos/{id}/archivos/` | listar_productos o editar_producto / editar_producto | 200 página / 201 ArchivoProducto; POST multipart. |
| GET / PATCH | `productos/{id}/archivos/{archivo_id}/` | listar_productos o editar_producto / editar_producto | 200 ArchivoProducto; PATCH solo activo. |
| GET | `productos/{id}/archivos/{archivo_id}/contenido/` | listar_productos o editar_producto | 200 binario privado; inactivo: solo editar_producto. |
| GET | `productos/{id}/lotes/` | consultar_existencias o I o transicionar_lotes | 200 página LoteSaldo. |
| GET | `productos/{id}/lotes/{lote_id}/` | consultar_existencias o I o transicionar_lotes | 200 LoteSaldo. |
| POST | `productos/{id}/transicion-lotes/` | transicionar_lotes | 201 TransicionLotes, también en repetición. |
| GET | `productos/{id}/transicion-lotes/` | transicionar_lotes o consultar_existencias | 200 TransicionLotes; 404 si no existe. |
| GET | `vencimientos/` | consultar_existencias | 200 página LoteSaldo filtrada. |
| GET / POST | Rutas actuales de movimientos y ajustes | Permisos F2 por acción | Cuerpos ampliados; conservar códigos F2. |
| GET | Rutas actuales de existencias | Permisos F2 | Agregar vendible/no_vendible y control_lotes, sin cambiar cantidad física. |
| GET | `ventas/productos/opciones/`, `ventas/productos/{id}/` | registrar_venta | DTO VentaProductoOpcion ampliado, sin permiso de catálogo/inventario. |
| POST | `ventas/` | registrar_venta | 201 VentaDetalle, también en repetición. |
| GET | `ventas/` | listar_ventas | 200 página VentaResumen sin cambiar campos F3. |
| GET | `ventas/{id}/`, `ventas/{id}/movimientos/` | V | 200 detalle / página de movimientos ampliados. |
| GET | `ventas/{id}/lotes-devolucion/opciones/` | anular_venta | 200 página de `{id,producto_id,codigo,fecha_vencimiento}`; requiere detalle_id de esa venta. Incluye vencidos y vacíos. |
| POST | `ventas/{id}/anulacion/` | anular_venta | 200 VentaDetalle anulada, también en repetición. |

Los permisos de opciones no conceden los listados administrativos. Las opciones de una capacidad apagada devuelven una página vacía, sin habilitar escrituras; las lecturas históricas autorizadas siguen disponibles. No incluir stock/precios en DTO de devolución que no los necesiten. Las relaciones ajenas devuelven 404 en detalle/ruta y un 400 genérico por campo cuando se envían como relación en el cuerpo. Un usuario sin acceso al negocio recibe 403 según F1. Métodos no publicados: 405; no hay DELETE nuevo.

Filtros: marcas/fabricantes/presentaciones/archivos aceptan `search,activo,page`; atributos además `tipo` y `obligatorio=true|false`; productos conservan F2 y agregan `marca_id,fabricante_id,control_lotes,control_vencimiento,codigo_barras` (código exacto), todos opcionales. Lotes: `search,estado=vigente|proximo|vencido|sin_fecha,con_stock=true|false,page`; vencimientos agrega `producto_id,categoria_id` y admite los mismos estados. Omisión de estado incluye todos; las opciones activas no aceptan `activo=false`. No admitir rangos de fecha nuevos sin actualizar este contrato.

### Lotes, disponibilidad y transición

Adenda de cierre B4 (#123), implementada por B8 (#127): antes de registrar una
entrada, salida o ajuste, consultar `GET productos/opciones/{producto_id}/` con
el permiso de esa operación. `ProductoOperacion` contiene
`id,negocio_id,sku,nombre,unidad,control_lotes,control_vencimiento,codigo_barras,configuracion_version,unidades_operacion,presentaciones,existencia`.
`unidades_operacion` es la lista de códigos habilitados de la misma dimensión;
`presentaciones` incluye activas con `id,nombre,factor,codigo_barras`;
`existencia` contiene `cantidad,vendible,no_vendible,version`. Los decimales son
texto y las versiones enteros seguros. No incluye precios, atributos ni archivos,
ni exige `listar_productos`, `consultar_existencias` o permisos de configuración.
Producto/categoría inactivos, ID ajeno o inexistente responden 404; no admite
parámetros de consulta (400). Las opciones de venta conservan sus rutas y DTO.

`LoteSaldo` contiene `{id,negocio_id,producto_id,codigo,fecha_vencimiento,cantidad,version,estado,vendible}`. `codigo`: 1–100, recortado, conserva mayúsculas y ceros; único por negocio/producto incluso con saldo cero. Identidad del producto, código y fecha no cambian después de crearse. Misma identidad/fecha permite otra recepción del lote; fecha distinta devuelve 400 sin modificarlo. No hay POST/PATCH/DELETE directo de lotes: se crean por entrada, ajuste, transición o devolución histórica autorizada.

`cantidad` es física, 14/3 no negativa. `version` del saldo por lote empieza en 0 y avanza una vez por asignación efectiva. Una lectura no la incrementa. `vendible` es cantidad o `0.000`, no booleano. Corte: fecha local de `America/Guayaquil`, obtenida una vez al iniciar cada operación; la fecha de vencimiento sigue válida durante todo ese día. Estado:

- `sin_fecha`: fecha null. Vendible solo si el producto no exige vencimiento.
- `vencido`: fecha anterior al día de operación. No vendible.
- `proximo`: fecha entre hoy y hoy + dias_alerta_vencimiento, ambos inclusive. Vendible.
- `vigente`: fecha posterior al umbral. Vendible.

Con producto/categoría inactivos no se ofrece venta, aunque exista stock. Para producto sin lotes, disponible vendible coincide con existencia física. Para controlado, es la suma de lotes vendibles, sin negativos. Existencia agrega `vendible`, `no_vendible` (física menos vendible) y `control_lotes`; `cantidad` y `bajo_minimo` siguen refiriéndose a stock físico para conservar F2. No confundir alerta de vencimiento con stock mínimo.

FEFO vende primero fecha más cercana, después lotes sin fecha si están permitidos, y `id` ascendente para empates. Reparte una línea entre tantos lotes como necesite, sin reservar antes de confirmar. En fase 4 no se elige lote manualmente en el carrito. Salidas manuales pueden descontar vencidos para retiro/descarte, con motivo; una venta nunca los descuenta.

Transición de producto existente: cuerpo `{version_esperada,configuracion_version_esperada,unidad_esperada,clave_operacion,motivo,control_vencimiento,lotes}`, todos requeridos. No acepta otros campos. `version_esperada` es la de Existencia; configuración y unidad base esperadas evitan aplicar reglas distintas de las revisadas por el operador. Motivo 1–255; `control_vencimiento` booleano, habilitado en negocio si true. `lotes`: hasta 100 objetos `{codigo,fecha_vencimiento,cantidad}` con cantidades base positivas, sin códigos repetidos; la suma debe ser exactamente la existencia física actual. Si saldo es cero, usar `[]`. Si se exige vencimiento, todas las fechas son obligatorias; de lo contrario, fecha puede ser null y solo se acepta una fecha si la capacidad vencimientos está habilitada.

Una transición confirma a la vez: lotes y saldos, registro `TransicionLotes` y sus asignaciones, control_lotes=true y control_vencimiento elegido. Conserva cantidad total y todos los movimientos/ventas anteriores. Incrementa la versión total **una vez**, aunque la cantidad no cambie. El informe incluye `{id,negocio_id,producto_id,usuario,motivo,clave_operacion,cantidad,version_anterior,version_posterior,control_vencimiento,lotes,creado_en}`; cada lote del informe conserva código, fecha, cantidad e ID del lote creado. Solo hay una transición por producto; replay idéntico recupera la original. Nueva clave sobre producto ya transicionado: 409.

Un producto creado inicialmente con control_lotes=true ya empieza con cero y exige lotes en su primera entrada. No requiere una distribución de saldo previo. Su política puede completarse mediante transición mientras no tenga lotes; una vez que existen, es inmutable en fase 4. Para cambiar política después de operar, usar otro producto y movimientos auditados explícitos, sin una conversión automática. Esta restricción evita lotes sin fecha vendidos como si estuvieran controlados por vencimiento.

La conciliación total pasa a ser `Existencia.version = número de movimientos + número de transiciones`; el saldo sigue siendo la suma de deltas de movimientos. Para productos controlados, además coincide con la suma de saldos por lote. Los lotes de transición empiezan con su asignación inicial auditada; los demás empiezan en cero y sus asignaciones de movimientos explican el saldo. No inventar un movimiento de delta cero para representar una transición.

### Entradas, salidas y ajustes

Se conservan `POST movimientos/` y `POST ajustes/`, y los cuerpos F2. Movimiento agrega opcionalmente `presentacion_id`, `unidad_operacion`, `version_esperada`, `lotes`, `configuracion_version_esperada`, `unidad_esperada` y `factor_esperado`. `presentacion_id` no null y `unidad_operacion` son excluyentes; sin ambos, cantidad se interpreta en unidad base. `unidad_operacion` debe estar habilitada y tener la misma dimensión que la base. Una presentación aporta su factor; de lo contrario `factor = factor_referencia(origen) / factor_referencia(base)`. El resultado `cantidad × factor` debe ser exactamente representable en 14/3 y entero si la base es unidad. No redondear ni aceptar conversiones kg/litro.

Si se usa presentación, unidad_operacion o lotes, exigir configuración/unidad base esperadas y, con presentación, factor esperado. Un cambio produce 409; la versión del saldo no detecta por sí sola que cambió un factor antes de su primer uso. El frontend F4 envía los valores esperados aun para operaciones básicas. Solicitudes F2 sin ampliaciones conservan su contrato.

Para producto controlado, entrada/salida exige `version_esperada` y `lotes`, cuyas cantidades se expresan **siempre en unidad base** y suman la cantidad convertida. Entrada admite `{lote_id,cantidad}` o `{codigo,fecha_vencimiento,cantidad}`, nunca ambos identificadores. Salida usa solo `{lote_id,cantidad}`. Cantidades positivas, máximo 100 asignaciones, lote sin repetirse. Para no controlado se omite lotes; enviar una lista no vacía es 400. En producto básico, versión sigue siendo opcional para compatibilidad; si se envía, se comprueba.

Ajuste conserva `{producto_id,stock_objetivo,version_esperada,motivo,clave_operacion}`. Su unidad es siempre la base: no acepta presentación, factor_esperado o unidad_operacion. En producto controlado exige configuración/unidad esperadas y `lotes`, lista de objetivos modificados `{lote_id,stock_objetivo}` o lote nuevo `{codigo,fecha_vencimiento,stock_objetivo}`; los lotes no mencionados conservan su saldo. La suma de objetivos nuevos y saldos no modificados debe coincidir con el objetivo total. No aceptar objetivo negativo, repetición de lote o delta total cero; tampoco usar ajuste como traslado entre lotes con total sin cambios.

Cada operación conserva **un MovimientoInventario por producto**, con delta base firmado y sus saldos totales. Añade snapshots nullable de presentación, nombre, unidad_operacion, cantidad_operacion y factor_conversion; registros previos conservan null. Entrada/salida guardan cantidad_operacion firmada según delta. Ajuste usa cantidad_operacion=delta base, unidad base y factor 1. Asignaciones por lote almacenan delta firmado, saldo anterior/posterior, código y fecha aplicados. Su suma es el delta del movimiento. Cada saldo total aumenta versión una vez y cada lote afectado una vez. No crear un movimiento total por cada lote.

### Venta, snapshots y devolución

`VentaProductoOpcion` conserva F3 y agrega `{control_lotes,control_vencimiento,codigo_barras,configuracion_version}`. `disponible` es ahora vendible. Agrega `presentaciones`, lista de `{id,nombre,factor,precio_venta,codigo_barras}` activas y permitidas, sin información administrativa o archivos. Máximo 20 presentaciones activas por producto. El permiso registrar_venta basta para esta respuesta; deshabilitar presentaciones en configuración oculta opciones nuevas, no el snapshot histórico.

POST ventas mantiene cuerpo F3. Añade opcional `configuracion_version_esperada` en encabezado y por línea `presentacion_id,unidad_esperada,factor_esperado`. Sin presentación, cantidad y precio esperado son los de la unidad base y factor 1. Con presentación no null, cantidad es número de presentaciones, precio esperado es precio de esa presentación y `unidad_esperada` (base) y `factor_esperado` son obligatorios. Si el cliente envía cualquier ampliación F4, debe incluir la versión de configuración esperada; el frontend F4 la envía siempre. Cualquier cambio en precio, unidad, factor o versión esperado produce 409 con revisión explícita. No se acepta asignación de lotes desde la venta.

**Cantidad de venta y cantidad base son diferentes:** `DetalleVenta.cantidad` y `precio_unitario` representan cantidad/precio de la operación elegida, y `subtotal = HALF_UP(cantidad × precio_unitario, 2)`. Se agregan `cantidad_base`, `presentacion_id`, `presentacion_nombre`, `factor_conversion`, `lotes` (asignaciones de salida) y `origen_stock=sin_lotes|con_lotes`. `unidad` sigue siendo unidad base. Ejemplo: `2.000` cajas × `12.000000` unidades/caja ⇒ `cantidad_base=24.000`; dos cajas de precio 30.00 dan subtotal 60.00, no 720.00.

La restricción de enteros se aplica a **cantidad base**. Media caja de 12 → 6 unidades es válida; media unidad base no. Las ventas previas conservan cantidad/precio/subtotal/unidad y todos sus registros: columnas nuevas quedan null, y lectura adapta `cantidad_base=cantidad`, `factor_conversion=1.000000`, presentación null y lotes vacíos. No completar filas históricas con lotes supuestos. B2 debe adaptar el constraint de enteros y validación del vínculo para que use cantidad base efectiva; el constraint de subtotal sigue usando cantidad operativa.

Sigue habiendo un vínculo/movimiento de salida por detalle y uno de entrada al anular. Los lotes se desglosan en asignaciones **de esos movimientos**, no duplicando el movimiento total ni el vínculo F3. Cada devolución con origen conocido referencia la asignación de salida y devuelve su cantidad exacta al lote original, con snapshot original y sin una segunda distribución FEFO. Restaurar stock vencido no vuelve vendible ese lote.

GET detalle agrega `requiere_asignacion_historica`, lista de IDs de detalles sin lotes originales cuyo producto hoy controla lotes. POST anulación conserva F3 y agrega opcional `asignaciones_historicas`, lista `{detalle_id,lotes}`. Cada lote es `{lote_id,cantidad}` o `{codigo,fecha_vencimiento,cantidad}` en base; suman exactamente la cantidad base histórica. Solo se admite para esos detalles requeridos, sin duplicados u omisiones. El actor identifica lotes físicos verificables; si no tiene esa información, se rechaza el envío explicando qué falta, sin una devolución parcial o lote genérico inventado. La ruta de opciones de devolución permite escoger los lotes de ese producto sin exigir listar productos/inventario.

El permiso anular_venta permite esa recepción interna y crear el lote de devolución identificado, sin registrar_entrada. Si el producto exige fecha se debe informar la fecha real, incluso vencida. Guardar la asignación como evidencia de devolución histórica, no como origen original conocido; la venta previa no se reescribe. Los otros detalles devuelven automáticamente a su origen o al saldo sin lotes si aún no hay control. La anulación completa sigue siendo una sola transacción.

### Idempotencia, versiones y bloqueo

Claves separadas por negocio y operación: movimientos, transición, confirmación, anulación y carga de archivo. Repetir actor+entrada normalizada recupera el registro original; diferente actor o contenido: 409 `conflict`, sin filtrar el registro. Autorización actual se revalida antes de replay y después de esperas. No exigir precio/versión actuales para recuperar una operación que ya se confirmó: primero comparar huella normalizada y devolver el resultado persistido autorizado.

Las huellas F3 ya guardadas conservan su algoritmo. Agregar `version_contrato` en venta/anulación, inicial 1 para filas y entradas legadas; formato F4 usa 2 e incluye los nuevos campos enviados normalizados. Para confirmar, no incluir la distribución FEFO calculada en la huella de solicitud. Ordenar líneas por producto y devoluciones por detalle/lote, preservando el índice de entrada para errores por fila. No cambiar la clave tras un resultado incierto, ni reintentar automáticamente POST. Una respuesta abortada puede haber confirmado en DB.

Orden obligatorio de una operación de stock: transacción → bloqueo de configuración compartido → Venta por ID si es anulación → productos por ID ascendente → existencias por producto ascendente → lotes/saldos por ID ascendente → escritura → revalidación de acceso. Servicios de confirmación, inventario y transición comparten este orden; editar producto/presentación no puede adquirir después un bloqueo que ya haya adquirido en orden inverso. B2 publica la primitiva de configuración; se implementa con advisory lock transaccional compartido por negocio. PATCH de configuración usa el mismo lock en modo exclusivo antes de tocar filas. Así no serializa todas las ventas del negocio entre sí y sí impide cambiar reglas durante una escritura.

Constraints físicos: unicidad, rangos, sumas de una misma fila y huellas. Relaciones entre tablas, suma global por lote y pertenencia: servicios validados bajo esos bloqueos, más conciliación independiente en tests. No afirmar que un CHECK ordinario consulta otras tablas. Prohibir bulk/update/SQL directo en escrituras del dominio, salvo migraciones controladas.

### Archivos y errores

`ArchivoProducto`: `{id,negocio_id,producto_id,nombre_original,tipo,mime,tamano,sha256,activo,creado_en}`. `tipo=imagen|documento`; nombre original seguro hasta 150; tamaño en bytes; SHA-256 de 64 caracteres. No exponer ruta de almacenamiento o URL pública. Máximo 5 imágenes y 5 documentos activos por producto. POST multipart requiere `archivo` binario, `tipo` y `clave_operacion`; campos extra rechazados. PATCH solo acepta `activo` booleano; reactivar respeta límites/capacidad. Para descargar basta el permiso indicado aunque la capacidad de nuevas cargas esté apagada.

Validar contenido: imagen decodificable y coherente con JPEG/PNG/WebP; PDF legible, no cifrado, sin acciones JavaScript o adjuntos ejecutables. Rechazar SVG/HTML, archivo vacío, extensión/MIME engañosos y exceso de tamaño. No ejecutar o servir como contenido activo lo cargado. Descargar como adjunto con Content-Type validado, `X-Content-Type-Options: nosniff` y `Cache-Control: private, no-store`. Las imágenes de vista previa se obtienen por el mismo acceso autenticado y se representan con una URL de objeto temporal del navegador.

La transacción DB no convierte el almacenamiento de archivos en transaccional. Validar y dejar temporal privado, guardar contenido en destino privado y confirmar metadatos bajo bloqueo; ante rollback confirmado compensar el archivo nuevo. Si el resultado del commit es incierto, no borrarlo sin comprobar referencias desde una conexión nueva. Un fallo abrupto puede dejar un huérfano privado: un comando de limpieza idempotente de B7 comprueba referencias y antigüedad antes de eliminar, exclusivamente dentro de los directorios de staging y objetos de producto gestionados por ese almacenamiento. Nunca publica un registro exitoso sin contenido y no modifica archivos de una carga previa al reintentar. La huella incluye actor/producto/tipo/nombre normalizado y hash de contenido.

Errores conservan `{code,detail,errors}` con arrays de strings por campo y rutas planas: `atributos.0.valor`, `lotes.1.cantidad`, `asignaciones_historicas.0.lotes.0.fecha_vencimiento`. No cadenas HTML o stacks. Usar:

| HTTP / code | Casos |
|---|---|
| 400 / validation_error | Tipo, relación ajena en cuerpo, capacidad apagada, conversión imposible, stock insuficiente, fecha/atributo inválido, código duplicado o asignación faltante. |
| 403 / not_authenticated | Falta sesión válida, según F1. |
| 403 / permission_denied | Contexto o permisos insuficientes, según F1. |
| 403 / csrf_failed | CSRF; refrescar token y permitir reintento manual, no replay automático. |
| 404 / not_found | ID ajeno/inexistente en ruta, página inexistente o transición todavía inexistente. |
| 409 / conflict | Versión/precio/unidad/factor esperado distinto, clave incompatible, política o factor usado protegido, transición ya realizada o nueva anulación de venta anulada. `errors:{}` como F3. |
| 405 / method_not_allowed | Método no publicado. |

Fallos inesperados de DB/almacenamiento son errores del servidor con rollback/compensación, no falsas validaciones 400. Usar el formato de errores existente; ampliar OpenAPI de las vistas implementadas en sus issues, no publicar esta especificación como endpoints ejecutables.

### Ejemplos JSON normativos

Los IDs son ilustrativos; no identifican necesariamente filas del seeder. Reemplazarlos por referencias de la propia base. Estos ejemplos pertenecen a F4, no son evidencia de endpoints ya implementados. En JSON los comentarios se escriben fuera del bloque.

PATCH `configuracion/productos/`, versión leída previamente:

```json
{"version_esperada":0,"unidades_habilitadas":["unidad","kg","g","litro","ml","m","cm","mm","m2","m3"],"marcas":true,"fabricantes":true,"atributos":true,"presentaciones":true,"codigos_barras":true,"imagenes":true,"documentos":true,"lotes":true,"vencimientos":true,"dias_alerta_vencimiento":30}
```

200 ConfiguracionProductos; la lista cerrada se devuelve sin necesidad de otra ruta de unidades:

```json
{
  "negocio_id":10,"version":1,
  "unidades_habilitadas":["unidad","kg","g","litro","ml","m","cm","mm","m2","m3"],
  "marcas":true,"fabricantes":true,"atributos":true,"presentaciones":true,
  "codigos_barras":true,"imagenes":true,"documentos":true,"lotes":true,
  "vencimientos":true,"dias_alerta_vencimiento":30,
  "unidades_disponibles":[
    {"codigo":"unidad","nombre":"Unidad","dimension":"conteo","factor_referencia":"1.000000"},
    {"codigo":"kg","nombre":"Kilogramo","dimension":"masa","factor_referencia":"1.000000"},
    {"codigo":"g","nombre":"Gramo","dimension":"masa","factor_referencia":"0.001000"},
    {"codigo":"litro","nombre":"Litro","dimension":"volumen","factor_referencia":"1.000000"},
    {"codigo":"ml","nombre":"Mililitro","dimension":"volumen","factor_referencia":"0.001000"},
    {"codigo":"m","nombre":"Metro","dimension":"longitud","factor_referencia":"1.000000"},
    {"codigo":"cm","nombre":"Centímetro","dimension":"longitud","factor_referencia":"0.010000"},
    {"codigo":"mm","nombre":"Milímetro","dimension":"longitud","factor_referencia":"0.001000"},
    {"codigo":"m2","nombre":"Metro cuadrado","dimension":"superficie","factor_referencia":"1.000000"},
    {"codigo":"m3","nombre":"Metro cúbico","dimension":"volumen","factor_referencia":"1000.000000"}
  ]
}
```

POST `marcas/`: `{"nombre":"Marca de prueba"}`. Respuesta 201:

```json
{"id":5,"negocio_id":10,"nombre":"Marca de prueba","activo":true}
```

POST `categorias/3/atributos/`, definición de selección; para otros tipos omitir opciones o enviar `[]`:

```json
{"codigo":"material","etiqueta":"Material","tipo":"seleccion","obligatorio":true,"opciones":[{"codigo":"acero","etiqueta":"Acero","activo":true},{"codigo":"bronce","etiqueta":"Bronce","activo":true}]}
```

POST `productos/`, alta básica con extensiones habilitadas; guardar marca, atributo y código es parte de la misma transacción:

```json
{"categoria_id":3,"sku":"TORNILLO-001","nombre":"Tornillo de prueba","descripcion":"Ejemplo ficticio","unidad":"unidad","precio_venta":"3.00","stock_minimo":"5.000","marca_id":5,"fabricante_id":null,"codigo_barras":"0001234567890","atributos":[{"atributo_id":8,"valor":"acero"}],"control_lotes":false,"control_vencimiento":false}
```

POST `productos/42/presentaciones/`; `cantidad` no se guarda en la presentación:

```json
{"nombre":"Caja de 12","factor":"12.000000","precio_venta":"30.00","codigo_barras":"0001234567891"}
```

POST `productos/42/transicion-lotes/`, suponiendo existencia física **100.000**, versión 1, sin control previo. Suma 100.000 y no agrega inventario:

```json
{"version_esperada":1,"configuracion_version_esperada":1,"unidad_esperada":"unidad","clave_operacion":"12000000-0000-4000-8000-000000000001","motivo":"Identificación del stock existente","control_vencimiento":true,"lotes":[{"codigo":"F-01","fecha_vencimiento":"2027-12-31","cantidad":"20.000"},{"codigo":"F-02","fecha_vencimiento":"2028-12-31","cantidad":"80.000"}]}
```

La respuesta 201 tiene `cantidad:"100.000"`, `version_anterior:1`, `version_posterior:2` y los lotes creados con su identificación. La lectura de existencia conserva cantidad 100.000, ahora versión 2. En estos ejemplos los lotes resultantes son 201 y 202.

POST `movimientos/`, otra recepción de una caja a lote nuevo; la asignación expresa 12 unidades base:

```json
{"producto_id":42,"tipo":"entrada","cantidad":"1.000","presentacion_id":9,"factor_esperado":"12.000000","unidad_esperada":"unidad","configuracion_version_esperada":1,"version_esperada":2,"motivo":"Recepción ficticia","clave_operacion":"12000000-0000-4000-8000-000000000002","lotes":[{"codigo":"F-03","fecha_vencimiento":"2029-12-31","cantidad":"12.000"}]}
```

POST `ajustes/`, caso alternativo a la recepción anterior: con 20.000 y 80.000, ajustar solo el primer lote a 18.000 deja total 98.000. No confundir objetivos con deltas:

```json
{"producto_id":42,"stock_objetivo":"98.000","version_esperada":2,"configuracion_version_esperada":1,"unidad_esperada":"unidad","motivo":"Conteo físico","clave_operacion":"12000000-0000-4000-8000-000000000003","lotes":[{"lote_id":201,"stock_objetivo":"18.000"}]}
```

POST `ventas/`, caso independiente después de la transición, sin ejecutar los dos ejemplos anteriores. Vender dos cajas, con versión de configuración 1, descuenta 24.000 unidades base:

```json
{"clave_operacion":"12000000-0000-4000-8000-000000000004","observaciones":"","configuracion_version_esperada":1,"detalles":[{"producto_id":42,"presentacion_id":9,"cantidad":"2.000","precio_unitario_esperado":"30.00","unidad_esperada":"unidad","factor_esperado":"12.000000"}]}
```

201 VentaDetalle; `detalles[].lotes[].cantidad` es cantidad asignada positiva en base; el movimiento de salida correspondiente tiene delta negativo:

```json
{
  "id":70,"negocio_id":10,"estado":"confirmada","total":"60.00",
  "vendedor":{"id":20,"username":"operador","is_active":true},
  "creado_en":"2026-12-04T10:00:00-05:00",
  "clave_operacion":"12000000-0000-4000-8000-000000000004","observaciones":"",
  "detalles":[{
    "id":71,"producto_id":42,"sku":"TORNILLO-001","nombre":"Tornillo de prueba",
    "unidad":"unidad","cantidad":"2.000","precio_unitario":"30.00","subtotal":"60.00",
    "cantidad_base":"24.000","presentacion_id":9,"presentacion_nombre":"Caja de 12",
    "factor_conversion":"12.000000","origen_stock":"con_lotes",
    "lotes":[
      {"asignacion_id":301,"lote_id":201,"codigo":"F-01","fecha_vencimiento":"2027-12-31","cantidad":"20.000"},
      {"asignacion_id":302,"lote_id":202,"codigo":"F-02","fecha_vencimiento":"2028-12-31","cantidad":"4.000"}
    ]
  }],
  "anulacion":null,"requiere_asignacion_historica":[]
}
```

POST `ventas/70/anulacion/`, devuelve 20.000 al lote 201 y 4.000 al 202, con un único movimiento total de +24.000:

```json
{"clave_operacion":"12000000-0000-4000-8000-000000000005","motivo":"Corrección de prueba"}
```

Venta histórica distinta: si el detalle 81 tenía 3.000 unidades sin lotes y ahora requiere identificación, GET detalle informa `requiere_asignacion_historica:[81]`. POST anulación recibe la asignación físicamente comprobada:

```json
{"clave_operacion":"12000000-0000-4000-8000-000000000006","motivo":"Devolución histórica identificada","asignaciones_historicas":[{"detalle_id":81,"lotes":[{"lote_id":201,"cantidad":"3.000"}]}]}
```

Ejemplos de errores, sin escrituras parciales:

```json
{"code":"validation_error","detail":"Revisa los campos indicados.","errors":{"lotes.0.cantidad":["La suma de lotes debe coincidir con la cantidad base."]}}
```

```json
{"code":"conflict","detail":"La configuración cambió. Revisa los datos antes de confirmar.","errors":{}}
```

### Puesta en marcha y ampliación del dataset

El seeder v1 ya se integra mediante #118/PR #119. B1 no cambia su esquema o comportamiento. Antes de desarrollar, ejecutar la [guía vigente](backend/SEED_DESARROLLO.md); no hay contraseña general del repositorio ni IDs universales. Las cuentas mínimas v1 conservan exactamente sus permisos.

B2 prepara la infraestructura de pasos; B5/B6/B7/B12 implementan, respectivamente, `gestion-negocios-demo-f4-catalogos-v1`, `gestion-negocios-demo-f4-productos-v1`, `gestion-negocios-demo-f4-archivos-v1` y `gestion-negocios-demo-f4-inventario-v1`. Cada paso guarda un `CargaDesarrollo` independiente, `version=1`, IDs y fecha_base sin secretos, con dependencias, transacción y serialización. No cambiar VERSION o datos del manifiesto original, ni importar factories de tests. Un paso ya aplicado comprueba referencias y no escribe ni restaura ediciones.

La opción futura `seed_desarrollo --confirmar-desarrollo --ampliar-fase4` será publicada por B12 cuando estén integrados los cuatro pasos. Sin esa opción, el comando v1 y su JSON siguen iguales. Con ella, JSON agrega `ampliaciones` a la información inicial; las pantallas siguen consultando API, no el manifiesto. No documentar esta opción como ejecutable hasta implementarla. Si un paso necesita capacidades que el desarrollador modificó manualmente, explicar la precondición y detenerse, sin restablecer sus decisiones.

Dataset de cierre: conservar los 200 productos originales y sus ventas; añadir atributos/presentaciones/archivos mediante servicios. **80 lotes con saldo real**, distribuidos 20 tienda, 30 ferretería y 30 farmacia, sobre productos con stock distribuible. Incluir productos sin control y con control, stock físico/vendible distinto, fechas próximas/vencidas/futuras y códigos homónimos entre tenants. Fechas relativas a fecha_base del primer paso; nunca renovarlas al repetir. Los controles de configuración y la transición deben pasar por sus APIs/servicios; si el saldo local no permite el escenario previsto, rechazar la ampliación con una indicación, no reponer stock silenciosamente.

Pruebas del cierre: base vacía → migraciones → v1 → ampliaciones; base F3/v1 → migraciones F4 → ampliaciones; primera carga concurrente, repetición sin escrituras destructivas, fallo intermedio y conservación de nombres/precios/credenciales/roles. Conciliar dinero, existencia, versiones y lotes con consultas independientes y peticiones HTTP reales. Las guías de área indican quién implementa y prueba cada parte.
