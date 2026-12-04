import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal, ROUND_HALF_UP
from io import StringIO
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection, connections
from django.test import TestCase, TransactionTestCase, override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from accesos.models import Membresia, Rol, UsuarioRolGlobal
from api.catalogo.productos.services import actualizar_producto
from api.common.access import resolver_contexto_negocio
from api.inventario.services import registrar_movimiento
from catalogo.models import Categoria, Producto
from desarrollo import services
from desarrollo.models import CargaDesarrollo
from inventario.models import Existencia, MovimientoInventario
from negocios.models import Negocio
from ventas.models import AnulacionVenta, DetalleVenta, Venta, VinculoMovimientoVenta


PASSWORD = "Seed-Integracion-118!"  # Cuentas efímeras de tests, no contraseña del comando.
SETTINGS = {"DEBUG": True, "PASSWORD_HASHERS": ["django.contrib.auth.hashers.MD5PasswordHasher"]}


def cargar(*, password=PASSWORD, json_output=True):
    output = StringIO()
    with patch.dict(os.environ, {"SEED_DESARROLLO_PASSWORD": password}):
        call_command("seed_desarrollo", confirmar_desarrollo=True, json=json_output, stdout=output)
    return json.loads(output.getvalue()) if json_output else output.getvalue()


@override_settings(**SETTINGS)
class DatasetTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.datos = cargar()

    def test_cantidades_y_escenarios_reales(self):
        self.assertEqual((Negocio.objects.count(), Categoria.objects.count(), Producto.objects.count(),
                          Existencia.objects.count(), get_user_model().objects.count(), Venta.objects.count(),
                          AnulacionVenta.objects.count(), CargaDesarrollo.objects.count()), (3, 18, 200, 200, 12, 40, 10, 1))
        self.assertEqual({k: len(v["productos"]) for k, v in self.datos["negocios"].items()},
                         {"tienda": 60, "ferreteria": 80, "farmacia": 60})
        self.assertEqual(Producto.objects.filter(sku="DEMO-001").count(), 3)
        self.assertTrue(Producto.objects.filter(activo=False).exists())
        self.assertTrue(Categoria.objects.filter(activo=False).exists())
        self.assertTrue(Existencia.objects.filter(cantidad=0).exists())
        self.assertTrue(Existencia.objects.filter(cantidad__gt=0, cantidad__lt=Decimal("5.000")).exists())
        self.assertTrue(Producto.objects.filter(precio_venta=0).exists())
        self.assertEqual(Venta.objects.filter(estado="confirmada").count(), 30)

    def test_conciliacion_independiente_de_saldos_versiones_snapshots_y_actores(self):
        for saldo in Existencia.objects.all():
            movimientos = list(MovimientoInventario.objects.filter(producto_id=saldo.producto_id).order_by("creado_en", "id"))
            anterior = Decimal("0.000")
            for m in movimientos:
                self.assertEqual((m.negocio_id, m.saldo_anterior, m.saldo_posterior),
                                 (saldo.negocio_id, anterior, anterior + m.cantidad))
                anterior = m.saldo_posterior
                self.assertGreaterEqual(anterior, 0)
            self.assertEqual((saldo.cantidad, saldo.version), (anterior, len(movimientos)))
        for venta in Venta.objects.prefetch_related("detalles"):
            self.assertEqual(venta.total, sum((d.subtotal for d in venta.detalles.all()), Decimal("0.00")))
            for d in venta.detalles.all():
                self.assertEqual(d.subtotal, (d.cantidad * d.precio_unitario).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
                vinculos = list(d.vinculos_movimientos.select_related("movimiento"))
                self.assertEqual({v.operacion for v in vinculos}, {"venta", "anulacion"} if venta.estado == "anulada" else {"venta"})
                for v in vinculos:
                    actor = venta.vendedor_id if v.operacion == "venta" else venta.anulacion.usuario_id
                    self.assertEqual((v.negocio_id, v.movimiento.negocio_id, v.movimiento.producto_id, v.movimiento.usuario_id),
                                     (venta.negocio_id, venta.negocio_id, d.producto_id, actor))
                    self.assertEqual(v.movimiento.cantidad, -d.cantidad if v.operacion == "venta" else d.cantidad)

    def test_repetir_no_escribe_ni_necesita_password(self):
        with CaptureQueriesContext(connection) as queries:
            repetida = cargar(password="")
        self.assertEqual(repetida, self.datos)
        escrituras = [q["sql"] for q in queries if re.match(r"\s*(INSERT|UPDATE|DELETE|TRUNCATE|ALTER)\b", q["sql"], re.I)]
        self.assertEqual(escrituras, [])

    def test_conserva_ediciones_claves_credenciales_y_operaciones_del_desarrollador(self):
        datos = self.datos["negocios"]["tienda"]
        admin = get_user_model().objects.get(username="seed_admin_tienda")
        contexto = resolver_contexto_negocio(admin, datos["id"])
        producto = actualizar_producto(contexto, datos["productos"]["DEMO-001"], {"nombre": "Editado localmente", "precio_venta": Decimal("7.50")})
        registrar_movimiento(contexto, producto_id=producto.pk, tipo="entrada", cantidad="2.000",
                             motivo="Trabajo del desarrollador", clave_operacion=uuid4())
        saldo = Existencia.objects.get(producto=producto)
        admin.set_password("Credencial-local-conservada-118!")
        admin.is_active = False
        admin.save(update_fields=["password", "is_active"])
        hash_anterior = admin.password
        membresia = Membresia.objects.get(usuario=admin, negocio_id=datos["id"])
        membresia.rol_id = datos["roles"]["consulta"]
        membresia.save(update_fields=["rol"])
        cargar(password="Otro-password-que-no-se-aplica-118!")
        producto.refresh_from_db(); admin.refresh_from_db(); membresia.refresh_from_db()
        nuevo = Existencia.objects.get(producto=producto)
        self.assertEqual((producto.nombre, producto.precio_venta), ("Editado localmente", Decimal("7.50")))
        self.assertEqual((nuevo.cantidad, nuevo.version), (saldo.cantidad, saldo.version))
        self.assertEqual(admin.password, hash_anterior)
        self.assertFalse(admin.is_active)
        self.assertEqual(membresia.rol_id, datos["roles"]["consulta"])
        self.assertEqual((Venta.objects.count(), AnulacionVenta.objects.count()), (40, 10))

    def test_carga_incompleta_no_se_reconstruye_silenciosamente(self):
        Membresia.objects.filter(pk=self.datos["negocios"]["tienda"]["membresias"][-1]).delete()
        with self.assertRaisesMessage(CommandError, "referencias eliminadas"):
            cargar()
        self.assertEqual(Membresia.objects.filter(usuario__username="seed_inactivo").count(), 0)

    def test_informe_no_publica_password_ni_hashes_y_muestra_ids_reales(self):
        output = cargar(json_output=False)
        self.assertNotIn(PASSWORD, output)
        self.assertNotIn("md5$", output)
        for negocio in self.datos["negocios"].values():
            self.assertIn(f"negocio_id={negocio['id']}", output)
        self.assertNotIn("password", json.dumps(self.datos))

    def login(self, username):
        cliente = APIClient(enforce_csrf_checks=True)
        self.assertEqual(cliente.get("/api/v1/auth/csrf/").status_code, 204)
        r = cliente.post("/api/v1/auth/login/", {"username": username, "password": PASSWORD}, format="json",
                         HTTP_X_CSRFTOKEN=cliente.cookies["csrftoken"].value)
        self.assertEqual(r.status_code, 200, r.data)
        return cliente, r.data

    def test_api_real_roles_minimos_compartido_aislamiento_y_cuenta_inactiva(self):
        cliente, sesion = self.login("seed_compartido")
        self.assertEqual(len(sesion["negocios"]), 3)
        tienda, ferre, farma = (self.datos["negocios"][k] for k in ("tienda", "ferreteria", "farmacia"))
        ruta = lambda n, tail="": f"/api/v1/negocios/{n['id']}/ventas/{tail}"
        self.assertEqual(cliente.get(ruta(tienda, "productos/opciones/")).status_code, 200)
        self.assertEqual(cliente.get(ruta(tienda)).status_code, 403)
        self.assertEqual(cliente.get(ruta(ferre)).status_code, 200)
        self.assertEqual(cliente.get(ruta(ferre, "productos/opciones/")).status_code, 403)
        self.assertEqual(cliente.get(ruta(farma, f"{tienda['ventas'][0]}/")).status_code, 404)
        self.assertEqual(cliente.get(f"/api/v1/negocios/{tienda['id']}/productos/").status_code, 403)
        anonimo = APIClient(enforce_csrf_checks=True)
        anonimo.get("/api/v1/auth/csrf/")
        r = anonimo.post("/api/v1/auth/login/", {"username": "seed_inactivo", "password": PASSWORD},
                         format="json", HTTP_X_CSRFTOKEN=anonimo.cookies["csrftoken"].value)
        self.assertEqual(r.status_code, 400)
        plataforma, _ = self.login("seed_plataforma")
        self.assertEqual(plataforma.get("/api/v1/plataforma/negocios/").data["count"], 3)
        self.assertEqual(plataforma.get(ruta(tienda)).status_code, 403)

    def test_venta_y_anulacion_http_sobre_dataset_con_csrf(self):
        farma = self.datos["negocios"]["farmacia"]
        cliente, _ = self.login("seed_vendedor_farmacia")
        ruta = f"/api/v1/negocios/{farma['id']}/ventas/"
        producto = Producto.objects.get(pk=farma["productos"]["DEMO-001"])
        anterior = Existencia.objects.get(producto=producto).cantidad
        payload = {"clave_operacion": str(uuid4()), "detalles": [{"producto_id": producto.pk, "cantidad": "1.000", "precio_unitario_esperado": str(producto.precio_venta)}]}
        self.assertEqual(cliente.post(ruta, payload, format="json").status_code, 403)
        venta = cliente.post(ruta, payload, format="json", HTTP_X_CSRFTOKEN=cliente.cookies["csrftoken"].value)
        self.assertEqual(venta.status_code, 201, venta.data)
        self.assertEqual(Existencia.objects.get(producto=producto).cantidad, anterior - 1)
        cliente, _ = self.login("seed_compartido")
        respuesta = cliente.post(ruta + str(venta.data["id"]) + "/anulacion/", {"clave_operacion": str(uuid4()), "motivo": "Prueba sobre seed"}, format="json", HTTP_X_CSRFTOKEN=cliente.cookies["csrftoken"].value)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual(Existencia.objects.get(producto=producto).cantidad, anterior)


@override_settings(**SETTINGS)
class SeguridadCargaTests(TestCase):
    def test_primera_carga_rechaza_ausencia_de_password_y_no_escribe(self):
        with self.assertRaisesMessage(CommandError, "SEED_DESARROLLO_PASSWORD"):
            cargar(password="")
        self.assertFalse(Negocio.objects.exists())
        self.assertFalse(get_user_model().objects.exists())

    def test_guardas_desarrollo_y_password_no_dejan_registros(self):
        with self.assertRaises(CommandError):
            call_command("seed_desarrollo", stdout=StringIO())
        with override_settings(DEBUG=False), self.assertRaises(CommandError):
            cargar()
        with self.assertRaises(CommandError):
            cargar(password="123")
        self.assertFalse(CargaDesarrollo.objects.exists())
        self.assertFalse(get_user_model().objects.exists())

    def test_colisiones_no_reutilizan_cuentas_ni_negocios_ajenos(self):
        usuario = get_user_model().objects.create_user(username="seed_admin_tienda")
        with self.assertRaisesMessage(CommandError, "reservados"):
            cargar()
        self.assertEqual(get_user_model().objects.count(), 1)
        self.assertFalse(UsuarioRolGlobal.objects.filter(usuario=usuario).exists())
        self.assertFalse(Negocio.objects.exists())
        usuario.delete()
        Negocio.objects.create(nombre="DEMO · Tienda", tipo="otro")
        with self.assertRaisesMessage(CommandError, "reservados"):
            cargar()
        self.assertEqual(Negocio.objects.count(), 1)
        self.assertFalse(CargaDesarrollo.objects.exists())

    def test_fallo_en_quinta_venta_revierte_toda_la_carga(self):
        original = services.confirmar_venta
        veces = 0

        def fallar(*args, **kwargs):
            nonlocal veces
            veces += 1
            if veces == 5:
                raise RuntimeError("Fallo de persistencia de prueba")
            return original(*args, **kwargs)

        with patch.object(services, "confirmar_venta", side_effect=fallar), self.assertRaises(RuntimeError):
            cargar()
        for modelo in (get_user_model(), Negocio, Categoria, Producto, Existencia, MovimientoInventario,
                       Venta, DetalleVenta, AnulacionVenta, VinculoMovimientoVenta, CargaDesarrollo):
            self.assertEqual(modelo.objects.count(), 0, modelo.__name__)
        self.assertEqual(Rol.objects.count(), 0)


@override_settings(**SETTINGS)
class CargaConcurrenteTests(TransactionTestCase):
    def test_dos_primeras_cargas_reales_generan_un_solo_dataset(self):
        barrera = Barrier(2, timeout=15)

        def ejecutar():
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '90s'")
                    cursor.execute("SELECT pg_backend_pid()")
                    pid = cursor.fetchone()[0]
                barrera.wait()
                return pid, cargar()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            futuros = [pool.submit(ejecutar) for _ in range(2)]
            resultados = [f.result(timeout=120) for f in futuros]
        self.assertNotEqual(resultados[0][0], resultados[1][0])
        self.assertEqual(resultados[0][1], resultados[1][1])
        self.assertEqual((CargaDesarrollo.objects.count(), Producto.objects.count(), Venta.objects.count(),
                          AnulacionVenta.objects.count(), Negocio.objects.count()), (1, 200, 40, 10, 3))
