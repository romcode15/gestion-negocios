"""Paso de clientes del dataset: clientes ficticios por negocio DEMO.

Usa los servicios reales de la API con el administrador de cada negocio.
Un paso ya aplicado no escribe ni restaura ediciones.
"""
from django.contrib.auth import get_user_model
from django.core.management.base import CommandError
from rest_framework.exceptions import APIException, ValidationError

from api.clientes.services import actualizar_cliente, crear_cliente
from api.common.access import resolver_contexto_negocio
from desarrollo.models import CargaDesarrollo
from desarrollo.services import CLAVE
from inventario.vencimientos import fecha_operacion
from negocios.models import Negocio

from .pasos import aplicar_paso

CLAVE_CLIENTES = "gestion-negocios-demo-f4-clientes-v1"

# nombre, documento, teléfono, email, dirección. Datos ficticios; los emails usan example.com.
ESPECIFICACION = {
    "tienda": {
        "clientes": [
            ("María González", "0912345678", "0991234567", "maria.gonzalez@example.com", "Av. 9 de Octubre 120, Guayaquil"),
            ("Carlos Ramírez", "0923456789", "0982345678", "carlos.ramirez@example.com", "Cdla. Kennedy Norte, Mz 5"),
            ("Lucía Fernández", "1712345678", "0973456789", "", "Calle Amazonas 45, Quito"),
            ("Jorge Castillo", "", "0964567890", "jorge.castillo@example.com", ""),
            ("Distribuidora El Sol S.A.", "0991234567001", "042345678", "compras@elsol.example.com", "Km 5 vía a Daule"),
        ],
        "inactivos": [("Ana Torres", "0934567890", "", "", "")],
    },
    "ferreteria": {
        "clientes": [
            ("Pedro Morales", "0945678901", "0995678901", "pedro.morales@example.com", "Barrio Centenario, Calle 3"),
            ("Construcciones Andina Cía. Ltda.", "1790012345001", "022456789", "obras@andina.example.com", "Av. Shyris N35, Quito"),
            ("Rosa Vera", "0956789012", "0986789012", "", "Sauces 6, Mz 210"),
            ("Miguel Paredes", "", "0977890123", "miguel.paredes@example.com", ""),
            # Mismo documento que en la tienda a propósito: comprueba el aislamiento entre negocios.
            ("María González", "0912345678", "0991234567", "", ""),
        ],
        "inactivos": [],
    },
    "farmacia": {
        "clientes": [
            ("Elena Suárez", "0967890123", "0968901234", "elena.suarez@example.com", "Urdesa Central, Calle 4ta"),
            ("Raúl Benítez", "0978901234", "0979012345", "", "Alborada 3ra etapa"),
            ("Clínica San Gabriel", "0992345678001", "042567890", "compras@sangabriel.example.com", "Av. Las Américas 300"),
        ],
        "inactivos": [("Teresa Ochoa", "", "0960123456", "", "")],
    },
}


def aplicar_clientes():
    """Devuelve (datos del paso, creado). Repetirlo no escribe; requiere la carga v1."""
    return aplicar_paso(CLAVE_CLIENTES, dependencias=[CLAVE], ejecutar=_ejecutar)


def _detener(tipo, motivo):
    raise CommandError(
        f"No se aplicó {CLAVE_CLIENTES} en el negocio DEMO {tipo}: {motivo} "
        "No se modificó ningún dato; revisa la causa o usa una base local nueva.",
    )


def _contexto_admin(base, tipo):
    negocio = Negocio.objects.filter(pk=base["negocios"][tipo]["id"]).first()
    admin = get_user_model().objects.filter(pk=base["usuarios"][f"seed_admin_{tipo}"]).first()
    try:
        return resolver_contexto_negocio(admin, negocio.pk, "crear_cliente")
    except APIException:
        _detener(tipo, f"seed_admin_{tipo} ya no puede crear clientes.")


def _ejecutar():
    base = CargaDesarrollo.objects.get(clave=CLAVE).datos
    referencias = {"clientes.Cliente": []}
    for tipo, especificacion in ESPECIFICACION.items():
        contexto = _contexto_admin(base, tipo)
        try:
            for fila in especificacion["clientes"] + especificacion["inactivos"]:
                nombre, documento, telefono, email, direccion = fila
                cliente = crear_cliente(contexto, {
                    "nombre": nombre, "documento": documento, "telefono": telefono,
                    "email": email, "direccion": direccion,
                })
                if fila in especificacion["inactivos"]:
                    actualizar_cliente(contexto, cliente.pk, {"activo": False})
                referencias["clientes.Cliente"].append(cliente.pk)
        except ValidationError as error:
            _detener(tipo, f"los datos locales no permiten el escenario ({error.detail}).")
    return {"fecha_base": fecha_operacion().isoformat(), "referencias": referencias}
