from django.db.models import Prefetch, Q

from catalogo.models import AtributoCategoria, CodigoBarras, Producto, ValorAtributo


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


def productos_del_negocio(contexto, *, search="", categoria_id=None, activo=None, marca_id=None,
                          fabricante_id=None, control_lotes=None, control_vencimiento=None, codigo_barras=None):
    """Productos del negocio autorizado con relaciones precargadas."""
    queryset = Producto.objects.filter(negocio_id=contexto.negocio.pk)
    if search:
        queryset = queryset.filter(Q(nombre__icontains=search) | Q(sku__icontains=search))
    for campo, valor in (("categoria_id", categoria_id), ("activo", activo), ("marca_id", marca_id),
                         ("fabricante_id", fabricante_id), ("control_lotes", control_lotes),
                         ("control_vencimiento", control_vencimiento)):
        if valor is not None:
            queryset = queryset.filter(**{campo: valor})
    if codigo_barras:
        # Código exacto activo del producto base o de cualquiera de sus presentaciones.
        queryset = queryset.filter(pk__in=CodigoBarras.objects.filter(
            negocio_id=contexto.negocio.pk, codigo=codigo_barras, activo=True).values("producto_id"))
    return con_lectura(queryset.order_by("id"))


def opciones_de_producto(contexto, *, search=""):
    """Solo productos activos del negocio, con los campos de ProductoOpcion."""
    queryset = Producto.objects.filter(negocio_id=contexto.negocio.pk, activo=True)
    if search:
        queryset = queryset.filter(Q(nombre__icontains=search) | Q(sku__icontains=search))
    return queryset.order_by("id").only("id", "negocio_id", "sku", "nombre", "unidad")
