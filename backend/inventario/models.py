from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import F, Q

from catalogo.models import ModeloDeNegocio, Producto, tiene_fraccion
from catalogo.unidades import CODIGOS_UNIDAD


class RegistroDeProducto(ModeloDeNegocio):
    class Meta:
        abstract = True

    def clean(self):
        super().clean()
        if not isinstance(self.producto_id, int):
            return
        producto = Producto.objects.filter(pk=self.producto_id).values("negocio_id", "unidad").first()
        if producto is None:
            return
        if producto["negocio_id"] != self.negocio_id:
            raise ValidationError({"producto": "El producto debe pertenecer al mismo negocio que el registro."})
        if producto["unidad"] == Producto.Unidad.UNIDAD:
            errores = {
                campo: "La cantidad debe ser entera para productos por unidad."
                for campo in self.campos_cantidad if tiene_fraccion(getattr(self, campo))
            }
            if errores:
                raise ValidationError(errores)


class Existencia(RegistroDeProducto):
    campos_cantidad = ("cantidad",)

    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="existencias")
    producto = models.ForeignKey(Producto, on_delete=models.PROTECT, related_name="existencias")
    cantidad = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal("0.000"))
    version = models.BigIntegerField(default=0)

    class Meta:
        ordering = ["producto_id"]
        constraints = [
            models.UniqueConstraint(fields=["negocio", "producto"], name="existencia_unica_por_negocio_producto"),
            models.CheckConstraint(condition=Q(cantidad__gte=0), name="existencia_cantidad_no_negativa"),
            models.CheckConstraint(condition=Q(version__gte=0), name="existencia_version_no_negativa"),
        ]


class MovimientoInventario(RegistroDeProducto):
    class Tipo(models.TextChoices):
        ENTRADA = "entrada", "Entrada"
        SALIDA = "salida", "Salida"
        AJUSTE = "ajuste", "Ajuste"

    campos_cantidad = ("cantidad", "saldo_anterior", "saldo_posterior")

    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="movimientos")
    producto = models.ForeignKey(Producto, on_delete=models.PROTECT, related_name="movimientos")
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="movimientos_inventario")
    tipo = models.CharField(max_length=7, choices=Tipo.choices)
    cantidad = models.DecimalField(max_digits=14, decimal_places=3)
    saldo_anterior = models.DecimalField(max_digits=14, decimal_places=3)
    saldo_posterior = models.DecimalField(max_digits=14, decimal_places=3)
    motivo = models.CharField(max_length=255)
    clave_operacion = models.UUIDField()
    huella_solicitud = models.CharField(max_length=64, editable=False)
    creado_en = models.DateTimeField(auto_now_add=True)
    presentacion = models.ForeignKey("catalogo.Presentacion", null=True, blank=True, on_delete=models.PROTECT, related_name="movimientos")
    presentacion_nombre = models.CharField(max_length=100, null=True, blank=True)
    unidad_operacion = models.CharField(max_length=6, null=True, blank=True)
    cantidad_operacion = models.DecimalField(max_digits=14, decimal_places=3, null=True, blank=True)
    factor_conversion = models.DecimalField(max_digits=18, decimal_places=6, null=True, blank=True)

    class Meta:
        ordering = ["-creado_en", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["negocio", "clave_operacion"], name="movimiento_clave_unica_por_negocio"),
            models.CheckConstraint(condition=Q(tipo__in=["entrada", "salida", "ajuste"]), name="movimiento_tipo_valido"),
            models.CheckConstraint(condition=~Q(cantidad=0), name="movimiento_delta_no_cero"),
            models.CheckConstraint(
                condition=~Q(tipo="entrada") | Q(cantidad__gt=0), name="movimiento_entrada_positiva",
            ),
            models.CheckConstraint(
                condition=~Q(tipo="salida") | Q(cantidad__lt=0), name="movimiento_salida_negativa",
            ),
            models.CheckConstraint(
                condition=Q(saldo_anterior__gte=0, saldo_posterior__gte=0), name="movimiento_saldos_no_negativos",
            ),
            models.CheckConstraint(
                condition=Q(saldo_posterior=F("saldo_anterior") + F("cantidad")), name="movimiento_delta_concilia_saldos",
            ),
            models.CheckConstraint(
                condition=Q(huella_solicitud__regex=r"^[0-9a-f]{64}$"), name="movimiento_huella_sha256_valida",
            ),
            models.CheckConstraint(condition=(
                Q(cantidad_operacion__isnull=True, factor_conversion__isnull=True, unidad_operacion__isnull=True, presentacion__isnull=True, presentacion_nombre__isnull=True)
                | (Q(cantidad_operacion__isnull=False, factor_conversion__isnull=False, unidad_operacion__isnull=False, factor_conversion__gt=0, unidad_operacion__in=CODIGOS_UNIDAD)
                   & ~Q(cantidad_operacion=0) & Q(cantidad=F("cantidad_operacion") * F("factor_conversion")))
            ), name="movimiento_conversion_concilia"),
        ]

    def clean_fields(self, exclude=None):
        if isinstance(self.motivo, str):
            self.motivo = self.motivo.strip()
        super().clean_fields(exclude=exclude)

    def clean(self):
        super().clean()
        from catalogo.models import Presentacion
        from catalogo.unidades import convertir_a_base
        from catalogo.validacion import relacion_del_negocio
        presentacion = relacion_del_negocio(self, Presentacion, "presentacion", producto_id=self.producto_id)
        snapshots = [self.cantidad_operacion, self.factor_conversion, self.unidad_operacion]
        if all(v is None for v in snapshots) and self.presentacion_id is None and self.presentacion_nombre is None:
            return  # F2/F3 permanecen íntegros, sin completar histórico.
        if any(v is None for v in snapshots):
            raise ValidationError({"cantidad_operacion": "Completa todos los snapshots de conversión."})
        if not isinstance(self.cantidad_operacion, Decimal) or not self.cantidad_operacion.is_finite():
            raise ValidationError({"cantidad_operacion": "Usa un Decimal finito."})
        if not self.cantidad_operacion:
            raise ValidationError({"cantidad_operacion": "No puede ser cero."})
        producto = Producto.objects.filter(pk=self.producto_id).first()
        if producto:
            conversion = convertir_a_base(abs(self.cantidad_operacion), unidad_base=producto.unidad,
                unidad_operacion=None if presentacion else self.unidad_operacion,
                factor_presentacion=self.factor_conversion if presentacion else None)
            base = conversion.cantidad_base if self.cantidad_operacion > 0 else -conversion.cantidad_base
            if base != self.cantidad or self.factor_conversion != conversion.factor:
                raise ValidationError({"cantidad": "El delta base debe coincidir con la conversión guardada."})
            if presentacion and (self.factor_conversion != presentacion["factor"] or not self.presentacion_nombre or self.unidad_operacion != producto.unidad):
                raise ValidationError({"presentacion": "Completa el snapshot de la presentación del producto."})
            if not presentacion and self.presentacion_nombre is not None:
                raise ValidationError({"presentacion_nombre": "No incluyas una presentación inexistente."})

    def save(self, *, force_insert=False, force_update=False, using=None, update_fields=None):
        if not self._state.adding or force_update or update_fields is not None:
            raise ValidationError("Un movimiento existente no se puede editar.")
        return super().save(force_insert=True, using=using)

    def delete(self, *args, **kwargs):
        raise ValidationError("Un movimiento existente no se puede borrar.")


from .modelos_lotes import (  # noqa: E402,F401
    AsignacionMovimientoLote, AsignacionTransicionLote, Lote, SaldoLote, TransicionLotes,
)
