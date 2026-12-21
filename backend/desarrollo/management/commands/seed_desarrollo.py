import json
import os

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import connection
from rest_framework.exceptions import APIException

from desarrollo.ampliaciones.archivos import aplicar_archivos
from desarrollo.ampliaciones.catalogos import aplicar_catalogos
from desarrollo.ampliaciones.clientes import aplicar_clientes
from desarrollo.ampliaciones.inventario import aplicar_inventario
from desarrollo.ampliaciones.productos import aplicar_productos
from desarrollo.services import cargar_desarrollo

# Orden fijo: cada paso declara como dependencias los anteriores que necesita.
PASOS_FASE4 = (
    ("catalogos", aplicar_catalogos), ("productos", aplicar_productos),
    ("archivos", aplicar_archivos), ("inventario", aplicar_inventario),
    ("clientes", aplicar_clientes),
)


class Command(BaseCommand):
    help = "Carga datos ficticios versionados: 3 negocios, 200 productos, 12 cuentas y 40 ventas (10 anuladas)."

    def add_arguments(self, parser):
        parser.add_argument("--confirmar-desarrollo", action="store_true", help="Confirmar que la base configurada es de desarrollo.")
        parser.add_argument("--json", action="store_true", help="Mostrar el manifiesto de IDs, sin contraseñas.")
        parser.add_argument(
            "--ampliar-fase4", action="store_true",
            help="Aplicar los pasos versionados de fase 4 (catálogos, productos, archivos, 80 lotes y clientes) sobre la carga v1.",
        )

    def handle(self, *args, **options):
        if not settings.DEBUG or not options["confirmar_desarrollo"]:
            raise CommandError("Solo desarrollo con DEBUG=True. Revisa tu DB_NAME y usa --confirmar-desarrollo.")
        if connection.vendor != "postgresql":
            raise CommandError("El seeder requiere PostgreSQL.")
        try:
            manifiesto, creada = cargar_desarrollo(os.environ.get("SEED_DESARROLLO_PASSWORD"))
        except (ValidationError, APIException) as error:
            raise CommandError("La carga se revirtió: revisa los datos o restricciones indicados. " + str(error)) from error
        ampliaciones = {}
        if options["ampliar_fase4"]:
            try:
                for nombre, aplicar in PASOS_FASE4:
                    datos, aplicado = aplicar()
                    ampliaciones[nombre] = {"aplicado_ahora": aplicado, **datos}
            except (ValidationError, APIException) as error:
                raise CommandError("El paso se revirtió: revisa los datos o restricciones indicados. " + str(error)) from error
            manifiesto = {**manifiesto, "ampliaciones": ampliaciones}
        if options["json"]:
            self.stdout.write(json.dumps(manifiesto, ensure_ascii=False, sort_keys=True))
            return
        self.stdout.write(self.style.SUCCESS("Carga creada y confirmada." if creada else "Carga existente: sin escrituras, cambios y credenciales conservados."))
        for negocio in manifiesto["negocios"].values():
            self.stdout.write(f"{negocio['nombre']}: negocio_id={negocio['id']}, {len(negocio['productos'])} productos, {len(negocio['ventas'])} ventas.")
        self.stdout.write("12 cuentas, 18 categorías, 200 productos/existencias, 40 ventas y 10 anulaciones iniciales.")
        self.stdout.write("Usuarios: " + ", ".join(manifiesto["usuarios"]))
        if ampliaciones:
            for nombre, datos in ampliaciones.items():
                self.stdout.write(f"Paso {nombre}: {'aplicado ahora' if datos['aplicado_ahora'] else 'ya aplicado, sin escrituras'} (fecha base {datos['fecha_base']}).")
            self.stdout.write("Fase 4: catálogos, productos F4, archivos, 80 lotes con ventas por presentación y lote, y 15 clientes.")
        else:
            self.stdout.write("Versión 1: unidades unidad/kg/litro. Use --ampliar-fase4 para catálogos, archivos y 80 lotes de fase 4.")
