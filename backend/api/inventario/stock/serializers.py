from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from api.catalogo.productos.serializers import FiltrosProductosSerializer
from catalogo.models import Producto
from inventario.models import Existencia


class ProductoResumenSerializer(serializers.ModelSerializer):
    negocio_id = serializers.IntegerField(read_only=True)
    categoria_id = serializers.IntegerField(read_only=True)
    categoria_nombre = serializers.CharField(source="categoria.nombre", read_only=True)

    class Meta:
        model = Producto
        fields = ["id", "negocio_id", "sku", "nombre", "unidad", "activo", "categoria_id", "categoria_nombre"]
        read_only_fields = fields


class ExistenciaSerializer(serializers.ModelSerializer):
    negocio_id = serializers.IntegerField(read_only=True)
    producto = ProductoResumenSerializer(read_only=True)
    cantidad = serializers.DecimalField(max_digits=14, decimal_places=3, read_only=True)
    stock_minimo = serializers.DecimalField(source="producto.stock_minimo", max_digits=14, decimal_places=3, read_only=True)
    bajo_minimo = serializers.SerializerMethodField()
    control_lotes = serializers.BooleanField(source="producto.control_lotes", read_only=True)
    vendible = serializers.SerializerMethodField()
    no_vendible = serializers.SerializerMethodField()

    class Meta:
        model = Existencia
        fields = ["id", "negocio_id", "producto", "cantidad", "stock_minimo", "bajo_minimo", "version",
                  "control_lotes", "vendible", "no_vendible"]
        read_only_fields = fields

    def _vendible(self, obj):
        # Sin lotes, lo vendible es el stock físico; con lotes, la suma de lotes vigentes y sin fecha permitidos.
        return obj.vendible_lotes if obj.producto.control_lotes else obj.cantidad

    @extend_schema_field(serializers.DecimalField(max_digits=14, decimal_places=3))
    def get_vendible(self, obj):
        return format(self._vendible(obj), ".3f")

    @extend_schema_field(serializers.DecimalField(max_digits=14, decimal_places=3))
    def get_no_vendible(self, obj):
        return format(obj.cantidad - self._vendible(obj), ".3f")

    @extend_schema_field(serializers.BooleanField)
    def get_bajo_minimo(self, obj):
        return obj.cantidad < obj.producto.stock_minimo


class FiltrosExistenciasSerializer(FiltrosProductosSerializer):
    bajo_minimo = serializers.ChoiceField(choices=["true", "false"], required=False)
    # Existencias conserva los filtros F2 (#127): los de catálogo F4 no aplican aquí y se rechazan como
    # parámetros desconocidos en lugar de llegar al selector.
    marca_id = fabricante_id = control_lotes = control_vencimiento = codigo_barras = None

    def validate_bajo_minimo(self, value):
        return value == "true"
