"""Limpieza idempotente de archivos privados huérfanos (#126).

Por defecto solo inspecciona. Con --confirmar elimina, exclusivamente dentro de `staging/` y
`objetos/` de la raíz privada, archivos regulares sin registro que los referencie y con al menos
24 horas de antigüedad. Revalida la referencia justo antes de borrar cada archivo. Nunca sigue
enlaces simbólicos ni toca otras carpetas.
"""
import os
import time
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from catalogo import archivos as almacen
from catalogo.models import ArchivoProducto

MIN_HORAS = 24


class Command(BaseCommand):
    help = "Inspecciona (o elimina con --confirmar) archivos privados de producto sin registro y antiguos."

    def add_arguments(self, parser):
        parser.add_argument("--confirmar", action="store_true", help="Elimina los huérfanos encontrados.")
        parser.add_argument("--horas", type=int, default=MIN_HORAS, help="Antigüedad mínima (24 o más).")

    def handle(self, *args, confirmar=False, horas=MIN_HORAS, **options):
        if horas < MIN_HORAS:
            raise CommandError(f"La antigüedad mínima es de {MIN_HORAS} horas.")
        limite = time.time() - horas * 3600
        base = almacen.raiz()
        candidatos = []
        for carpeta in almacen.CARPETAS_GESTIONADAS:
            raiz_carpeta = base / carpeta
            if not raiz_carpeta.is_dir() or raiz_carpeta.is_symlink():
                continue
            for actual, directorios, ficheros in os.walk(raiz_carpeta, followlinks=False):
                directorios[:] = [d for d in directorios if not (Path(actual) / d).is_symlink()]
                for nombre in ficheros:
                    ruta = Path(actual) / nombre
                    if ruta.is_symlink() or not ruta.is_file() or ruta.stat().st_mtime > limite:
                        continue
                    clave = ruta.relative_to(base).as_posix()
                    if almacen.ruta_absoluta(clave) != ruta:
                        continue
                    candidatos.append((ruta, clave))
        posibles = [v for _, clave in candidatos for v in almacen.variantes(clave)]
        referenciadas = {nombre.replace("\\", "/") for nombre in ArchivoProducto.objects.filter(
            archivo__in=posibles).values_list("archivo", flat=True)}
        huerfanos = [(ruta, clave) for ruta, clave in candidatos if clave not in referenciadas]
        eliminados = 0
        for ruta, clave in huerfanos:
            if not confirmar:
                self.stdout.write(f"Huérfano: {clave}")
                continue
            # Revalidar desde una conexión nueva: una carga pudo confirmarse mientras tanto.
            if almacen.esta_referenciado(clave) is False:
                ruta.unlink(missing_ok=True)
                eliminados += 1
        if confirmar:
            self.stdout.write(self.style.SUCCESS(f"Eliminados {eliminados} de {len(huerfanos)} huérfanos."))
        else:
            self.stdout.write(f"{len(huerfanos)} huérfanos. Nada eliminado; usa --confirmar para borrarlos.")
