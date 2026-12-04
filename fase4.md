# Fase 4 · Aplicación funcional con catálogo configurable y API real

## Objetivo y alcance

Terminar los flujos funcionales de administración, catálogo, inventario y ventas con React → Django → PostgreSQL. El formulario básico de producto sigue siendo sencillo; cada negocio habilita capacidades adicionales desde Configuración. No se elige un perfil de farmacia, tienda o ferretería ni se crean módulos diferentes para cada tipo de negocio.

La fase 5 queda destinada a revisión visual, accesibilidad, pruebas de uso y correcciones de los flujos ya terminados. La integración HTTP y las pruebas funcionales automatizadas pertenecen a fase 4.

El alcance incorpora unidades y conversiones compatibles, marcas, fabricantes o laboratorios, atributos por categoría, presentaciones, códigos de barras, imágenes/documentos y trazabilidad de inventario por lote y vencimiento. Se conservan categorías, productos, existencias, movimientos y ventas de fases anteriores. No incorpora facturación fiscal, contabilidad, proveedores/compras, recetas médicas ni devoluciones parciales de venta.

## Documentos obligatorios

- [README](README.md), [guía de GitHub](guiagithub.md) y contratos [fase 2](fase2.md) y [fase 3](fase3.md).
- Guías [backend](backend/README.md), [frontend](frontend/README.md), [modelo](backend/MODELOS.md) y [seguridad de API](backend/API.md).
- [Seeder común](backend/SEED_DESARROLLO.md): primera carga, cuentas, HTTP y reglas de ampliación.

Este documento define los requisitos de fase 4. **B1 debe concretar y revisar el contrato técnico antes de B2**: nombres definitivos de campos y rutas, restricciones, permisos, ejemplos JSON, errores y firmas de servicios. Los nombres nuevos propuestos abajo son la base de esa decisión, no endpoints ya disponibles. Después de B1, cualquier cambio de contrato se acuerda con Romel y Henry y se documenta antes de implementar consumidores.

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

La configuración por negocio propone capacidades `marcas`, `fabricantes`, `atributos`, `presentaciones`, `codigos_barras`, `imagenes`, `documentos`, `lotes` y `vencimientos`, inicialmente deshabilitadas. La lista de unidades habilitadas incluye las ya utilizadas para mantener compatibilidad. Las capacidades son independientes excepto `vencimientos`, que requiere `lotes`.

Habilitar una capacidad permite utilizarla, no obliga a todos los productos a adoptarla. Cada producto indica si controla lotes y vencimiento; las obligaciones se aplican a sus nuevas operaciones cuando se haya completado la transición de stock. El vencimiento y el lote se registran en la recepción de inventario, no como una fecha fija del producto.

Deshabilitar oculta nuevas capturas, pero no borra datos ni historial. Rechazar una desactivación incompatible con stock o transacciones que todavía dependan de ella; devolver motivo y procedimiento necesario, no convertir cantidades silenciosamente. Las lecturas históricas muestran sus snapshots aunque cambie la configuración.

### Catálogos y datos opcionales

| Elemento | Reglas a concretar en B1 |
|---|---|
| Marca | Catálogo del negocio con nombre y estado. Una marca opcional por producto; desactivar conserva relaciones históricas. |
| Fabricante/laboratorio | Un único catálogo con nombre y estado; una relación opcional por producto. No crear catálogos paralelos según tipo de negocio. |
| Atributos de categoría | Definición dentro de las categorías existentes: código estable, etiqueta, tipo, obligatorio y opciones si aplica. Tipos acotados: texto, decimal, booleano y selección. Validar valor/tipo y pertenencia; no crear tablas o campos SQL dinámicamente. |
| Presentación | Nombre, factor positivo respecto de unidad base, precio de venta, código opcional y estado. Precio de presentación explícito, sin calcularlo en el navegador. El factor no cambia tras utilizarse en movimientos o ventas; crear otra presentación para cambios. |
| Código de barras | Texto, preserva ceros iniciales; único dentro del negocio entre productos y presentaciones. No asumir códigos exclusivamente numéricos ni usar el ID como código. |
| Imagen/documento | Archivo asociado al producto del mismo negocio, con tipo, nombre y metadatos. Descarga autenticada con permisos, nunca una URL pública predecible. |

Al cambiar de categoría, comprobar los atributos de destino y preservar el historial; no descartar valores silenciosamente. El contrato debe establecer cómo archivar definiciones usadas o aplicar un nuevo atributo obligatorio a productos existentes sin bloquear sus lecturas.

### Unidades, cantidades y dinero

- Catálogo acotado de unidades de conteo, masa, volumen y longitud; por ejemplo unidad, kg/g, litro/ml y m/cm. B1 fija códigos y factores exactos. Habilitar solo lo que usa cada negocio, conservando las unidades actuales de sus productos.
- La unidad base del producto determina el stock. Convertir mediante `Decimal` en Django; enviar cantidades y precios como cadenas decimales. Mantener dinero de dos decimales y `ROUND_HALF_UP`, y cantidades base de tres decimales según fase 3.
- No permitir conversiones entre dimensiones incompatibles: kg → litro requiere una regla física externa que queda fuera del alcance. Las presentaciones como caja de 12 se expresan como factor de unidad base, no como unidad universal.
- Rechazar operaciones cuya conversión no sea representable en la precisión base; no redondear stock en silencio. Conteo exige cantidades base enteras. Mostrar el resultado antes de confirmar y validarlo otra vez en servidor.
- Impedir cambiar la unidad base de un producto con movimientos o ventas. Mantener snapshots de unidad, presentación, factor y precio aplicados para conservar el historial.

## Inventario, lotes y ventas

1. `Existencia` mantiene el saldo total por producto. El saldo por lote lo desglosa, no constituye otro inventario independiente. Comprobar la suma por lote tras cada operación y no permitir negativos.
2. El lote pertenece a negocio y producto; tiene identificador y vencimiento opcional o requerido según la configuración del producto. Ingresar un lote existente con fecha diferente debe rechazarse, no sobrescribirlo. B1 fija su unicidad y la zona horaria para el corte diario.
3. Para productos con stock previo, activar lotes requiere una transición auditada: distribuir el saldo disponible entre lotes sin aumentar el total, con control de versión, bloqueo, idempotencia y conciliación. No reescribir movimientos o ventas anteriores.
4. Entradas/salidas/ajustes registran autor, motivo, unidad/presentación, factor y asignación por lote. Conservar los permisos existentes, rechazo por versión desactualizada y `clave_operacion` de fases anteriores.
5. Los lotes vencidos se muestran en consultas y alertas, pero no son vendibles. Definir umbral de alerta de vencimiento por negocio. La selección automática usa primero el vencimiento más cercano (FEFO), con orden estable para empates; B1 fija el tratamiento de lotes sin fecha y selección manual.
6. La venta valida configuración, unidades, presentaciones, disponibilidad vendible y precio esperado dentro de una transacción. La API decide precio, conversión y distribución de lotes. Ante cambio de precio o disponibilidad se solicita confirmación nuevamente sin una venta parcial.
7. La anulación total devuelve exactamente la cantidad base a los lotes originales mediante vínculos auditados, aunque hoy estén vencidos o el producto esté desactivado. El vencimiento impide vender nuevamente ese stock, no conservarlo. Mantener las reglas actuales sobre negocio, sesión y permisos activos.
8. Una clave repetida con la misma operación autorizada no duplica saldos, ventas o archivos; una clave incompatible genera conflicto. Bloquear productos/lotes en orden estable y probar peticiones concurrentes con conexiones PostgreSQL distintas.
9. Las ventas antiguas conservan sus snapshots y su trazabilidad existente. El nuevo esquema debe distinguir una línea histórica sin lotes de una operación nueva que sí los exige. Anular una venta histórica después de activar lotes debe tener un procedimiento explícito en B1/B11; no inventar un lote sin fecha ni duplicar stock.

## Contrato HTTP y permisos

Mantener `/api/v1`, sesiones/cookies, CSRF, errores estructurados, paginación y aislamiento del negocio de las fases anteriores. No cambiar rutas existentes para acomodar cada pantalla.

B1 debe publicar ejemplos de solicitud/respuesta, permisos y errores de estas familias de rutas propuestas bajo `/negocios/{negocio_id}/`:

| Familia propuesta | Propósito y autorización |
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

Para archivos, limitar inicialmente imágenes JPEG/PNG/WebP a 5 MiB y documentos PDF a 10 MiB, comprobando contenido y tamaño en backend. No aceptar SVG/HTML ni confiar solo en la extensión/MIME enviado por el navegador. Proteger carga, consulta, descarga y eliminación lógica; las URLs y metadatos de otro negocio deben quedar inaccesibles. B1 especifica límites de cantidad por producto y comportamiento transaccional ante fallos de almacenamiento.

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
