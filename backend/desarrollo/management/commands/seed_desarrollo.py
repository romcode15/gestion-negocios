import json
import os

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import connection
from rest_framework.exceptions import APIException

from desarrollo.services import cargar_desarrollo


class Command(BaseCommand):
    help = "Carga datos ficticios versionados: 3 negocios, 200 productos, 12 cuentas y 40 ventas (10 anuladas)."

    def add_arguments(self, parser):
        parser.add_argument("--confirmar-desarrollo", action="store_true", help="Confirmar que la base configurada es de desarrollo.")
        parser.add_argument("--json", action="store_true", help="Mostrar el manifiesto de IDs, sin contraseñas.")

    def handle(self, *args, **options):
        if not settings.DEBUG or not options["confirmar_desarrollo"]:
            raise CommandError("Solo desarrollo con DEBUG=True. Revisa tu DB_NAME y usa --confirmar-desarrollo.")
        if connection.vendor != "postgresql":
            raise CommandError("El seeder requiere PostgreSQL.")
        try:
            manifiesto, creada = cargar_desarrollo(os.environ.get("SEED_DESARROLLO_PASSWORD"))
        except (ValidationError, APIException) as error:
            raise CommandError("La carga se revirtió: revisa los datos o restricciones indicados. " + str(error)) from error
        if options["json"]:
            self.stdout.write(json.dumps(manifiesto, ensure_ascii=False, sort_keys=True))
            return
        self.stdout.write(self.style.SUCCESS("Carga creada y confirmada." if creada else "Carga existente: sin escrituras, cambios y credenciales conservados."))
        for negocio in manifiesto["negocios"].values():
            self.stdout.write(f"{negocio['nombre']}: negocio_id={negocio['id']}, {len(negocio['productos'])} productos, {len(negocio['ventas'])} ventas.")
        self.stdout.write("12 cuentas, 18 categorías, 200 productos/existencias, 40 ventas y 10 anulaciones iniciales.")
        self.stdout.write("Usuarios: " + ", ".join(manifiesto["usuarios"]))
        self.stdout.write("Versión 1: unidades unidad/kg/litro. Lotes, vencimientos y otras ampliaciones esperan fase 4; no se simulan.")
