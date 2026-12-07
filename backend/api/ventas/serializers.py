"""Salidas compartidas del contrato de ventas y sus ampliaciones F4."""
from rest_framework import serializers
from drf_spectacular.utils import extend_schema_field

from api.common.serializers import UsuarioSerializer
from api.inventario.movimientos.serializers import MovimientoSerializer
from ventas.models import AnulacionVenta, DetalleVenta, Venta, VinculoMovimientoVenta
from ventas.services.devoluciones import asignaciones_salida


class PresentacionVentaSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    nombre = serializers.CharField(read_only=True)
    factor = serializers.DecimalField(max_digits=18, decimal_places=6, read_only=True)
    precio_venta = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    codigo_barras = serializers.CharField(read_only=True, allow_null=True)


class AsignacionSalidaSerializer(serializers.Serializer):
    asignacion_id = serializers.IntegerField(source="pk", read_only=True)
    lote_id = serializers.IntegerField(read_only=True)
    codigo = serializers.CharField(read_only=True)
    fecha_vencimiento = serializers.DateField(read_only=True, allow_null=True)
    cantidad = serializers.SerializerMethodField()

    @extend_schema_field(serializers.DecimalField(max_digits=14, decimal_places=3))
    def get_cantidad(self, obj):
        return format(-obj.cantidad, ".3f")


class VentaProductoOpcionSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    negocio_id = serializers.IntegerField(read_only=True)
    sku = serializers.CharField(read_only=True)
    nombre = serializers.CharField(read_only=True)
    unidad = serializers.CharField(read_only=True)
    precio_venta = serializers.DecimalField(max_digits=12, decimal_places=2, coerce_to_string=True, read_only=True)
    disponible = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=True, read_only=True)
    control_lotes = serializers.BooleanField(read_only=True)
    control_vencimiento = serializers.BooleanField(read_only=True)
    codigo_barras = serializers.CharField(read_only=True, allow_null=True)
    configuracion_version = serializers.IntegerField(read_only=True)
    presentaciones = PresentacionVentaSerializer(source="presentaciones_venta", many=True, read_only=True)


class DetalleVentaSerializer(serializers.ModelSerializer):
    presentacion_id = serializers.IntegerField(read_only=True, allow_null=True)
    cantidad = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=True, read_only=True)
    precio_unitario = serializers.DecimalField(max_digits=12, decimal_places=2, coerce_to_string=True, read_only=True)
    subtotal = serializers.DecimalField(max_digits=14, decimal_places=2, coerce_to_string=True, read_only=True)
    cantidad_base = serializers.DecimalField(source="cantidad_base_efectiva", max_digits=14, decimal_places=3, read_only=True)
    factor_conversion = serializers.DecimalField(source="factor_efectivo", max_digits=18, decimal_places=6, read_only=True)
    origen_stock = serializers.SerializerMethodField()
    lotes = serializers.SerializerMethodField()

    @extend_schema_field(serializers.ChoiceField(choices=["sin_lotes", "con_lotes"]))
    def get_origen_stock(self, obj):
        return obj.origen_stock or "sin_lotes"

    @extend_schema_field(AsignacionSalidaSerializer(many=True))
    def get_lotes(self, obj):
        return AsignacionSalidaSerializer(asignaciones_salida(obj), many=True).data

    class Meta:
        model = DetalleVenta
        fields = ["id", "producto_id", "sku", "nombre", "unidad", "cantidad", "precio_unitario", "subtotal",
                  "cantidad_base", "factor_conversion", "presentacion_id", "presentacion_nombre", "origen_stock", "lotes"]
        read_only_fields = fields


class AnulacionVentaSerializer(serializers.ModelSerializer):
    usuario = UsuarioSerializer(read_only=True)

    class Meta:
        model = AnulacionVenta
        fields = ["id", "usuario", "motivo", "clave_operacion", "creado_en"]
        read_only_fields = fields


class VentaResumenSerializer(serializers.ModelSerializer):
    vendedor = UsuarioSerializer(read_only=True)
    total = serializers.DecimalField(max_digits=14, decimal_places=2, coerce_to_string=True, read_only=True)

    class Meta:
        model = Venta
        fields = ["id", "negocio_id", "estado", "total", "vendedor", "creado_en"]
        read_only_fields = fields


class VentaDetalleSerializer(VentaResumenSerializer):
    detalles = DetalleVentaSerializer(many=True, read_only=True)
    anulacion = AnulacionVentaSerializer(read_only=True, allow_null=True)
    requiere_asignacion_historica = serializers.SerializerMethodField()

    def to_representation(self, instance):
        from .lectura import preparar_lectura
        preparar_lectura([instance])
        return super().to_representation(instance)

    @extend_schema_field(serializers.ListField(child=serializers.IntegerField()))
    def get_requiere_asignacion_historica(self, obj):
        if obj.estado == Venta.Estado.ANULADA:
            return []
        return [d.pk for d in obj.detalles.all() if d.producto.control_lotes and not asignaciones_salida(d)]

    class Meta(VentaResumenSerializer.Meta):
        fields = VentaResumenSerializer.Meta.fields + ["clave_operacion", "observaciones", "detalles", "anulacion", "requiere_asignacion_historica"]
        read_only_fields = fields


class MovimientoVentaSerializer(serializers.ModelSerializer):
    movimiento = MovimientoSerializer(read_only=True)

    class Meta:
        model = VinculoMovimientoVenta
        fields = ["detalle_id", "operacion", "movimiento"]
        read_only_fields = fields
