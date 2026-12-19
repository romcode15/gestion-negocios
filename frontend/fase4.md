# Frontend · Fase 4

## Estado y contrato

Esta guía forma parte de B1 (#120): especifica lo que se implementará después del cierre backend #123. Los endpoints y componentes nuevos siguen pendientes de sus issues. Leer el [contrato común](../fase4.md#contrato-técnico-b1--versión-1), el [README](README.md), la [guía del seeder](../backend/SEED_DESARROLLO.md) y la [guía GitHub](../guiagithub.md).

No copiar las reglas del contrato en otro JSON o inventar una API para desarrollar pantallas. Frontend empieza con el backend de fase 4 verificado; los contratos de TypeScript representan sus respuestas reales. Henry coordina las bases compartidas y revisa las entregas del equipo.

## Orden y propiedad

| Responsable | Issues y dependencias | Archivos |
|---|---|---|
| Henry | #132 después de #123 → #133 → #134; #135 después de #134/#139/#143 | Transporte/tipos, componentes reutilizables, configuración, navegación y cierre. |
| Diana | #136 después de #133 → #137 (también espera #134) → #138 → #139 | Catálogos, categorías/atributos, productos, presentaciones, ficha/archivos/filtros. |
| Kelvin | #140 después de #133 → #141 → #142 (también espera #138) → #143 | Inventario/lotes/transición, ventas y anulación/trazabilidad. |

Cada dependencia debe estar integrada y comprobada en `dev`. Actualizar la rama base antes de crear una rama por issue. No modificar en paralelo `src/api/`, rutas o componentes comunes: solicitar el ajuste en la base de Henry o coordinar el cambio concreto. No crear un segundo módulo de categorías, otro modal genérico o un servicio HTTP por pantalla.

## Base HTTP y tipos · Henry

La implementación de #132 usa HTTP como única fuente operativa, sin selector,
credenciales ficticias o reinicio de datos en la aplicación. Los dobles están
en `tests/doubles/`, con inyección exclusiva de pruebas. Las funciones, imports,
firmas y límites actuales están en [API.md](API.md). Este cambio requiere su PR
e integración en dev antes de iniciar #133; publicar tipos no completa los
módulos visuales posteriores.

Conservar las funciones de features, cookie de sesión, obtención/rotación CSRF, ApiException, AbortSignal y paginación. Para multipart enviar FormData, sin fijar Content-Type; el navegador define el boundary. Descarga protegida mediante fetch autenticado, comprobar estado y generar ObjectURL temporal para preview/adjunto. Revocar al reemplazar, cerrar modal, cambiar negocio o desmontar. No guardar cookies, hashes o URLs públicas en tipos del producto.

Tipos nuevos: ConfiguracionProductos, UnidadDisponible, Marca, Fabricante, DefinicionAtributo/OpcionAtributo, ValorAtributo discriminado por tipo, Presentacion, ArchivoProducto, LoteSaldo, TransicionLotes y ampliaciones de movimiento/detalle de venta del contrato. ID y versiones son number seguros; cantidades, factores y dinero son strings, nunca number operativos. No usar propiedades opcionales para ocultar un campo obligatorio de respuesta; distinguir null explícito de campo ausente de PATCH.

La lista de opciones sigue paginada, con dos elementos. Los selectores deben recorrer/cargar páginas, no asumir que dos resultados son todo el catálogo. Las definiciones de atributos y las opciones necesarias para validar un formulario se cargan completas, con límite del contrato y cancelación. Un listado administrativo requiere su permiso; los selectores usan rutas de opciones operativas.

Para inventario, B8 (#127) publica `GET productos/opciones/{producto_id}/` con
`registrar_entrada|registrar_salida|ajustar_inventario`. Henry debe tipar su
`ProductoOperacion` y su función en #132: política de lotes, configuración,
unidades compatibles, presentaciones y existencia física/vendible/versionada;
sin precios ni permiso de listado. Usarla al seleccionar producto y antes de
preparar la escritura. Está incluida en el [contrato común](../fase4.md#lotes-disponibilidad-y-transición)
y en el recorrido HTTP del cierre #123. Para ventas, usar las opciones propias
de `ventas/productos/`; para crear/editar, las de catálogo de cada campo.

## Componentes y modales · Henry

La base de #133 está en `components/formularios/`, sobre `FormModal` y los
controles existentes. Props, ejemplos, límites e inventario reutilizado:
[COMPONENTES.md](COMPONENTES.md#formularios-configurables--fase-4--133).
Esta entrega requiere revisión/integración en dev antes de sus consumidores;
no sustituye las pantallas de configuración, producto, inventario o venta.

Ampliar `src/components/ui/FormModal.tsx`, controles y feedback existentes. Los componentes de dominio reciben datos/acciones tipadas; no conceden permisos ni calculan FEFO. Mantener etiquetas, foco inicial/restauración, Escape y bloqueo durante envío; mostrar error por campo y resumen accesible cuando corresponda.

| Componente reutilizable | Propósito |
|---|---|
| Sección opcional de producto | Mostrar campos habilitados sin llenar el formulario básico de interruptores técnicos. |
| Selector paginado | Categoría, marca/fabricante, presentación y lote; busca, cancela e invalida según negocio. |
| CamposAtributos | Texto, decimal, booleano y selección; false/0 son valores válidos. |
| SelectorCantidad | Presentación o unidad base; etiquetas de cantidad operativa y equivalente base. |
| DistribucionLotes | Identificación/fecha/cantidad base y sumas visibles para recepción/transición/devolución, sin introducir lotes genéricos. |
| ArchivosProducto | Tipo/límites, selección/estado de carga y descarga protegida; no dependencias de reglas internas de storage. |
| ResumenOperacion | Estado confirmado, cantidades/unidades, versiones y enlaces de historial, con respuesta del servidor. |

Para importes de una confirmación, mostrar el resultado del servidor. Si se muestra una estimación de carrito antes de confirmar, usar una utilidad decimal exacta compartida y rotularla como estimación; no `parseFloat` para decidir el payload o éxito. En cualquier caso Django verifica cantidad base, factor y dinero.

## Configuración · Henry

La pantalla de #134 está en `features/configuracion/` y se abre en
`/negocio/configuracion` con `consultar_configuracion_productos` o
`editar_configuracion_productos`. Detalle de archivos, consumidores y
navegación: [ESTRUCTURA.md](ESTRUCTURA.md#configuración-de-productos--fase-4--134).
Requiere revisión/integración en dev antes de #137.

Una pantalla por negocio: unidades disponibles y nueve capacidades. Sin perfiles iniciales ni nombres de negocios como condición de código. Estado inicial de la API, edición con `version_esperada` y mensajes claros para dependencias/desactivación protegida. Ante 409 recargar para revisar, sin sobrescribir automáticamente la decisión de otro usuario.

Habilitar permite capturar la capacidad, no obliga a todos los productos a usarla. Explicar que un producto existente con saldo debe pasar por transición antes de controlar lotes. La política de un producto trazado ya utilizado no se convierte silenciosamente en stock básico. Cambiar configuración invalida las opciones/formularios afectados y no borra su histórico.

GET configuración admite los permisos operativos del contrato. No ocultar todo formulario de producto/venta porque el actor no tiene editar_configuracion_productos. El permiso de edición de configuración solo habilita el guardado de esa pantalla.

## Catálogo y producto · Diana

1. #136: marcas/fabricantes y definiciones de atributo dentro de categorías existentes. Altas/ediciones en modales; baja lógica y errores de nombres/definiciones usadas.
2. #137: modal básico de producto con campos F2. Agregar opcionales solo si capacidad activa y permiso correspondiente. Número/fecha de lote se capturan en inventario, no en producto.
3. #138: presentaciones y códigos; precio explícito por presentación, factor protegido después de uso y reserva de códigos como texto, incluidos ceros iniciales.
4. #139: ficha, archivos protegidos y filtros paginados. Relaciones opcionales y valores archivados siguen legibles al apagar capacidad.

La lista `atributos` enviada es el conjunto actual de valores de la categoría elegida: enviar obligatorios, omitir opcionales vacíos; nunca convertir false en ausencia. Cambiar categoría exige confirmación visible sobre el archivo de valores anteriores y validar los nuevos obligatorios. Un atributo obligatorio agregado después no bloquea mostrar el producto o cambiar solo su precio; respetar las reglas del contrato.

El alta `crear_producto` no necesita `editar_producto`. La administración posterior de presentaciones/archivos sí: no condicionar el alta básica a esos permisos ni intentar cargas no autorizadas después de crear. Con permiso editar_producto, ofrecer las acciones posteriores en ficha/modal y comunicar claramente que una carga fallida no borra el producto ya creado. Archivo y metadatos son otra operación con su propia clave/reintento; no afirmar que se guardó un archivo si solo se guardó el producto.

No editar `control_lotes` de un producto existente mediante PATCH; enlazar transición. En alta nueva puede indicarse control inicial porque todavía no hay saldo. Los datos ocultos por capacidad apagada se omiten en PATCH, no se envían null para borrarlos.

### Implementación de #137: campos avanzados del producto

- Los campos avanzados (marca, fabricante, código de barras, control de lotes y vencimiento, atributos de la categoría) aparecen solo si la capacidad está activa en la configuración del negocio (`useConfiguracionProductos`).
- Se envían solo los campos de capacidades activas. Un campo oculto nunca viaja como `null` ni con un ID de otro negocio.
- Atributos: se envían los valores con dato; `false` se envía, valores vacíos no. Al cambiar de categoría, los valores de la categoría anterior se descartan y, si el producto ya tenía atributos, aparece la casilla para archivarlos (`archivar_atributos_anteriores`). Si se vuelve a la categoría original, se restauran.
- Edición: el control de lotes y de vencimiento se muestra deshabilitado y no se envía por PATCH; solo se define al crear.
- Cambio de negocio: el modal se monta con una `key` que incluye el negocio, así que no quedan SKU, marca, atributos ni respuestas del negocio anterior.
- Errores: el mensaje de atributos que devuelve el servidor se muestra junto a los campos y no se pierden los datos escritos.
- Pruebas: `npm run test:productos-avanzados` (sin capacidades, con capacidades, error de atributos, cambio de categoría, cambio de negocio).

### Implementación de #138: presentaciones y códigos de barras

- Modal por producto (botón «Presentaciones» en la lista) con la lista, alta y edición. Solo se muestra si la capacidad `presentaciones` está activa.
- Equivalencia visible: «1 {presentación} = {factor} {unidad base}», con factor y precio como cadenas decimales.
- Factor mayor que cero y con precisión representable (6 decimales). Un factor ya usado no cambia: el servidor responde 409 y el modal muestra el motivo.
- Edición por PATCH con solo los campos que cambian.
- Códigos de barras como texto que conserva ceros iniciales; vacío envía `null`. Un código repetido en el negocio se muestra junto al campo.
- Pruebas: `npm run test:productos-avanzados`, escenario de presentaciones.

### Implementación de #139: ficha, archivos privados y filtros

- Ficha por producto (botón «Ficha» en la lista) con datos básicos, opcionales (marca, fabricante, código de barras), control por lote en solo lectura, atributos (los archivados siguen visibles como solo lectura) y presentaciones en solo lectura.
- Archivos privados con el cliente compartido de F1: subida como `multipart` con `clave_operacion` UUID (al reintentar la misma carga se reutiliza la clave; otro archivo genera una nueva), vista previa y descarga mediante una URL temporal creada desde un Blob, y baja/reactivación lógica con PATCH de `activo`.
- Validación local antes de enviar: JPEG, PNG o WebP de hasta 5 MiB para imagen; PDF de hasta 10 MiB para documento. El servidor revalida todo. Los tipos ofrecidos dependen de las capacidades `imagenes` y `documentos`.
- Las URLs temporales se liberan al cerrar la ficha, al desmontar el panel y al cambiar de negocio (el panel se recrea por negocio y producto).
- Filtros de la lista: ID de marca, ID de fabricante y código de barras, además de texto, categoría y estado. Los IDs se validan en el cliente y el backend (B8) aplica el filtro.
- Pruebas: `npm run test:ficha-archivos` cubre validación local, subida, vista previa, baja/reactivación, errores de archivo inválido, idempotencia por clave (misma clave y contenido devuelve el original; otro contenido responde 409), liberación de URLs, filtros inválidos y el botón Ficha.
- Pendiente de verificación fuera de este entorno: `verificar_postgres.py --integracion-frontend --seed-desarrollo` y `verificar_swagger.mjs` contra Django/PostgreSQL real.

## Inventario y lotes · Kelvin

Ampliar modales F2. Cantidad de entrada/salida es de la presentación/unidad de operación; distribución de lotes siempre en base, indicada en cada campo. Enviar configuración/unidad esperadas y, con presentación, factor esperado: un saldo sin cambios no garantiza que el factor siga igual. La API confirma conversión. Ajuste captura objetivo en base, no delta, y los objetivos de lotes modificados; los otros lotes conservan saldo.

La transición muestra existencia/versión actuales y distribuye exactamente ese saldo: no es una entrada nueva. Una clave estable por intento, motivo e identificación verificada de lote/fecha. Si total es cero, distribución vacía; nunca crear un lote ficticio para cumplir la suma. Mostrar el registro confirmado y nueva versión, no un movimiento de cantidad cero.

Consulta de existencia muestra stock físico y vendible separados; mínimo continúa comparándose con físico. Estados vencido/próximo/vigente/sin_fecha y corte los decide Django. No clasificar usando el reloj del navegador como autoridad. Permitir retiro manual de vencidos con motivo si se tiene registrar_salida; no mostrarlos como disponibles para venta.

Un 409 de versión obliga a revisar stock/versión y preparar una solicitud nueva; un resultado incierto conserva clave y cuerpo para recuperar la operación original. La cancelación local no demuestra rollback del servidor. Guardar payload original hasta resolver el intento, limpiándolo solo al salir/cambiar contexto según la lógica de operación pendiente ya existente.

## Ventas y anulación · Kelvin

Selector de ventas usa opciones específicas con solo registrar_venta. No consultar productos, configuración editable, existencias administrativas o lotes generales para conseguir las mismas opciones. Seleccionar presentación determina precio/factor esperado; escanear/buscar un código de presentación debe seleccionar esa presentación, no vender una unidad base por defecto. Sigue habiendo una línea por producto.

Carrito muestra cantidad operativa, presentación/unidad, equivalente base y precio esperado. El backend asigna FEFO. No pedir lote manual al vender. Versión de configuración y snapshots esperados se envían en formato F4. Un 409 de precio/factor/configuración vuelve a revisión explícita, no cambia el carrito y lo confirma por su cuenta.

En detalle, `cantidad` es cantidad operativa; `cantidad_base` es stock descontado. Mostrar, por ejemplo, **2 cajas de 12 — 24 unidades base — 60.00**. No multiplicar precio de caja por cantidad base. Ventas F3 exponen identidad factor 1 y no se inventan lotes.

Anular devuelve a lotes de origen del servidor, incluso hoy vencidos o producto desactivado. No recalcular FEFO. Si `requiere_asignacion_historica` contiene detalles, mostrar el formulario de identificación verificada y consumir `ventas/{id}/lotes-devolucion/opciones/` con detalle_id. Si el usuario no conoce el lote real, mostrar qué información falta y no confirmar una devolución inventada. Después mostrar evidencia de devolución histórica diferenciada de salida originalmente trazada.

Una cuenta solo anular mantiene el recorrido por ID de F3 y la consulta mínima necesaria; no obligarla a listar ventas/productos/inventario. Roles listar, registrar y anular siguen siendo independientes. Una anulación repetida con la misma clave no duplica stock; una distinta sobre venta anulada muestra el resultado actual sin reenviar automáticamente.

## Datos, pruebas y cierre

Usar el [seeder vigente](../backend/SEED_DESARROLLO.md) desde la base local y sus ampliaciones cuando #131 las implemente. Los IDs se consultan, no se fijan; no incorporar el JSON del manifiesto como base del frontend. `seed_admin_*` permite el recorrido de cada negocio; roles mínimos y `seed_compartido` no se amplían para que una pantalla funcione.

| Recorrido HTTP de cierre | Comprobaciones |
|---|---|
| Básico | Producto sin campos adicionales, recepción sin lotes, venta/anulación y persistencia tras recarga. |
| Configurable | Habilitar unidades/capacidades, catálogos/atributos, producto/presentación y archivo privado. |
| Trazado | Distribuir stock previo, recibir lote, consultar vencidos/vendible, vender FEFO y devolver al origen. |
| Histórico | Leer venta F3, activar control del producto y anular con identificación verificada requerida. |
| Acceso/contexto | Roles mínimos, cuenta inactiva/compartida, IDs ajenos, cambio rápido de negocio, respuesta tardía y logout. |
| Reintentos | CSRF, respuesta perdida, doble clic, precio/versiones modificados y commit tardío sin duplicados. |

Pruebas unitarias/DOM pueden usar dobles dentro de tests, pero la evidencia de integración llama Django/PostgreSQL reales. El verificador temporal se amplía con estos recorridos, sin convertir todo `fetch` en respuestas predeterminadas. Mantener limpieza de raíces DOM, ObjectURL, listeners y servidores.

Comandos desde frontend: `npm.cmd run lint`, `npm.cmd run build`, `npm.cmd test`. Desde backend: `tools/verificar_postgres.py --integracion-frontend --seed-desarrollo`; tras #131, ampliar la herramienta para recorrer también sus pasos del dataset. No hace falta un navegador para la evidencia funcional automatizada; fase 5 revisa presentación, uso y accesibilidad manualmente.

El cierre #135 entrega pantallas conectadas y persistentes. El PR debe indicar cuenta/negocio/escenario, acciones y resultados sin contraseñas. No dejar conexiones, endpoints o funcionalidades base para fase 5 ni marcar revisión visual realizada si solo se ejecutaron tests DOM.
