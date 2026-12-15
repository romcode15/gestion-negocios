"""Cierre B4: recorrido por TCP real, sin sustituir respuestas ni servicios de negocio."""
import hashlib
import tempfile
from datetime import timedelta
from pathlib import Path
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import LiveServerTestCase, override_settings

from accesos.services import asignar_superadministrador
from catalogo.models import ArchivoProducto
from desarrollo.ampliaciones.muestras import imagen, pdf
from inventario.models import Existencia, MovimientoInventario
from inventario.vencimientos import fecha_operacion
from negocios.models import Negocio
from tests.support.http_real import ClienteHTTP
from tools.auditar_fase4 import auditar_negocios
from ventas.models import DetalleVenta, Venta


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class CierreFase4HTTPTests(LiveServerTestCase):
    host = "127.0.0.1"

    def setUp(self):
        print("F4 HTTP: sesión, permisos y dos negocios.", flush=True)
        if connection.vendor != "postgresql":
            self.skipTest("El cierre requiere PostgreSQL real.")
        carpeta = tempfile.TemporaryDirectory(prefix="gestion-cierre-f4-media-")
        self.addCleanup(carpeta.cleanup)
        self.media = Path(carpeta.name)
        self.enterContext(override_settings(DJANGO_PRIVATE_MEDIA_ROOT=self.media))
        self.password = "Temporal-" + uuid4().hex + "!"
        # Único privilegio de arranque: el servicio oficial de plataforma. Todos los
        # negocios, roles, membresías y datos operativos se crean por HTTP después.
        plataforma = get_user_model().objects.create_user(username="b4_plataforma", password=self.password)
        asignar_superadministrador(plataforma)
        self.plataforma = ClienteHTTP(self.live_server_url)
        self.plataforma.login(plataforma.username, self.password)
        usuario = self.plataforma.json("POST", "/api/v1/plataforma/usuarios/",
                                       {"username": "b4_admin", "password": self.password}, status=201)
        self.negocios = [self.plataforma.json("POST", "/api/v1/plataforma/negocios/", {
            "nombre": f"Cierre F4 {i}", "tipo": "general", "administrador_id": usuario["id"],
        }, status=201)["id"] for i in (1, 2)]
        self.negocio, self.ajeno = self.negocios
        self.admin = ClienteHTTP(self.live_server_url)
        self.admin.login("b4_admin", self.password)
        self.permisos = {p["codigo"]: p["id"] for p in self.admin.paginas(self.ruta("permisos/"))}

    def ruta(self, relativa, negocio=None):
        return f"/api/v1/negocios/{negocio or self.negocio}/{relativa}"

    def operador(self, nombre, codigos, negocio=None, existente=False):
        rol = self.admin.json("POST", self.ruta("roles/", negocio), {
            "nombre": nombre, "permiso_ids": [self.permisos[c] for c in codigos],
        }, status=201)
        datos = {"username": nombre, "rol_id": rol["id"]}
        if not existente:
            datos["password"] = self.password
        miembro = self.admin.json("POST", self.ruta("membresias/", negocio), datos, status=201)
        cliente = ClienteHTTP(self.live_server_url)
        cliente.login(nombre, self.password)
        return cliente, miembro["usuario"]["id"]

    def estado(self):
        # Otra conexión que la del servidor LiveServer. Solo SELECT, sin servicios.
        return {**auditar_negocios(self.negocios),
                "saldos": list(Existencia.objects.filter(negocio_id__in=self.negocios).order_by("pk").values("producto_id", "cantidad", "version")),
                "movimientos": MovimientoInventario.objects.filter(negocio_id__in=self.negocios).count()}

    def test_configurar_catalogo_archivos_inventario_venta_devolucion_y_seguridad(self):
        creador, _ = self.operador("b4_creador", ["crear_producto"])
        editor, _ = self.operador("b4_editor", ["editar_producto"])
        receptor, _ = self.operador("b4_receptor", ["registrar_entrada"])
        trazador, _ = self.operador("b4_trazador", ["transicionar_lotes"])
        vendedor, vendedor_id = self.operador("b4_compartido", ["registrar_venta"])
        anulador, _ = self.operador("b4_anulador", ["anular_venta"])
        lector, _ = self.operador("b4_lector", ["listar_productos"])
        _, compartido_id = self.operador("b4_compartido", ["listar_productos"], self.ajeno, existente=True)
        self.assertEqual(vendedor_id, compartido_id)
        sesion = vendedor.json("GET", "/api/v1/auth/me/")
        self.assertEqual({n["id"]: n["permisos"] for n in sesion["negocios"]},
                         {self.negocio: ["registrar_venta"], self.ajeno: ["listar_productos"]})

        categorias = [self.admin.json("POST", self.ruta("categorias/", n), {"nombre": "General B4"}, status=201)
                      for n in self.negocios]
        base = {"categoria_id": categorias[0]["id"], "sku": "B4-UNIDAD", "nombre": "Producto básico",
                "unidad": "unidad", "precio_venta": "2.50"}
        creador.json("GET", self.ruta("productos/"), status=403)
        self.assertEqual(creador.paginas(self.ruta("categorias/opciones/"))[0]["id"], categorias[0]["id"])
        producto = creador.json("POST", self.ruta("productos/"), base, status=201)
        self.assertFalse(producto["control_lotes"] or producto["control_vencimiento"])
        p = producto["id"]
        extranjero = self.admin.json("POST", self.ruta("productos/", self.ajeno),
            dict(base, categoria_id=categorias[1]["id"]), status=201)["id"]
        self.admin.json("POST", self.ruta("movimientos/"), {"producto_id": p, "tipo": "entrada", "cantidad": "31",
            "motivo": "Saldo anterior a F4", "clave_operacion": str(uuid4())}, status=201)
        antigua = self.admin.json("POST", self.ruta("ventas/"), {"clave_operacion": str(uuid4()),
            "detalles": [{"producto_id": p, "cantidad": "1", "precio_unitario_esperado": "2.50"}]}, status=201)
        huella_v1 = Venta.objects.get(pk=antigua["id"]).huella_solicitud

        cfg_ruta = self.ruta("configuracion/productos/")
        print("F4 HTTP: configuración y catálogo ampliado.", flush=True)
        cfg = self.admin.json("GET", cfg_ruta)
        cambios = {"version_esperada": cfg["version"], **{c: True for c in (
            "marcas", "fabricantes", "atributos", "presentaciones", "codigos_barras", "imagenes", "documentos", "lotes", "vencimientos")}}
        self.admin.json("PATCH", cfg_ruta, cambios, status=403, csrf=False)
        cfg = self.admin.json("PATCH", cfg_ruta, cambios)
        self.admin.json("PATCH", cfg_ruta, cambios, status=409)
        vendedor.json("GET", cfg_ruta)
        vendedor.json("PATCH", cfg_ruta, {"version_esperada": cfg["version"], "imagenes": False}, status=403)
        marca = self.admin.json("POST", self.ruta("marcas/"), {"nombre": "Marca B4"}, status=201)
        fabricante = self.admin.json("POST", self.ruta("fabricantes/"), {"nombre": "Fabricante B4"}, status=201)
        atributo = self.admin.json("POST", self.ruta(f"categorias/{categorias[0]['id']}/atributos/"),
            {"codigo": "refrigerado", "etiqueta": "Refrigerado", "tipo": "booleano"}, status=201)
        producto = editor.json("PATCH", self.ruta(f"productos/{p}/"), {"marca_id": marca["id"],
            "fabricante_id": fabricante["id"], "codigo_barras": "000012300123", "atributos": [
                {"atributo_id": atributo["id"], "valor": False}]})
        self.assertIs(producto["atributos"][0]["valor"], False)
        caja = editor.json("POST", self.ruta(f"productos/{p}/presentaciones/"), {
            "nombre": "Caja x12", "factor": "12.000000", "precio_venta": "30.00", "codigo_barras": "000012300124",
        }, status=201)
        ruta_archivos = self.ruta(f"productos/{p}/archivos/")
        print("F4 HTTP: multipart y descarga privada.", flush=True)
        contenido = imagen("Cierre F4")
        clave_archivo = str(uuid4())
        editor.archivo(ruta_archivos, contenido, "muestra.png", "image/png", "imagen", status=403, csrf=False)
        archivo = editor.archivo(ruta_archivos, contenido, "muestra.png", "image/png", "imagen", clave_archivo)
        repetido = editor.archivo(ruta_archivos, contenido, "muestra.png", "image/png", "imagen", clave_archivo)
        self.assertEqual(archivo["id"], repetido["id"])
        self.assertFalse(set(archivo) & {"archivo", "ruta", "url"})
        documento = pdf(["Documento ficticio de cierre F4"])
        ficha = editor.archivo(ruta_archivos, documento, "ficha.pdf", "application/pdf", "documento")
        for registro, original, mime in ((archivo, contenido, "image/png"), (ficha, documento, "application/pdf")):
            ruta = ruta_archivos + f"{registro['id']}/contenido/"
            recibido, cabeceras = editor.request("GET", ruta, headers={"Accept": mime})
            self.assertEqual(hashlib.sha256(recibido).hexdigest(), registro["sha256"])
            self.assertEqual(recibido, original)
            self.assertEqual(cabeceras["Content-Type"], mime)
            self.assertEqual(cabeceras["X-Content-Type-Options"], "nosniff")
            self.assertEqual(cabeceras["Cache-Control"], "private, no-store")
            ClienteHTTP(self.live_server_url).json("GET", ruta, status=403)
            editor.json("GET", self.ruta(f"productos/{extranjero}/archivos/{registro['id']}/contenido/"), status=404)
        editor.archivo(ruta_archivos, b"<svg/>", "muestra.svg", "image/svg+xml", "imagen", status=400)
        self.assertEqual(ArchivoProducto.objects.filter(producto_id=p).count(), 2)
        editor.json("PATCH", ruta_archivos + f"{archivo['id']}/", {"activo": False})
        lector.json("GET", ruta_archivos + f"{archivo['id']}/contenido/", status=403)
        editor.request("GET", ruta_archivos + f"{archivo['id']}/contenido/")
        self.assertEqual(len(list(self.media.rglob("*.bin"))), 2)

        hoy = fecha_operacion()
        print("F4 HTTP: transición y recepción por presentación.", flush=True)
        transicion = {"version_esperada": 2, "configuracion_version_esperada": cfg["version"],
            "unidad_esperada": "unidad", "clave_operacion": str(uuid4()), "motivo": "Conteo identificado",
            "control_vencimiento": True, "lotes": [
                {"codigo": "PRIMERO", "fecha_vencimiento": str(hoy + timedelta(days=2)), "cantidad": "10"},
                {"codigo": "DESPUES", "fecha_vencimiento": str(hoy + timedelta(days=40)), "cantidad": "20"}]}
        trans = trazador.json("POST", self.ruta(f"productos/{p}/transicion-lotes/"), transicion, status=201)
        self.assertEqual(trazador.json("POST", self.ruta(f"productos/{p}/transicion-lotes/"), transicion, status=201)["id"], trans["id"])
        receptor.json("GET", self.ruta("productos/"), status=403)
        opcion = receptor.json("GET", self.ruta(f"productos/opciones/{p}/"))
        self.assertEqual((opcion["existencia"]["cantidad"], opcion["existencia"]["version"]), ("30.000", 3))
        self.assertNotIn("precio_venta", opcion)
        receptor.json("GET", self.ruta(f"productos/opciones/{extranjero}/"), status=404)
        movimiento = {"producto_id": p, "tipo": "entrada", "cantidad": "0.250", "presentacion_id": caja["id"],
            "factor_esperado": "12", "unidad_esperada": "unidad", "configuracion_version_esperada": cfg["version"],
            "version_esperada": 3, "motivo": "Recepción por presentación", "clave_operacion": str(uuid4()),
            "lotes": [{"codigo": "VENCIDO", "fecha_vencimiento": str(hoy - timedelta(days=1)), "cantidad": "3"}]}
        entrada = receptor.json("POST", self.ruta("movimientos/"), movimiento, status=201)
        self.assertEqual((entrada["cantidad"], entrada["cantidad_operacion"]), ("3.000", "0.250"))
        self.assertEqual(receptor.json("POST", self.ruta("movimientos/"), movimiento, status=201)["id"], entrada["id"])
        fraccionario = creador.json("POST", self.ruta("productos/"), dict(base, sku="B4-KG", nombre="Fraccionario",
            unidad="kg", precio_venta="1.00"), status=201)
        q = fraccionario["id"]
        receptor.json("POST", self.ruta("movimientos/"), {"producto_id": q, "tipo": "entrada", "cantidad": "1",
            "motivo": "Base fraccionaria", "clave_operacion": str(uuid4())}, status=201)
        opcion_venta = vendedor.paginas(self.ruta("ventas/productos/opciones/?search=000012300124"))[0]
        self.assertEqual((opcion_venta["id"], opcion_venta["disponible"]), (p, "30.000"))
        vendedor.json("GET", self.ruta("ventas/"), status=403)
        vendedor.json("POST", self.ruta("ventas/", self.ajeno), {}, status=403)
        vendedor.json("GET", self.ruta("productos/", self.ajeno))
        lineas = [{"producto_id": p, "cantidad": "2", "precio_unitario_esperado": "30.00", "presentacion_id": caja["id"],
                   "unidad_esperada": "unidad", "factor_esperado": "12"},
                  {"producto_id": q, "cantidad": "0.005", "precio_unitario_esperado": "1.00", "unidad_esperada": "kg", "factor_esperado": "1"}]
        venta_datos = {"clave_operacion": str(uuid4()), "configuracion_version_esperada": cfg["version"], "detalles": lineas}
        print("F4 HTTP: venta, devolución y conciliación independiente.", flush=True)
        antes = self.estado()
        for lineas_invalidas, codigo in [([dict(lineas[0], factor_esperado="11")], 409),
            ([lineas[0], dict(lineas[1], cantidad="2")], 400),
            ([dict(lineas[0], producto_id=extranjero)], 400),
            ([dict(lineas[0], cantidad="2.750")], 400)]:
            vendedor.json("POST", self.ruta("ventas/"), dict(venta_datos, detalles=lineas_invalidas), status=codigo)
            self.assertEqual(self.estado(), antes)
        venta = vendedor.json("POST", self.ruta("ventas/"), venta_datos, status=201)
        self.assertEqual(venta["total"], "60.01")
        detalle = next(d for d in venta["detalles"] if d["producto_id"] == p)
        self.assertEqual((detalle["cantidad"], detalle["cantidad_base"], detalle["factor_conversion"]), ("2.000", "24.000", "12.000000"))
        self.assertEqual({l["codigo"]: l["cantidad"] for l in detalle["lotes"]}, {"PRIMERO": "10.000", "DESPUES": "14.000"})
        self.assertEqual(vendedor.json("POST", self.ruta("ventas/"), venta_datos, status=201)["id"], venta["id"])
        self.assertEqual(vendedor.json("GET", self.ruta(f"ventas/productos/{p}/"))["disponible"], "6.000")
        anulacion = {"clave_operacion": str(uuid4()), "motivo": "Devolución verificada"}
        ruta_anulacion = self.ruta(f"ventas/{venta['id']}/anulacion/")
        vendedor.json("POST", ruta_anulacion, anulacion, status=403)
        anulador.json("POST", ruta_anulacion, anulacion, status=403, csrf=False)
        self.assertEqual(anulador.json("POST", ruta_anulacion, anulacion)["estado"], "anulada")
        anulador.json("POST", ruta_anulacion, anulacion)
        anulador.json("POST", ruta_anulacion, dict(anulacion, clave_operacion=str(uuid4())), status=409)
        historial = anulador.paginas(self.ruta(f"ventas/{venta['id']}/movimientos/"))
        self.assertEqual(len(historial), 4)
        origenes = {l["id"] for h in historial if h["operacion"] == "venta" for l in h["movimiento"]["lotes"]}
        devoluciones = [l for h in historial if h["operacion"] == "anulacion" for l in h["movimiento"]["lotes"]]
        self.assertEqual({l["origen_asignacion_id"] for l in devoluciones}, origenes)

        anterior = anulador.json("GET", self.ruta(f"ventas/{antigua['id']}/"))
        historico = anterior["detalles"][0]["id"]
        self.assertEqual(anterior["requiere_asignacion_historica"], [historico])
        ruta_antigua = self.ruta(f"ventas/{antigua['id']}/anulacion/")
        cuerpo_antiguo = {"clave_operacion": str(uuid4()), "motivo": "Identificación física histórica"}
        anulador.json("POST", ruta_antigua, cuerpo_antiguo, status=400)
        lotes = anulador.paginas(self.ruta(f"ventas/{antigua['id']}/lotes-devolucion/opciones/?detalle_id={historico}"))
        self.assertTrue(all(set(l) == {"id", "producto_id", "codigo", "fecha_vencimiento"} for l in lotes))
        primero = next(l for l in lotes if l["codigo"] == "PRIMERO")
        cuerpo_antiguo["asignaciones_historicas"] = [{"detalle_id": historico, "lotes": [{"lote_id": primero["id"], "cantidad": "1"}]}]
        anulador.json("POST", ruta_antigua, cuerpo_antiguo)
        self.assertEqual(Venta.objects.get(pk=antigua["id"]).huella_solicitud, huella_v1)
        self.assertIsNone(DetalleVenta.objects.get(pk=historico).cantidad_base)
        saldos = self.admin.json("GET", self.ruta(f"existencias/{p}/"))
        self.assertEqual((saldos["cantidad"], saldos["vendible"], saldos["no_vendible"], saldos["version"]),
                         ("34.000", "31.000", "3.000", 7))
        self.assertEqual(Existencia.objects.get(producto_id=q).cantidad, 1)
        self.assertEqual(self.estado()["lotes"], 3)

        # No existe API para desactivar cuentas/negocios en F1. Estas dos fixtures
        # de seguridad se preparan por ORM; las denegaciones se verifican por TCP.
        get_user_model().objects.filter(pk=vendedor_id).update(is_active=False)
        vendedor.json("GET", self.ruta("ventas/productos/opciones/"), status=403)
        inactivo = ClienteHTTP(self.live_server_url)
        inactivo.json("GET", "/api/v1/auth/csrf/", status=204)
        inactivo.json("POST", "/api/v1/auth/login/", {"username": "b4_compartido", "password": self.password}, status=400)
        Negocio.objects.filter(pk=self.negocio).update(activo=False)
        self.admin.json("GET", cfg_ruta, status=403)
        editor.json("GET", ruta_archivos + f"{ficha['id']}/contenido/", status=403)
        self.assertEqual(self.estado()["ventas"], 2)
