"""Integridad y registros de lotes. Los servicios transaccionales corresponden a B9–B11."""
from decimal import Decimal
from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import RegexValidator
from django.db import models
from django.db.models import F, Q

from catalogo.validacion import HUELLA_VALIDA, MAX_ENTERO_SEGURO, conservar_identidad, relacion_del_negocio, texto_limpio
from .models import MovimientoInventario, RegistroDeProducto


class Lote(RegistroDeProducto):
    campos_cantidad = ()
    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="lotes")
    producto = models.ForeignKey("catalogo.Producto", on_delete=models.PROTECT, related_name="lotes")
    codigo = models.CharField(max_length=100)
    fecha_vencimiento = models.DateField(null=True, blank=True)
    creado_en = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = [F("fecha_vencimiento").asc(nulls_last=True), "id"]
        constraints = [models.UniqueConstraint(fields=["negocio", "producto", "codigo"], name="lote_codigo_unico_producto")]

    def clean_fields(self, exclude=None):
        self.codigo = texto_limpio(self.codigo)
        super().clean_fields(exclude=exclude)

    def clean(self):
        super().clean()
        conservar_identidad(self, "producto_id", "codigo", "fecha_vencimiento")
        if self.producto_id:
            from catalogo.models import Producto
            producto = Producto.objects.filter(pk=self.producto_id).first()
            if producto and (not producto.control_lotes or (producto.control_vencimiento and self.fecha_vencimiento is None)):
                raise ValidationError({"producto": "El producto debe controlar lotes y completar el vencimiento requerido."})


class SaldoLote(RegistroDeProducto):
    campos_cantidad = ("cantidad",)
    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="saldos_lote")
    producto = models.ForeignKey("catalogo.Producto", on_delete=models.PROTECT, related_name="saldos_lote")
    lote = models.OneToOneField(Lote, on_delete=models.PROTECT, related_name="saldo")
    cantidad = models.DecimalField(max_digits=14, decimal_places=3, default=0)
    version = models.BigIntegerField(default=0)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(cantidad__gte=0), name="saldo_lote_no_negativo"),
            models.CheckConstraint(condition=Q(version__gte=0, version__lte=MAX_ENTERO_SEGURO), name="saldo_lote_version_valida"),
        ]

    def clean(self):
        super().clean()
        relacion_del_negocio(self, Lote, "lote", producto_id=self.producto_id)
        conservar_identidad(self, "producto_id", "lote_id")


class RegistroLoteInmutable(RegistroDeProducto):
    class Meta:
        abstract = True

    def save(self, *, force_insert=False, force_update=False, using=None, update_fields=None):
        if not self._state.adding or force_update or update_fields is not None:
            raise ValidationError("Un registro histórico de lotes no se puede editar.")
        return super().save(force_insert=True, using=using)

    def delete(self, *args, **kwargs):
        raise ValidationError("Un registro histórico de lotes no se puede borrar.")


class AsignacionMovimientoLote(RegistroLoteInmutable):
    campos_cantidad = ("cantidad", "saldo_anterior", "saldo_posterior")
    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="asignaciones_movimiento_lote")
    producto = models.ForeignKey("catalogo.Producto", on_delete=models.PROTECT, related_name="asignaciones_movimiento_lote")
    movimiento = models.ForeignKey(MovimientoInventario, on_delete=models.PROTECT, related_name="asignaciones_lote")
    lote = models.ForeignKey(Lote, on_delete=models.PROTECT, related_name="asignaciones_movimiento")
    cantidad = models.DecimalField(max_digits=14, decimal_places=3)
    saldo_anterior = models.DecimalField(max_digits=14, decimal_places=3)
    saldo_posterior = models.DecimalField(max_digits=14, decimal_places=3)
    codigo = models.CharField(max_length=100)
    fecha_vencimiento = models.DateField(null=True, blank=True)
    origen_asignacion = models.OneToOneField("self", on_delete=models.PROTECT, null=True, blank=True, related_name="devolucion")
    devolucion_historica = models.BooleanField(default=False)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["movimiento", "lote"], name="asignacion_movimiento_lote_unica"),
            models.CheckConstraint(condition=~Q(cantidad=0), name="asignacion_lote_delta_no_cero"),
            models.CheckConstraint(condition=Q(saldo_anterior__gte=0, saldo_posterior__gte=0), name="asignacion_lote_saldos_no_negativos"),
            models.CheckConstraint(condition=Q(saldo_posterior=F("saldo_anterior") + F("cantidad")), name="asignacion_lote_delta_concilia"),
            models.CheckConstraint(condition=Q(origen_asignacion__isnull=True) | Q(devolucion_historica=False, cantidad__gt=0), name="asignacion_lote_origen_conocido"),
            models.CheckConstraint(condition=Q(devolucion_historica=False) | Q(cantidad__gt=0), name="asignacion_historica_es_entrada"),
        ]

    def clean(self):
        super().clean()
        if not isinstance(self.cantidad, Decimal) or not self.cantidad.is_finite():
            raise ValidationError({"cantidad": "Usa un Decimal finito."})
        lote = relacion_del_negocio(self, Lote, "lote", producto_id=self.producto_id)
        movimiento = relacion_del_negocio(self, MovimientoInventario, "movimiento", producto_id=self.producto_id)
        if lote and (self.codigo != lote["codigo"] or self.fecha_vencimiento != lote["fecha_vencimiento"]):
            raise ValidationError({"lote": "El snapshot debe coincidir con el lote identificado."})
        if movimiento and ((movimiento["tipo"] == "entrada" and self.cantidad <= 0) or (movimiento["tipo"] == "salida" and self.cantidad >= 0)):
            raise ValidationError({"cantidad": "El signo debe coincidir con el tipo de movimiento."})
        origen = relacion_del_negocio(self, type(self), "origen_asignacion", producto_id=self.producto_id)
        if origen:
            if origen["lote_id"] != self.lote_id or origen["cantidad"] >= 0 or self.cantidad != -origen["cantidad"] or origen["origen_asignacion_id"] is not None:
                raise ValidationError({"origen_asignacion": "La devolución debe restituir exactamente la salida original del lote."})
            from ventas.models import VinculoMovimientoVenta
            salida = VinculoMovimientoVenta.objects.filter(movimiento_id=origen["movimiento_id"], operacion="venta").first()
            retorno = VinculoMovimientoVenta.objects.filter(movimiento_id=self.movimiento_id, operacion="anulacion").first()
            if not salida or not retorno or salida.detalle_id != retorno.detalle_id:
                raise ValidationError({"origen_asignacion": "Salida y devolución deben corresponder al mismo detalle de venta."})


class TransicionLotes(RegistroLoteInmutable):
    campos_cantidad = ("cantidad",)
    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="transiciones_lotes")
    producto = models.OneToOneField("catalogo.Producto", on_delete=models.PROTECT, related_name="transicion_lotes")
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="transiciones_lotes")
    motivo = models.CharField(max_length=255)
    cantidad = models.DecimalField(max_digits=14, decimal_places=3)
    version_anterior = models.BigIntegerField()
    version_posterior = models.BigIntegerField()
    control_vencimiento = models.BooleanField()
    clave_operacion = models.UUIDField()
    huella_solicitud = models.CharField(max_length=64, validators=[RegexValidator(HUELLA_VALIDA)], editable=False)
    creado_en = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["negocio", "clave_operacion"], name="transicion_clave_unica_negocio"),
            models.CheckConstraint(condition=Q(cantidad__gte=0), name="transicion_cantidad_no_negativa"),
            models.CheckConstraint(condition=Q(version_anterior__gte=0, version_posterior__lte=MAX_ENTERO_SEGURO) & Q(version_posterior=F("version_anterior") + 1), name="transicion_version_concilia"),
            models.CheckConstraint(condition=Q(huella_solicitud__regex=HUELLA_VALIDA), name="transicion_huella_valida"),
        ]

    def clean_fields(self, exclude=None):
        self.motivo = texto_limpio(self.motivo)
        super().clean_fields(exclude=exclude)

    def clean(self):
        super().clean()
        from accesos.relaciones import pertenece_al_local
        if self.usuario_id and not pertenece_al_local(self.usuario_id, self.negocio_id, historico=not self._state.adding):
            raise ValidationError({"usuario": "La cuenta debe pertenecer al negocio."})


class AsignacionTransicionLote(RegistroLoteInmutable):
    campos_cantidad = ("cantidad",)
    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="asignaciones_transicion_lote")
    producto = models.ForeignKey("catalogo.Producto", on_delete=models.PROTECT, related_name="asignaciones_transicion_lote")
    transicion = models.ForeignKey(TransicionLotes, on_delete=models.PROTECT, related_name="asignaciones")
    lote = models.ForeignKey(Lote, on_delete=models.PROTECT, related_name="asignaciones_transicion")
    codigo = models.CharField(max_length=100)
    fecha_vencimiento = models.DateField(null=True, blank=True)
    cantidad = models.DecimalField(max_digits=14, decimal_places=3)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["transicion", "lote"], name="asignacion_transicion_lote_unica"),
            models.CheckConstraint(condition=Q(cantidad__gt=0), name="asignacion_transicion_positiva"),
        ]

    def clean(self):
        super().clean()
        relacion_del_negocio(self, TransicionLotes, "transicion", producto_id=self.producto_id)
        lote = relacion_del_negocio(self, Lote, "lote", producto_id=self.producto_id)
        if lote and (self.codigo != lote["codigo"] or self.fecha_vencimiento != lote["fecha_vencimiento"]):
            raise ValidationError({"lote": "El snapshot debe coincidir con el lote identificado."})
