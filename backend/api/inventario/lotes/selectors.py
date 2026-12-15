from datetime import timedelta

from django.db.models import F, Q

from inventario.models import Lote


def lotes_del_producto(producto, *, hoy, dias_alerta, search="", estado=None, con_stock=None):
    """Lotes con saldo del producto, ordenados por vencimiento (sin fecha al final) e ID."""
    queryset = Lote.objects.filter(
        negocio_id=producto.negocio_id, producto_id=producto.pk, saldo__isnull=False,
    ).select_related("saldo", "producto")
    if search:
        queryset = queryset.filter(codigo__icontains=search)
    if estado is not None:
        limite = hoy + timedelta(days=dias_alerta)
        queryset = queryset.filter({
            "sin_fecha": Q(fecha_vencimiento__isnull=True),
            "vencido": Q(fecha_vencimiento__lt=hoy),
            "proximo": Q(fecha_vencimiento__gte=hoy, fecha_vencimiento__lte=limite),
            "vigente": Q(fecha_vencimiento__gt=limite),
        }[estado])
    if con_stock is not None:
        queryset = queryset.filter(**{"saldo__cantidad__gt" if con_stock else "saldo__cantidad": 0})
    return queryset.order_by(F("fecha_vencimiento").asc(nulls_last=True), "id")
