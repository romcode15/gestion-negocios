from decimal import Decimal

from django.db.models import Case, DecimalField, F, OuterRef, Prefetch, Q, Subquery, Sum, Value, When
from django.db.models.functions import Coalesce

from catalogo.models import CodigoBarras, Presentacion, Producto
from inventario.models import Existencia, SaldoLote
from inventario.vencimientos import fecha_operacion


def opciones_para_vender(contexto, *, search=""):
    """Productos y categorías activos del negocio con precio y saldo disponible.

    El saldo se resuelve con una subconsulta filtrada por el mismo negocio, en la misma
    consulta del listado (sin N+1). Incluye productos con saldo cero: el stock es informativo.
    """
    negocio_id = contexto.negocio.pk
    hoy = fecha_operacion()
    saldo = Existencia.objects.filter(negocio_id=negocio_id, producto_id=OuterRef("pk")).values("cantidad")[:1]
    vendible = SaldoLote.objects.filter(
        Q(lote__fecha_vencimiento__gte=hoy) | Q(lote__fecha_vencimiento__isnull=True, producto__control_vencimiento=False),
        negocio_id=negocio_id, producto_id=OuterRef("pk"),
    ).order_by().values("producto_id").annotate(total=Sum("cantidad")).values("total")
    codigo_producto = CodigoBarras.objects.filter(negocio_id=negocio_id, producto_id=OuterRef("pk"),
        presentacion__isnull=True, activo=True).values("codigo")[:1]
    codigo_presentacion = CodigoBarras.objects.filter(negocio_id=negocio_id,
        presentacion_id=OuterRef("pk"), activo=True).values("codigo")[:1]
    presentaciones = Presentacion.objects.filter(negocio_id=negocio_id, activo=True,
        negocio__configuracion_productos__presentaciones=True).annotate(
            codigo_barras=Case(When(negocio__configuracion_productos__codigos_barras=True,
                                   then=Subquery(codigo_presentacion)), default=Value(None)),
        ).order_by("id")
    queryset = (
        Producto.objects.filter(negocio_id=negocio_id, activo=True, categoria__activo=True)
        .annotate(disponible=Coalesce(Case(
            When(control_lotes=True, then=Subquery(vendible)), default=Subquery(saldo),
        ), Value(Decimal("0.000")), output_field=DecimalField(max_digits=14, decimal_places=3)),
            configuracion_version=F("negocio__configuracion_productos__version"),
            codigo_barras=Case(When(negocio__configuracion_productos__codigos_barras=True,
                                   then=Subquery(codigo_producto)), default=Value(None)),
        )
        .prefetch_related(Prefetch("presentaciones", queryset=presentaciones, to_attr="presentaciones_venta"))
    )
    if search:
        codigos = CodigoBarras.objects.filter(negocio_id=negocio_id, activo=True, codigo=search).filter(
            Q(presentacion__isnull=True) | Q(presentacion__activo=True, negocio__configuracion_productos__presentaciones=True),
        ).values("producto_id")
        queryset = queryset.filter(Q(nombre__icontains=search) | Q(sku__icontains=search)
                                  | Q(pk__in=Subquery(codigos), negocio__configuracion_productos__codigos_barras=True))
    return queryset.order_by("id")
