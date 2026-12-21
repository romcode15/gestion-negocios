from django.conf import settings
from django.db import models


class PlanMembresia(models.Model):
    codigo = models.SlugField(max_length=30, unique=True)
    nombre = models.CharField(max_length=80)
    precio_mensual = models.DecimalField(max_digits=10, decimal_places=2)
    moneda = models.CharField(max_length=3, default='USD')
    descripcion = models.CharField(max_length=250)
    beneficios = models.JSONField(default=list)
    activo = models.BooleanField(default=True)

    class Meta:
        ordering = ['precio_mensual', 'id']


class SolicitudPlan(models.Model):
    negocio = models.ForeignKey('negocios.Negocio', on_delete=models.PROTECT, related_name='solicitudes_plan')
    plan = models.ForeignKey(PlanMembresia, on_delete=models.PROTECT)
    solicitante = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    estado = models.CharField(max_length=20, choices=[('pendiente', 'Pendiente'), ('reemplazada', 'Reemplazada')], default='pendiente')
    creada_en = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['negocio'], condition=models.Q(estado='pendiente'), name='solicitud_plan_pendiente_unica')]
