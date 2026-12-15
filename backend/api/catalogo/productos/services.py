from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework.exceptions import NotFound, ValidationError

from api.catalogo.revalidacion import contexto_actual
from catalogo.codigos import asignar_codigo
from catalogo.configuracion import bloquear_configuracion
from catalogo.models import Categoria, ConfiguracionProductos, Producto, tiene_fraccion
from inventario.models import Existencia

from .valores import aplicar_valores, archivar_de_otra_categoria

SKU_EN_USO = "Ya existe un producto con ese SKU en este negocio."
CATEGORIA_INVALIDA = "Selecciona una categoría activa del negocio."
UNIDAD_CONGELADA = "La unidad no se puede cambiar después del primer movimiento o venta."
MINIMO_ENTERO = "El stock mínimo debe ser entero para productos por unidad."
CAMPOS_EDITABLES = (
    "categoria_id", "sku", "nombre", "descripcion", "unidad", "precio_venta", "stock_minimo", "activo",
    "marca_id", "fabricante_id",
)
# El modelo informa algunos errores con el nombre de la relación; la API usa el del campo enviado.
_CAMPO_API = {"categoria": "categoria_id", "marca": "marca_id", "fabricante": "fabricante_id"}


def sku_en_uso(negocio_id, sku, *, excluir_id=None):
    queryset = Producto.objects.filter(negocio_id=negocio_id, sku=sku)
    if excluir_id is not None:
        queryset = queryset.exclude(pk=excluir_id)
    return queryset.exists()


def _configuracion(negocio_id):
    return ConfiguracionProductos.objects.filter(negocio_id=negocio_id).first()


def _bloquear_categoria(negocio_id, categoria_id):
    """Bloquea la categoría del negocio; coordina con su desactivación en B4."""
    return Categoria.objects.select_for_update().filter(negocio_id=negocio_id, pk=categoria_id).first()


def _validar_minimo(unidad, stock_minimo):
    if unidad == Producto.Unidad.UNIDAD and tiene_fraccion(stock_minimo):
        raise ValidationError({"stock_minimo": [MINIMO_ENTERO]})


def _validar_codigo(configuracion, codigo):
    if codigo is not None and not (configuracion and configuracion.codigos_barras):
        raise ValidationError({"codigo_barras": ["La capacidad de códigos de barras está deshabilitada."]})


def _guardar(producto, **kwargs):
    """Guarda en un savepoint; traduce el choque de SKU y los errores del modelo a campos de la API."""
    try:
        with transaction.atomic():
            producto.save(**kwargs)
    except (IntegrityError, DjangoValidationError) as error:
        if sku_en_uso(producto.negocio_id, producto.sku, excluir_id=producto.pk):
            raise ValidationError({"sku": [SKU_EN_USO]}) from error
        if isinstance(error, DjangoValidationError) and hasattr(error, "message_dict"):
            raise ValidationError({
                _CAMPO_API.get(campo, campo): mensajes for campo, mensajes in error.message_dict.items()
            }) from error
        raise
    return producto


@transaction.atomic
def crear_producto(contexto, *, categoria_id, sku, nombre, unidad, precio_venta, descripcion="",
                   stock_minimo=None, marca_id=None, fabricante_id=None, control_lotes=False,
                   control_vencimiento=False, codigo_barras=None, atributos=None):
    """Crea Producto, su Existencia en cero, su código y sus atributos en una sola transacción.

    Orden de bloqueo: configuración (compartido) → categoría. Los campos de Fase 4 son opcionales:
    un producto básico se crea exactamente como en Fase 2.
    """
    negocio_id = contexto.negocio.pk
    bloquear_configuracion(negocio_id)
    contexto = contexto_actual(contexto, "crear_producto")
    configuracion = _configuracion(negocio_id)
    categoria = _bloquear_categoria(negocio_id, categoria_id)
    contexto = contexto_actual(contexto, "crear_producto")
    if categoria is None or not categoria.activo:
        raise ValidationError({"categoria_id": [CATEGORIA_INVALIDA]})
    if stock_minimo is not None:
        _validar_minimo(unidad, stock_minimo)
    if sku_en_uso(negocio_id, sku):
        raise ValidationError({"sku": [SKU_EN_USO]})
    _validar_codigo(configuracion, codigo_barras)

    producto = Producto(
        negocio=contexto.negocio, categoria=categoria, sku=sku, nombre=nombre, descripcion=descripcion,
        unidad=unidad, precio_venta=precio_venta, activo=True, marca_id=marca_id, fabricante_id=fabricante_id,
        control_lotes=control_lotes, control_vencimiento=control_vencimiento,
    )
    if stock_minimo is not None:
        producto.stock_minimo = stock_minimo
    _guardar(producto)
    # El saldo inicial siempre es cero; el stock solo cambia con movimientos de inventario.
    Existencia.objects.create(negocio=contexto.negocio, producto=producto)
    asignar_codigo(producto, codigo_barras)
    aplicar_valores(producto, atributos, configuracion=configuracion)
    contexto_actual(contexto, "crear_producto")
    return producto


@transaction.atomic
def actualizar_producto(contexto, producto_id, datos):
    """Edita el catálogo; nunca modifica saldo ni versión de la existencia.

    Orden de bloqueo del contrato: configuración (compartido) → producto → existencia → categoría.
    """
    negocio_id = contexto.negocio.pk
    bloquear_configuracion(negocio_id)
    contexto = contexto_actual(contexto, "editar_producto")
    producto = Producto.objects.select_for_update(no_key=True).filter(negocio_id=negocio_id, pk=producto_id).first()
    if producto is None or not Existencia.objects.select_for_update().filter(
            negocio_id=negocio_id, producto_id=producto_id).exists():
        raise NotFound()
    contexto = contexto_actual(contexto, "editar_producto")
    configuracion = _configuracion(negocio_id)

    nueva_categoria_id = datos.get("categoria_id", producto.categoria_id)
    cambia_categoria = nueva_categoria_id != producto.categoria_id
    activo_final = datos.get("activo", producto.activo)
    if cambia_categoria or activo_final:
        categoria = _bloquear_categoria(negocio_id, nueva_categoria_id)
        contexto = contexto_actual(contexto, "editar_producto")
        # Un producto inactivo puede conservar su categoría inactiva; moverlo o reactivarlo exige una activa.
        if categoria is None or not categoria.activo:
            raise ValidationError({"categoria_id": [CATEGORIA_INVALIDA]})
        producto.categoria = categoria

    unidad_final = datos.get("unidad", producto.unidad)
    if unidad_final != producto.unidad and (producto.movimientos.exists() or producto.detalles_venta.exists()):
        raise ValidationError({"unidad": [UNIDAD_CONGELADA]})
    _validar_minimo(unidad_final, datos.get("stock_minimo", producto.stock_minimo))
    if "sku" in datos and sku_en_uso(negocio_id, datos["sku"], excluir_id=producto.pk):
        raise ValidationError({"sku": [SKU_EN_USO]})
    if "codigo_barras" in datos:
        _validar_codigo(configuracion, datos["codigo_barras"])
    if "archivar_atributos_anteriores" in datos and not cambia_categoria:
        raise ValidationError({"archivar_atributos_anteriores": ["Solo aplica al cambiar de categoría."]})

    if cambia_categoria:
        archivar_de_otra_categoria(producto, nueva_categoria_id,
                                   confirmar=datos.get("archivar_atributos_anteriores", False))
    for campo in CAMPOS_EDITABLES:
        if campo in datos and campo != "categoria_id":
            setattr(producto, campo, datos[campo])
    _guardar(producto)
    if "codigo_barras" in datos:
        asignar_codigo(producto, datos["codigo_barras"])
    if "atributos" in datos or cambia_categoria:
        aplicar_valores(producto, datos.get("atributos"), configuracion=configuracion)
    contexto_actual(contexto, "editar_producto")
    return producto
