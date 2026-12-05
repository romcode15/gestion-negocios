"""Storage privado de producto: no tiene URL ni registra rutas HTTP públicas."""
from pathlib import Path
import os
from uuid import uuid4

from django.conf import settings
from django.core.files.storage import FileSystemStorage
from django.utils.deconstruct import deconstructible


@deconstructible
class AlmacenamientoPrivado(FileSystemStorage):
    def __init__(self):
        super().__init__(base_url=None)

    @property
    def base_location(self):
        return settings.DJANGO_PRIVATE_MEDIA_ROOT

    @property
    def location(self):
        # También respeta override_settings con el storage del FileField ya creado.
        return os.path.abspath(self.base_location)

    def url(self, name):
        raise NotImplementedError("Los archivos privados se descargan por una vista autenticada.")


def ruta_archivo_producto(instancia, nombre_original):
    # El nombre original no participa en la ruta y no puede introducir directorios.
    return str(Path("objetos") / str(instancia.negocio_id) / (uuid4().hex + ".bin"))
