"""B3: contrato de ventas por API, sesiones reales y conciliación PostgreSQL.

Las fábricas solo preparan catálogo, stock y roles. Toda venta/anulación del
flujo se ejecuta por las rutas públicas con sesión y CSRF, nunca force_authenticate.
"""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from decimal import Decimal, ROUND_HALF_UP
from threading import Barrier, Event, Lock, get_ident
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.db import connection, connections, transaction
from django.test import TestCase, TransactionTestCase
from rest_framework.test import APIClient

from accesos.models import Membresia
from catalogo.models import Categoria
from inventario.models import Existencia, MovimientoInventario
from tests.support.api import crear_rol
from tests.support.factories import crear_dos_negocios
from tests.support.fase3 import crear_producto_venta_prueba
from ventas.models import AnulacionVenta, DetalleVenta, Venta, VinculoMovimientoVenta
from ventas.services import anulacion, confirmacion


PASSWORD = "Ventas-Integracion-88!"  # Solo cuentas efímeras en la base aislada.


class EscenarioVentasAPI:
    def preparar(self):
        self.primero, self.segundo = crear_dos_negocios()
        self.negocio = self.primero.negocio
        self.actor = self.cuenta("compartido88", self.primero, ["registrar_venta"])
        Membresia.objects.create(
            usuario=self.actor, negocio=self.segundo.negocio,
            rol=crear_rol(self.segundo.negocio, "Lectura y anulación", ["listar_ventas", "anular_venta"]),
        )
        self.lector = self.cuenta("lector88", self.primero, ["listar_ventas"])
        self.anulador = self.cuenta("anulador88", self.primero, ["anular_venta"])
        self.producto = self.producto_con_stock(self.primero, "COMUN-88", "unidad", "2.50")
        self.kg = self.producto_con_stock(self.primero, "FRACCION-88", "kg", "1.00")
        self.ajeno = self.producto_con_stock(self.segundo, "COMUN-88", "litro", "3.00")
        self.client = self.login(self.actor)

    def cuenta(self, nombre, escenario, permisos):
        usuario = get_user_model().objects.create_user(username=nombre, password=PASSWORD)
        Membresia.objects.create(
            usuario=usuario, negocio=escenario.negocio,
            rol=crear_rol(escenario.negocio, nombre, permisos),
        )
        return usuario

    def producto_con_stock(self, escenario, sku, unidad, precio):
        return crear_producto_venta_prueba(
            escenario.negocio, usuario=escenario.administrador, saldo=Decimal("10.000"),
            sku=sku, nombre="Producto " + sku, unidad=unidad, precio_venta=Decimal(precio),
        )

    def login(self, usuario):
        cliente = APIClient(enforce_csrf_checks=True)
        self.assertEqual(cliente.get("/api/v1/auth/csrf/").status_code, 204)
        anterior = cliente.cookies["csrftoken"].value
        respuesta = cliente.post(
            "/api/v1/auth/login/", {"username": usuario.username, "password": PASSWORD},
            format="json", HTTP_X_CSRFTOKEN=anterior,
        )
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertNotEqual(cliente.cookies["csrftoken"].value, anterior)
        return cliente

    def ruta(self, recurso="", negocio=None):
        return f"/api/v1/negocios/{negocio or self.negocio.pk}/ventas/{recurso}"

    def escribir(self, ruta, cuerpo, *, cliente=None, csrf=True, metodo="post"):
        cliente = cliente or self.client
        headers = {"HTTP_X_CSRFTOKEN": cliente.cookies["csrftoken"].value} if csrf else {}
        return getattr(cliente, metodo)(ruta, cuerpo, format="json", **headers)

    def payload(self, *productos, **cambios):
        productos = productos or (self.producto, self.kg)
        return dict({
            "clave_operacion": str(uuid4()), "observaciones": "  Venta de integración  ",
            "detalles": [{"producto_id": p.pk, "cantidad": "2.000" if p.unidad == "unidad" else "0.005",
                          "precio_unitario_esperado": str(p.precio_venta)} for p in productos],
        }, **cambios)

    def confirmar(self, payload=None):
        respuesta = self.escribir(self.ruta(), payload or self.payload())
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
        return respuesta.data

    def todas(self, ruta, cliente=None):
        filas = []
        while ruta:
            respuesta = (cliente or self.client).get(ruta)
            self.assertEqual(respuesta.status_code, 200, respuesta.data)
            self.assertEqual(set(respuesta.data), {"count", "next", "previous", "results"})
            self.assertLessEqual(len(respuesta.data["results"]), 2)
            filas.extend(respuesta.data["results"])
            ruta = respuesta.data["next"]
        return filas

    def error(self, respuesta, status, codigo, campo=None):
        self.assertEqual(respuesta.status_code, status, getattr(respuesta, "data", None))
        self.assertEqual(set(respuesta.data), {"code", "detail", "errors"})
        self.assertEqual(respuesta.data["code"], codigo)
        if campo:
            self.assertIn(campo, respuesta.data["errors"])
        for mensajes in respuesta.data["errors"].values():
            self.assertIsInstance(mensajes, list)
            self.assertTrue(all(isinstance(m, str) for m in mensajes))
        if status == 409:
            self.assertEqual(respuesta.data["errors"], {})

    def instantanea(self):
        return tuple(list(modelo.objects.order_by("pk").values()) for modelo in (
            Venta, DetalleVenta, AnulacionVenta, Existencia, MovimientoInventario, VinculoMovimientoVenta,
        ))

    def conciliar(self):
        """Relectura ORM independiente de los objetos/respuestas de los servicios."""
        # Solo las tres entradas iniciales carecen de vínculo comercial. Una
        # salida/reposición huérfana del intento perdedor también sería un fallo.
        self.assertEqual(MovimientoInventario.objects.filter(vinculo_venta__isnull=True).count(), 3)
        self.assertEqual(MovimientoInventario.objects.count(), 3 + VinculoMovimientoVenta.objects.count())
        for saldo in Existencia.objects.all():
            anterior = Decimal("0.000")
            movimientos = list(MovimientoInventario.objects.filter(
                negocio_id=saldo.negocio_id, producto_id=saldo.producto_id,
            ).order_by("creado_en", "id"))
            for movimiento in movimientos:
                self.assertEqual(movimiento.saldo_anterior, anterior)
                self.assertEqual(movimiento.saldo_posterior, anterior + movimiento.cantidad)
                anterior = movimiento.saldo_posterior
                self.assertGreaterEqual(anterior, 0)
            self.assertEqual((saldo.cantidad, saldo.version), (anterior, len(movimientos)))
        for venta in Venta.objects.all():
            lineas = list(venta.detalles.all())
            self.assertTrue(1 <= len(lineas) <= 100)
            self.assertEqual(venta.total, sum((d.subtotal for d in lineas), Decimal("0.00")))
            auditoria = AnulacionVenta.objects.filter(venta=venta).first()
            self.assertEqual(venta.estado == "anulada", auditoria is not None)
            for detalle in lineas:
                self.assertEqual(detalle.subtotal, (detalle.cantidad * detalle.precio_unitario).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP,
                ))
                vinculos = list(detalle.vinculos_movimientos.select_related("movimiento"))
                self.assertEqual({v.operacion for v in vinculos}, {"venta", "anulacion"} if auditoria else {"venta"})
                for vinculo in vinculos:
                    m = vinculo.movimiento
                    salida = vinculo.operacion == "venta"
                    self.assertEqual((vinculo.negocio_id, m.negocio_id, m.producto_id),
                                     (venta.negocio_id, venta.negocio_id, detalle.producto_id))
                    self.assertEqual((m.cantidad, m.tipo, m.usuario_id), (
                        -detalle.cantidad if salida else detalle.cantidad,
                        "salida" if salida else "entrada", venta.vendedor_id if salida else auditoria.usuario_id,
                    ))


class IntegracionFase3Tests(EscenarioVentasAPI, TestCase):
    def setUp(self):
        self.preparar()

    def test_flujo_completo_siete_operaciones_snapshots_y_reintentos(self):
        opciones = self.todas(self.ruta("productos/opciones/"))
        self.assertEqual({o["id"] for o in opciones}, {self.producto.pk, self.kg.pk})
        self.assertEqual(self.client.get(self.ruta(f"productos/{self.producto.pk}/")).data, opciones[0])
        payload = self.payload()
        venta = self.confirmar(payload)
        self.assertEqual((venta["total"], venta["observaciones"], venta["anulacion"]),
                         ("5.01", "Venta de integración", None))
        self.assertEqual(venta["vendedor"]["id"], self.actor.pk)
        self.assertEqual([d["subtotal"] for d in venta["detalles"]], ["5.00", "0.01"])
        self.assertEqual(self.client.get(self.ruta(f"{venta['id']}/")).data, venta)
        lector = self.login(self.lector)
        self.assertEqual([v["id"] for v in self.todas(self.ruta(), lector)], [venta["id"]])
        movimientos = self.todas(self.ruta(f"{venta['id']}/movimientos/"))
        self.assertEqual([m["operacion"] for m in movimientos], ["venta", "venta"])
        self.assertEqual(len({m["movimiento"]["clave_operacion"] for m in movimientos}), 2)

        # Editar por la API existente: la consulta conserva snapshots de la venta.
        admin = self.primero.administrador
        admin.set_password(PASSWORD)
        admin.save(update_fields=["password"])
        administrador = self.login(admin)
        for producto in (self.producto, self.kg):
            cambio = self.escribir(
                f"/api/v1/negocios/{self.negocio.pk}/productos/{producto.pk}/",
                {"nombre": "Nuevo catálogo", "precio_venta": "9.00", "activo": False},
                cliente=administrador, metodo="patch",
            )
            self.assertEqual(cambio.status_code, 200, cambio.data)
        for categoria in Categoria.objects.filter(negocio=self.negocio):
            respuesta = self.escribir(
                f"/api/v1/negocios/{self.negocio.pk}/categorias/{categoria.pk}/",
                {"activo": False}, cliente=administrador, metodo="patch",
            )
            self.assertEqual(respuesta.status_code, 200, respuesta.data)
        self.assertEqual(self.todas(self.ruta("productos/opciones/")), [])
        antes = self.instantanea()
        repeticion = deepcopy(payload)
        repeticion["detalles"].reverse()
        repeticion["detalles"][0]["precio_unitario_esperado"] = "1"
        self.assertEqual(self.confirmar(repeticion), venta)
        self.assertEqual(self.instantanea(), antes)

        anulador = self.login(self.anulador)
        datos = {"clave_operacion": str(uuid4()), "motivo": "  Error de registro  "}
        ruta = self.ruta(f"{venta['id']}/anulacion/")
        anulada = self.escribir(ruta, datos, cliente=anulador)
        self.assertEqual(anulada.status_code, 200, anulada.data)
        self.assertEqual(anulada.data["estado"], "anulada")
        self.assertEqual(anulada.data["detalles"], venta["detalles"])
        self.assertEqual(anulada.data["anulacion"]["usuario"]["id"], self.anulador.pk)
        self.assertEqual(anulada.data["anulacion"]["motivo"], "Error de registro")
        self.assertEqual(anulada.data["total"], venta["total"])
        antes = self.instantanea()
        self.assertEqual(self.escribir(ruta, datos, cliente=anulador).data, anulada.data)
        self.assertEqual(self.confirmar(payload), anulada.data)
        self.assertEqual(self.instantanea(), antes)
        historial = self.todas(self.ruta(f"{venta['id']}/movimientos/"), lector)
        self.assertEqual([m["operacion"] for m in historial], ["venta", "venta", "anulacion", "anulacion"])
        self.assertEqual(len({m["movimiento"]["clave_operacion"] for m in historial}), 4)
        self.assertEqual([v["id"] for v in self.todas(self.ruta() + "?estado=anulada", lector)], [venta["id"]])
        self.assertEqual(Existencia.objects.get(producto=self.producto).cantidad, Decimal("10.000"))
        self.assertEqual(Existencia.objects.get(producto=self.kg).cantidad, Decimal("10.000"))
        self.conciliar()

    def test_permisos_minimos_cuenta_compartida_y_aislamiento(self):
        venta = self.confirmar()
        antes = self.instantanea()
        for usuario, permite_listar, permite_registrar, permite_anular in [
            (self.actor, False, True, False), (self.lector, True, False, False),
            (self.anulador, False, False, True),
        ]:
            cliente = self.client if usuario == self.actor else self.login(usuario)
            with self.subTest(usuario=usuario.username):
                self.assertEqual(cliente.get(self.ruta()).status_code, 200 if permite_listar else 403)
                self.assertEqual(cliente.head(self.ruta()).status_code, 200 if permite_listar else 403)
                self.assertEqual(cliente.get(self.ruta("productos/opciones/")).status_code,
                                 200 if permite_registrar else 403)
                self.assertEqual(cliente.get(self.ruta(f"{venta['id']}/")).status_code, 200)
                self.assertEqual(cliente.get(self.ruta(f"{venta['id']}/movimientos/")).status_code, 200)
                for recurso in ("productos/", "existencias/", "movimientos/"):
                    self.assertEqual(cliente.get(f"/api/v1/negocios/{self.negocio.pk}/{recurso}").status_code, 403)
                if not permite_registrar:
                    self.error(self.escribir(self.ruta(), self.payload(), cliente=cliente), 403, "permission_denied")
                if not permite_anular:
                    self.error(self.escribir(self.ruta(f"{venta['id']}/anulacion/"), {
                        "clave_operacion": str(uuid4()), "motivo": "Sin permiso",
                    }, cliente=cliente), 403, "permission_denied")
        # La misma sesión tiene otros permisos en el otro negocio, sin arrastrarlos.
        otro_id = self.segundo.negocio.pk
        self.assertEqual(self.client.get(self.ruta(negocio=otro_id)).status_code, 200)
        self.error(self.escribir(self.ruta(negocio=otro_id), self.payload(self.ajeno)), 403, "permission_denied")
        for recurso in (f"{venta['id']}/", f"{venta['id']}/movimientos/"):
            self.error(self.client.get(self.ruta(recurso, otro_id)), 404, "not_found")
        self.error(self.escribir(self.ruta(f"{venta['id']}/anulacion/", otro_id), {
            "clave_operacion": str(uuid4()), "motivo": "Venta ajena",
        }), 404, "not_found")
        self.error(self.client.get(self.ruta(f"productos/{self.ajeno.pk}/")), 404, "not_found")
        self.error(self.escribir(self.ruta(), self.payload(self.ajeno)), 400, "validation_error", "detalles.0.producto_id")
        self.assertEqual(self.instantanea(), antes)
        self.conciliar()

    def test_inactivos_logout_y_csrf_rechazan_sin_escrituras(self):
        venta = self.confirmar()
        antes = self.instantanea()
        self.error(self.escribir(self.ruta(), self.payload(), csrf=False), 403, "csrf_failed")
        membresia = Membresia.objects.get(usuario=self.actor, negocio=self.negocio)
        for objeto, campo in [(membresia, "activo"), (self.negocio, "activo"), (self.actor, "is_active")]:
            with self.subTest(campo=campo):
                setattr(objeto, campo, False)
                objeto.save(update_fields=[campo])
                self.assertEqual(self.client.get(self.ruta(f"{venta['id']}/")).status_code, 403)
                self.assertEqual(self.escribir(self.ruta(), self.payload()).status_code, 403)
                setattr(objeto, campo, True)
                objeto.save(update_fields=[campo])
        cliente = self.login(self.anulador)
        self.error(self.escribir(self.ruta(f"{venta['id']}/anulacion/"), {
            "clave_operacion": str(uuid4()), "motivo": "Sin CSRF",
        }, cliente=cliente, csrf=False), 403, "csrf_failed")
        self.assertEqual(self.escribir("/api/v1/auth/logout/", {}).status_code, 204)
        self.error(self.client.get(self.ruta(f"{venta['id']}/")), 403, "not_authenticated")
        self.assertEqual(self.instantanea(), antes)

    def test_errores_planos_precio_stock_y_colision_no_dejan_cambios(self):
        antes = self.instantanea()
        for campo, valor, status, codigo in [
            ("cantidad", "0.5", 400, "validation_error"),
            ("cantidad", "11", 400, "validation_error"),
            ("cantidad", 1, 400, "validation_error"),
            ("precio_unitario_esperado", "2.51", 409, "conflict"),
        ]:
            payload = self.payload(self.kg, self.producto)  # índice original distinto del orden de locks.
            payload["detalles"][1][campo] = valor
            respuesta = self.escribir(self.ruta(), payload)
            self.error(respuesta, status, codigo, f"detalles.1.{campo}" if status == 400 else None)
            self.assertEqual(self.instantanea(), antes)
        payload = self.payload()
        self.confirmar(payload)
        antes = self.instantanea()
        self.error(self.escribir(self.ruta(), dict(payload, observaciones="Otra entrada")), 409, "conflict")
        self.assertEqual(self.instantanea(), antes)
        self.conciliar()

    def test_anulacion_exige_uuid_textual_canonico_y_cuerpo_estricto(self):
        venta = self.confirmar()
        cliente = self.login(self.anulador)
        antes = self.instantanea()
        ruta = self.ruta(f"{venta['id']}/anulacion/")
        for cuerpo, campo in [
            ({"clave_operacion": 123, "motivo": "Error"}, "clave_operacion"),
            ({"clave_operacion": uuid4().hex, "motivo": "Error"}, "clave_operacion"),
            ({"clave_operacion": str(uuid4()), "motivo": True}, "motivo"),
            ({"clave_operacion": str(uuid4()), "motivo": "x", "usuario_id": self.actor.pk}, "usuario_id"),
            ({"clave_operacion": str(uuid4()), "motivo": None}, "motivo"),
            ([], "non_field_errors"),
        ]:
            with self.subTest(cuerpo=cuerpo):
                self.error(self.escribir(ruta, cuerpo, cliente=cliente), 400, "validation_error", campo)
                self.assertEqual(self.instantanea(), antes)

    def test_claves_aisladas_por_negocio_y_actor_y_anulacion_sin_escalar_permisos(self):
        cuerpo = self.payload(self.producto)
        venta = self.confirmar(cuerpo)
        otro_actor = self.cuenta("otro_registrador88", self.primero, ["registrar_venta"])
        cliente = self.login(otro_actor)
        antes = self.instantanea()
        self.error(self.escribir(self.ruta(), cuerpo, cliente=cliente), 409, "conflict")
        self.assertEqual(self.instantanea(), antes)

        vendedor_otro = self.cuenta("vendedor_otro88", self.segundo, ["registrar_venta"])
        cliente_otro = self.login(vendedor_otro)
        respuesta = self.escribir(self.ruta(negocio=self.segundo.negocio.pk),
                                 self.payload(self.ajeno, clave_operacion=cuerpo["clave_operacion"]), cliente=cliente_otro)
        self.assertEqual(respuesta.status_code, 201, respuesta.data)
        self.assertNotEqual(respuesta.data["id"], venta["id"])
        self.assertEqual(respuesta.data["clave_operacion"], venta["clave_operacion"])

        cancelador = self.login(self.anulador)
        ruta = self.ruta(f"{venta['id']}/anulacion/")
        # Los espacios de claves de registro y anulación son independientes.
        datos = {"clave_operacion": cuerpo["clave_operacion"], "motivo": "Corrección"}
        self.assertEqual(self.escribir(ruta, datos, cliente=cancelador).status_code, 200)
        antes = self.instantanea()
        for cambio in ({"motivo": "Otra razón"}, {"clave_operacion": str(uuid4())}):
            self.error(self.escribir(ruta, dict(datos, **cambio), cliente=cancelador), 409, "conflict")
        otro_cancelador = self.cuenta("otro_cancelador88", self.primero, ["anular_venta"])
        self.error(self.escribir(ruta, datos, cliente=self.login(otro_cancelador)), 409, "conflict")
        self.assertEqual(self.instantanea(), antes)
        # Quitar el permiso impide incluso repetir una operación ya confirmada.
        m = Membresia.objects.get(usuario=self.anulador, negocio=self.negocio)
        m.rol = crear_rol(self.negocio, "Sin ventas", [])
        m.save(update_fields=["rol"])
        self.error(self.escribir(ruta, datos, cliente=cancelador), 403, "permission_denied")
        self.assertEqual(self.instantanea(), antes)
        self.conciliar()

    def test_anulacion_inactivos_y_metodos_no_permitidos_no_modifican_historicos(self):
        venta = self.confirmar()
        cliente = self.login(self.anulador)
        antes = self.instantanea()
        datos = {"clave_operacion": str(uuid4()), "motivo": "No permitido"}
        m = Membresia.objects.get(usuario=self.anulador, negocio=self.negocio)
        for objeto, campo in [(m, "activo"), (self.anulador, "is_active"), (self.negocio, "activo")]:
            setattr(objeto, campo, False)
            objeto.save(update_fields=[campo])
            self.assertEqual(self.escribir(self.ruta(f"{venta['id']}/anulacion/"), datos, cliente=cliente).status_code, 403)
            setattr(objeto, campo, True)
            objeto.save(update_fields=[campo])
        for ruta in (self.ruta(), self.ruta(f"{venta['id']}/"), self.ruta(f"{venta['id']}/anulacion/")):
            for metodo in ("patch", "put", "delete"):
                self.error(self.escribir(ruta, {}, metodo=metodo), 405, "method_not_allowed")
        self.assertEqual(self.instantanea(), antes)

    def test_rollback_http_de_confirmacion_y_anulacion_permita_reintentar(self):
        for operacion in ("venta", "anulacion"):
            venta = self.confirmar() if operacion == "anulacion" else None
            cliente = self.login(self.anulador) if venta else self.client
            ruta = self.ruta(f"{venta['id']}/anulacion/") if venta else self.ruta()
            cuerpo = {"clave_operacion": str(uuid4()), "motivo": "Fallo controlado"} if venta else self.payload()
            original = VinculoMovimientoVenta.objects.create
            llamadas = 0

            def fallar(**datos):
                nonlocal llamadas
                llamadas += 1
                if llamadas == 2:
                    raise RuntimeError("Fallo de persistencia B3")
                return original(**datos)

            antes = self.instantanea()
            cliente.raise_request_exception = False
            with patch.object(VinculoMovimientoVenta.objects, "create", side_effect=fallar):
                respuesta = self.escribir(ruta, cuerpo, cliente=cliente)
            cliente.raise_request_exception = True
            self.assertEqual(respuesta.status_code, 500)
            self.assertEqual(self.instantanea(), antes)
            if venta:
                self.assertEqual(self.client.get(self.ruta(f"{venta['id']}/")).data, venta)
            respuesta = self.escribir(ruta, cuerpo, cliente=cliente)
            self.assertEqual(respuesta.status_code, 200 if venta else 201, respuesta.data)
            self.assertEqual(self.client.get(self.ruta(f"{respuesta.data['id']}/")).data, respuesta.data)
            self.conciliar()


class ConcurrenciaFase3Tests(EscenarioVentasAPI, TransactionTestCase):
    def setUp(self):
        self.preparar()
        self.cancelador = self.login(self.anulador)

    def en_conexion(self, ruta, cuerpo, cliente=None):
        try:
            copia = APIClient(enforce_csrf_checks=True)
            copia.cookies = deepcopy((cliente or self.client).cookies)
            respuesta = self.escribir(ruta, cuerpo, cliente=copia)
            return respuesta.status_code, respuesta.data
        finally:
            connections.close_all()

    def paralelo(self, modulo, operaciones, *, al_terminar=None):
        barrera = Barrier(2, timeout=12)
        candado, pids = Lock(), {}
        original = modulo.revalidar_contexto_ventas

        def sincronizar(*args, **kwargs):
            contexto = original(*args, **kwargs)
            with connection.cursor() as cursor:
                cursor.execute("SET LOCAL lock_timeout = '8s'")
                cursor.execute("SELECT pg_backend_pid()")
                pid = cursor.fetchone()[0]
            with candado:
                primera = get_ident() not in pids
                pids[get_ident()] = pid
            if primera:
                barrera.wait()
            return contexto

        def ejecutar(operacion):
            try:
                return self.en_conexion(*operacion)
            finally:
                if al_terminar:
                    al_terminar(operacion)

        with patch.object(modulo, "revalidar_contexto_ventas", side_effect=sincronizar):
            with ThreadPoolExecutor(max_workers=2) as pool:
                futuros = [pool.submit(ejecutar, operacion) for operacion in operaciones]
                resultados = [f.result(timeout=25) for f in futuros]
        self.assertEqual(len(set(pids.values())), 2, "Se requieren conexiones PostgreSQL independientes.")
        return resultados

    def test_ventas_con_stock_compartido_orden_inverso_no_sobregiran(self):
        a, b = self.payload(), self.payload(self.kg, self.producto)
        for payload in (a, b):
            for linea in payload["detalles"]:
                linea["cantidad"] = "6.000"
        resultados = self.paralelo(confirmacion, [(self.ruta(), a), (self.ruta(), b)])
        self.assertCountEqual([s for s, _ in resultados], [201, 400])
        self.assertEqual(Venta.objects.count(), 1)
        for producto in (self.producto, self.kg):
            self.assertEqual(Existencia.objects.get(producto=producto).cantidad, Decimal("4.000"))
        self.conciliar()

    def test_reintentos_http_concurrentes_confirman_una_sola_venta(self):
        a = self.payload()
        b = deepcopy(a)
        b["detalles"].reverse()
        b["observaciones"] = a["observaciones"].strip()
        resultados = self.paralelo(confirmacion, [(self.ruta(), a), (self.ruta(), b)])
        self.assertEqual([s for s, _ in resultados], [201, 201])
        self.assertEqual(resultados[0][1], resultados[1][1])
        self.assertEqual(Venta.objects.count(), 1)
        self.conciliar()

    def test_carritos_disjuntos_misma_clave_resuelven_restriccion_real(self):
        clave, barrera = str(uuid4()), Barrier(2, timeout=12)
        original = Venta.full_clean

        def validar_y_esperar(obj, *args, **kwargs):
            original(obj, *args, **kwargs)
            barrera.wait()

        with patch.object(Venta, "full_clean", validar_y_esperar):
            resultados = self.paralelo(confirmacion, [
                (self.ruta(), self.payload(p, clave_operacion=clave)) for p in (self.producto, self.kg)
            ])
        self.assertCountEqual([s for s, _ in resultados], [201, 409])
        self.assertEqual(Venta.objects.count(), 1)
        self.conciliar()

    def test_anulaciones_ventas_distintas_misma_clave_colisionan_sin_escrituras(self):
        ventas = [self.confirmar(self.payload(p)) for p in (self.producto, self.kg)]
        clave, barrera = str(uuid4()), Barrier(2, timeout=12)
        original = AnulacionVenta.full_clean

        def validar_y_esperar(obj, *args, **kwargs):
            original(obj, *args, **kwargs)
            barrera.wait()

        with patch.object(AnulacionVenta, "full_clean", validar_y_esperar):
            resultados = self.paralelo(anulacion, [
                (self.ruta(f"{v['id']}/anulacion/"), {"clave_operacion": clave, "motivo": "Duplicado"}, self.cancelador)
                for v in ventas
            ])
        self.assertCountEqual([s for s, _ in resultados], [200, 409])
        self.assertEqual(AnulacionVenta.objects.count(), 1)
        self.conciliar()

    def test_colision_anulacion_detectada_por_full_clean_tambien_es_409(self):
        ventas = [self.confirmar(self.payload(p)) for p in (self.producto, self.kg)]
        primera_id = ventas[0]["id"]
        llegadas, confirmada = Barrier(2, timeout=12), Event()
        original = AnulacionVenta.full_clean

        def validar_despues_del_commit(obj, *args, **kwargs):
            llegadas.wait()
            if obj.venta_id != primera_id:
                if not confirmada.wait(timeout=12):
                    raise AssertionError("La primera anulación no terminó.")
            return original(obj, *args, **kwargs)

        def avisar(operacion):
            if operacion[0] == self.ruta(f"{primera_id}/anulacion/"):
                confirmada.set()

        clave = str(uuid4())
        with patch.object(AnulacionVenta, "full_clean", validar_despues_del_commit):
            resultados = self.paralelo(anulacion, [
                (self.ruta(f"{v['id']}/anulacion/"), {"clave_operacion": clave, "motivo": "Duplicado"}, self.cancelador)
                for v in ventas
            ], al_terminar=avisar)
        self.assertEqual([s for s, _ in resultados], [200, 409])
        self.assertEqual(AnulacionVenta.objects.count(), 1)
        self.conciliar()

    def test_revocacion_mientras_espera_stock_impide_confirmacion_http(self):
        autorizado = Event()
        original = confirmacion.bloquear_existencias

        def avisar(*args, **kwargs):
            with connection.cursor() as cursor:
                cursor.execute("SET LOCAL lock_timeout = '8s'")
            autorizado.set()
            return original(*args, **kwargs)

        with patch.object(confirmacion, "bloquear_existencias", side_effect=avisar):
            with ThreadPoolExecutor(max_workers=1) as pool:
                with transaction.atomic():
                    Existencia.objects.select_for_update().get(producto=self.producto)
                    futuro = pool.submit(self.en_conexion, self.ruta(), self.payload())
                    self.assertTrue(autorizado.wait(timeout=12))
                    Membresia.objects.filter(usuario=self.actor, negocio=self.negocio).update(activo=False)
                resultado = futuro.result(timeout=25)
        self.assertEqual(resultado[0], 403)
        self.assertEqual(Venta.objects.count(), 0)
        self.conciliar()

    def test_revocacion_mientras_espera_venta_impide_anulacion_http(self):
        venta = self.confirmar()
        antes = self.instantanea()
        autorizado = Event()
        original = anulacion.revalidar_contexto_ventas

        def avisar(*args, **kwargs):
            contexto = original(*args, **kwargs)
            with connection.cursor() as cursor:
                cursor.execute("SET LOCAL lock_timeout = '8s'")
            autorizado.set()
            return contexto

        with patch.object(anulacion, "revalidar_contexto_ventas", side_effect=avisar):
            with ThreadPoolExecutor(max_workers=1) as pool:
                with transaction.atomic():
                    Venta.objects.select_for_update().get(pk=venta["id"])
                    futuro = pool.submit(self.en_conexion, self.ruta(f"{venta['id']}/anulacion/"),
                                         {"clave_operacion": str(uuid4()), "motivo": "Acceso revocado"}, self.cancelador)
                    self.assertTrue(autorizado.wait(timeout=12))
                    Membresia.objects.filter(usuario=self.anulador, negocio=self.negocio).update(activo=False)
                resultado = futuro.result(timeout=25)
        self.assertEqual(resultado[0], 403)
        self.assertEqual(self.instantanea(), antes)
        self.conciliar()
