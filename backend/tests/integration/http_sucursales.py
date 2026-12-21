"""Prueba optativa React → Vite → Django → PostgreSQL; requiere npm ci en frontend.

Ejecutar con tools/verificar_postgres.py tests.integration.http_sucursales.
No se descubre en la suite Python por defecto, que no requiere Node.
"""
import os
from pathlib import Path
import subprocess
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import LiveServerTestCase, override_settings

from accesos.models import Membresia
from accesos.services import asignar_superadministrador
from negocios.models import Negocio
from tests.support.http_real import ClienteHTTP


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class SucursalesFrontendHTTPTests(LiveServerTestCase):
    host = "127.0.0.1"

    def test_crear_operar_sesion_y_permisos_desde_app_real(self):
        password = "Temporal-" + uuid4().hex + "!"
        plataforma = get_user_model().objects.create_user(username="suc_http_plataforma", password=password)
        asignar_superadministrador(plataforma)
        cliente = ClienteHTTP(self.live_server_url)
        cliente.login(plataforma.username, password)
        general = cliente.json("POST", "/api/v1/plataforma/usuarios/",
                               {"username": "suc_http_general", "password": password}, status=201)
        cliente.json("POST", "/api/v1/plataforma/usuarios/",
                     {"username": "suc_http_local", "password": password}, status=201)
        matriz, otra = [cliente.json("POST", "/api/v1/plataforma/negocios/", {
            "nombre": nombre, "tipo": "tienda", "administrador_id": general["id"],
        }, status=201)["id"] for nombre in ("Tienda Hugo", "Otro negocio")]
        frontend = Path(__file__).resolve().parents[3] / "frontend"
        env = dict(os.environ, INTEGRACION_API_URL=self.live_server_url, SUCURSALES_PASSWORD=password,
                   SUCURSALES_MATRIZ=str(matriz), SUCURSALES_OTRA=str(otra))
        subprocess.run(["node", "tests/verificar-sucursales-http.mjs"], cwd=frontend, env=env, check=True, timeout=240)
        self.assertEqual(Negocio.objects.filter(matriz_id=matriz).count(), 3)
        self.assertEqual(Negocio.objects.filter(matriz_id=otra).count(), 0)
        self.assertEqual(get_user_model().objects.filter(username="suc_http_nuevo").count(), 1)
        self.assertFalse(Membresia.objects.filter(usuario_id=general["id"], negocio__matriz_id=matriz).exists())
