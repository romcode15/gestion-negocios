from django.db import models
from django.core.exceptions import ValidationError
from django.db.models.functions import Lower


class Negocio(models.Model):
    nombre = models.CharField(max_length=150)
    tipo = models.CharField(max_length=100)
    activo = models.BooleanField(default=True)
    matriz = models.ForeignKey("self", null=True, blank=True, on_delete=models.PROTECT,
                               related_name="sucursales")
    direccion = models.CharField(max_length=250, blank=True, default="")
    clave_creacion = models.UUIDField(null=True, blank=True, editable=False)
    huella_creacion = models.CharField(max_length=64, blank=True, default="", editable=False)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(condition=~models.Q(id=models.F("matriz_id")), name="negocio_no_es_su_matriz"),
            models.UniqueConstraint(Lower("nombre"), "matriz", condition=models.Q(matriz__isnull=False),
                                    name="sucursal_nombre_unico_por_matriz"),
            models.UniqueConstraint(fields=["matriz", "clave_creacion"], name="sucursal_clave_por_matriz"),
        ]

    def clean(self):
        super().clean()
        if self.pk:
            anterior = type(self).objects.filter(pk=self.pk).values("matriz_id").first()
            if anterior is not None and anterior["matriz_id"] != self.matriz_id:
                raise ValidationError({"matriz": "No se puede cambiar la matriz de un local existente."})
        if self.matriz_id:
            matriz = type(self).objects.filter(pk=self.matriz_id).first()
            if matriz is None or matriz.matriz_id is not None or matriz.pk == self.pk:
                raise ValidationError({"matriz": "Selecciona una sede principal; no se permiten sucursales anidadas."})
            if matriz.nombre.casefold() == self.nombre.casefold():
                raise ValidationError({"nombre": "El nombre de la sucursal debe distinguirse de la principal."})
        elif self.pk and type(self).objects.filter(matriz_id=self.pk, nombre__iexact=self.nombre).exists():
            raise ValidationError({"nombre": "Ya existe una sucursal con ese nombre."})

    def save(self, *args, **kwargs):
        self.full_clean()
        return super().save(*args, **kwargs)

    def __str__(self):
        return self.nombre


from .planes import PlanMembresia, SolicitudPlan  # noqa: E402,F401
