from decimal import Decimal

from django.db.models import DecimalField, F, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce

from inventario.models import Existencia, SaldoLote
from inventario.vencimientos import fecha_operacion


def existencias_del_negocio(contexto, *, search="", categoria_id=None, activo=None, bajo_minimo=None):
    # Un único corte diario por consulta: físico = Existencia; vendible = suma de lotes vendibles.
    hoy = fecha_operacion()
    vendible = SaldoLote.objects.filter(
        Q(lote__fecha_vencimiento__gte=hoy)
        | Q(lote__fecha_vencimiento__isnull=True, producto__control_vencimiento=False),
        negocio_id=OuterRef("negocio_id"), producto_id=OuterRef("producto_id"),
    ).order_by().values("producto_id").annotate(total=Sum("cantidad")).values("total")
    queryset = Existencia.objects.filter(negocio_id=contexto.negocio.pk).select_related("producto__categoria").annotate(
        vendible_lotes=Coalesce(Subquery(vendible), Value(Decimal("0.000")),
                                output_field=DecimalField(max_digits=14, decimal_places=3)),
    )
    if search:
        queryset = queryset.filter(Q(producto__nombre__icontains=search) | Q(producto__sku__icontains=search))
    if categoria_id is not None:
        queryset = queryset.filter(producto__categoria_id=categoria_id)
    if activo is not None:
        queryset = queryset.filter(producto__activo=activo)
    if bajo_minimo is not None:
        lookup = "cantidad__lt" if bajo_minimo else "cantidad__gte"
        queryset = queryset.filter(**{lookup: F("producto__stock_minimo")})
    return queryset.order_by("producto_id")
