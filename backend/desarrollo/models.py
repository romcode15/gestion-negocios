from django.db import models


class CargaDesarrollo(models.Model):
    """Manifiesto sin secretos: identifica la carga sin depender de nombres editables."""

    clave = models.CharField(max_length=50, unique=True)
    version = models.PositiveSmallIntegerField()
    creado_en = models.DateTimeField(auto_now_add=True)
    datos = models.JSONField()

    class Meta:
        constraints = [models.CheckConstraint(condition=models.Q(version__gte=1), name="carga_desarrollo_version_positiva")]
