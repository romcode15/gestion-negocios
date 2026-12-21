from django.db import models
from django.db.models import Q
from django.db.models.functions import Lower, Trim

from catalogo.models import ModeloDeNegocio
from catalogo.validacion import texto_limpio

CAMPOS_TEXTO = ("nombre", "documento", "telefono", "email", "direccion")


class Cliente(ModeloDeNegocio):
    """Cliente de un local; la baja es lógica con activo=False."""

    negocio = models.ForeignKey("negocios.Negocio", on_delete=models.PROTECT, related_name="clientes")
    nombre = models.CharField(max_length=150)
    documento = models.CharField(max_length=20, blank=True, default="")
    telefono = models.CharField(max_length=30, blank=True, default="")
    email = models.EmailField(max_length=150, blank=True, default="")
    direccion = models.CharField(max_length=250, blank=True, default="")
    activo = models.BooleanField(default=True)
    creado_en = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
        constraints = [
            # El documento es opcional, pero no se repite dentro del mismo local.
            models.UniqueConstraint(
                "negocio", Lower(Trim("documento")), name="cliente_documento_unico_por_negocio",
                condition=~Q(documento=""),
            ),
        ]

    def clean_fields(self, exclude=None):
        for campo in CAMPOS_TEXTO:
            setattr(self, campo, texto_limpio(getattr(self, campo)))
        super().clean_fields(exclude=exclude)

    def __str__(self):
        return self.nombre
