"""Carga acotada de relaciones para las salidas completas de venta, incluidas altas y replay."""
from django.db.models import Prefetch, prefetch_related_objects

from ventas.models import DetalleVenta


def preparar_lectura(ventas):
    detalles = DetalleVenta.objects.select_related("producto").prefetch_related(
        "vinculos_movimientos__movimiento__asignaciones_lote").order_by("id")
    prefetch_related_objects(ventas, "vendedor", "anulacion__usuario", Prefetch("detalles", queryset=detalles))
