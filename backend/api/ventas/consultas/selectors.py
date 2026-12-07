from django.db.models import Exists, OuterRef, Prefetch, Q

from ventas.models import DetalleVenta, Venta


def ventas_del_negocio(contexto, *, search="", estado=None, desde=None, hasta=None):
    """Ventas del negocio autorizado para el listado, en orden -creado_en, -id.

    La búsqueda en snapshots de líneas usa EXISTS: una venta con varias líneas
    coincidentes aparece una sola vez sin necesidad de DISTINCT ni joins duplicados.
    """
    queryset = Venta.objects.filter(negocio_id=contexto.negocio.pk).select_related("vendedor")
    if search:
        lineas = DetalleVenta.objects.filter(venta_id=OuterRef("pk")).filter(
            Q(sku__icontains=search) | Q(nombre__icontains=search),
        )
        queryset = queryset.filter(Q(observaciones__icontains=search) | Exists(lineas))
    if estado is not None:
        queryset = queryset.filter(estado=estado)
    if desde is not None:
        queryset = queryset.filter(creado_en__gte=desde)
    if hasta is not None:
        queryset = queryset.filter(creado_en__lt=hasta)
    return queryset.order_by("-creado_en", "-id")


def venta_con_detalle(contexto):
    """Venta con vendedor, líneas (snapshots, orden id) y anulación auditada sin N+1."""
    return (
        Venta.objects.filter(negocio_id=contexto.negocio.pk)
        .select_related("vendedor", "anulacion__usuario")
        .prefetch_related(Prefetch("detalles", queryset=DetalleVenta.objects.select_related("producto").prefetch_related(
            "vinculos_movimientos__movimiento__asignaciones_lote").order_by("id")))
    )
