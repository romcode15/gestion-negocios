from datetime import timedelta

from django.db.models import F, Q

from inventario.models import Lote

ALERTA = ("proximo", "vencido")


def _filtro_estado(estado, hoy, dias_alerta):
    limite = hoy + timedelta(days=dias_alerta)
    return {
        "sin_fecha": Q(fecha_vencimiento__isnull=True),
        "vencido": Q(fecha_vencimiento__lt=hoy),
        "proximo": Q(fecha_vencimiento__gte=hoy, fecha_vencimiento__lte=limite),
        "vigente": Q(fecha_vencimiento__gt=limite),
    }[estado]


def vencimientos_del_negocio(
    contexto, *, hoy, dias_alerta, estado=None, producto_id=None, search="", con_stock=True,
):
    """Lotes del negocio para alertas: por defecto próximos y vencidos que aún tienen saldo.

    Orden: fecha de vencimiento ascendente (los más urgentes primero) y luego ID. La cantidad es
    física; `vendible` la descuenta cuando el lote vence. Todo se calcula con un único corte `hoy`.
    """
    queryset = Lote.objects.filter(negocio_id=contexto.negocio.pk, saldo__isnull=False).select_related("saldo", "producto")
    if estado is None:
        filtro = Q()
        for nombre in ALERTA:
            filtro |= _filtro_estado(nombre, hoy, dias_alerta)
        queryset = queryset.filter(filtro)
    else:
        queryset = queryset.filter(_filtro_estado(estado, hoy, dias_alerta))
    if producto_id is not None:
        queryset = queryset.filter(producto_id=producto_id)
    if search:
        queryset = queryset.filter(
            Q(codigo__icontains=search) | Q(producto__nombre__icontains=search) | Q(producto__sku__icontains=search))
    if con_stock:
        queryset = queryset.filter(saldo__cantidad__gt=0)
    return queryset.order_by(F("fecha_vencimiento").asc(nulls_last=True), "id")
