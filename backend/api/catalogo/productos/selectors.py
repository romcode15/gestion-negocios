from django.db.models import Prefetch, Q

from catalogo.models import (
    AtributoCategoria, CodigoBarras, ConfiguracionProductos, Presentacion, Producto, ValorAtributo,
)
from catalogo.unidades import UNIDADES
from inventario.lotes import disponibilidad_por_lotes
from inventario.models import Existencia
from inventario.vencimientos import fecha_operacion

DIMENSION = {codigo: dimension for codigo, _, dimension, _ in UNIDADES}


def con_lectura(queryset):
    """Precarga relaciones de lectura con un número fijo de consultas (4), sin N+1."""
    valores = ValorAtributo.objects.select_related("atributo").order_by("atributo_id", "id")
    return queryset.select_related("categoria", "marca", "fabricante").prefetch_related(
        Prefetch("valores_atributo", queryset=valores, to_attr="valores_prefetch"),
        Prefetch("categoria__atributos", queryset=AtributoCategoria.objects.filter(activo=True, obligatorio=True)
                 .order_by("id"), to_attr="obligatorios"),
        Prefetch("codigos_barras", queryset=CodigoBarras.objects.filter(activo=True, presentacion=None),
                 to_attr="codigos_base"),
    )


def _con_codigo(negocio_id, codigo):
    """IDs de productos cuyo código activo exacto es `codigo` (propio o de una presentación activa)."""
    return CodigoBarras.objects.filter(negocio_id=negocio_id, codigo=codigo, activo=True).filter(
        Q(presentacion__isnull=True) | Q(presentacion__activo=True)).values("producto_id")


def buscar(queryset, negocio_id, search):
    """Texto parcial de nombre o SKU, o código de barras exacto; sin duplicados (subconsulta, no join)."""
    if not search:
        return queryset
    return queryset.filter(Q(nombre__icontains=search) | Q(sku__icontains=search)
                           | Q(pk__in=_con_codigo(negocio_id, search.strip())))


def productos_del_negocio(contexto, *, search="", categoria_id=None, activo=None, marca_id=None,
                          fabricante_id=None, control_lotes=None, control_vencimiento=None, codigo_barras=None):
    """Productos del negocio autorizado con relaciones precargadas."""
    queryset = buscar(Producto.objects.filter(negocio_id=contexto.negocio.pk), contexto.negocio.pk, search)
    for campo, valor in (("categoria_id", categoria_id), ("activo", activo), ("marca_id", marca_id),
                         ("fabricante_id", fabricante_id), ("control_lotes", control_lotes),
                         ("control_vencimiento", control_vencimiento)):
        if valor is not None:
            queryset = queryset.filter(**{campo: valor})
    if codigo_barras:
        # Código exacto activo del producto base o de cualquiera de sus presentaciones.
        queryset = queryset.filter(pk__in=_con_codigo(contexto.negocio.pk, codigo_barras))
    return con_lectura(queryset.order_by("id"))


def opciones_de_producto(contexto, *, search=""):
    """Solo productos activos del negocio, con los campos de ProductoOpcion (contrato F2)."""
    queryset = buscar(Producto.objects.filter(negocio_id=contexto.negocio.pk, activo=True), contexto.negocio.pk, search)
    return queryset.order_by("id").only("id", "negocio_id", "sku", "nombre", "unidad")


def producto_para_operar(contexto, producto_id):
    """Producto activo con categoría activa del negocio, con lo necesario para un movimiento de inventario.

    Lectura sin bloqueos: lo mostrado no reserva stock ni sustituye la validación del servicio.
    """
    negocio_id = contexto.negocio.pk
    producto = Producto.objects.filter(negocio_id=negocio_id, pk=producto_id, activo=True,
                                       categoria__activo=True).first()
    if producto is None:
        return None
    configuracion = ConfiguracionProductos.objects.filter(negocio_id=negocio_id).first()
    codigos = configuracion is not None and configuracion.codigos_barras
    reservas = {(c.presentacion_id): c.codigo for c in CodigoBarras.objects.filter(
        negocio_id=negocio_id, producto_id=producto.pk, activo=True)} if codigos else {}
    producto.codigo_operacion = reservas.get(None)
    producto.configuracion = configuracion
    habilitadas = configuracion.unidades_habilitadas if configuracion else []
    # Unidades en que se puede expresar la operación: habilitadas y de la misma dimensión que la base.
    producto.unidades_operacion = [c for c, *_ in UNIDADES
                                   if c == producto.unidad or (c in habilitadas and DIMENSION[c] == DIMENSION[producto.unidad])]
    producto.presentaciones_operacion = []
    if configuracion is not None and configuracion.presentaciones:
        for presentacion in Presentacion.objects.filter(producto_id=producto.pk, activo=True).order_by("id"):
            presentacion.codigo_operacion = reservas.get(presentacion.pk)
            producto.presentaciones_operacion.append(presentacion)
    producto.existencia_operacion = Existencia.objects.filter(negocio_id=negocio_id, producto_id=producto.pk).first()
    producto.disponibilidad = disponibilidad_por_lotes(producto, hoy=fecha_operacion())
    return producto
