from concurrent.futures import ThreadPoolExecutor
import tempfile
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import connections
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, TransactionTestCase, override_settings
from rest_framework.test import APIClient
from rest_framework.exceptions import PermissionDenied

from accesos.catalogo import ADMINISTRADOR_SUCURSAL, PERMISOS_SUCURSAL
from accesos.models import Membresia, Permiso, Rol, RolPermiso
from api.auth.selectors import datos_sesion
from api.common.access import resolver_contexto_negocio
from api.sucursales.services import crear_sucursal
from catalogo.models import ArchivoProducto, ConfiguracionProductos, Producto
from desarrollo.ampliaciones.muestras import imagen
from inventario.models import Existencia, TransicionLotes
from ventas.models import AnulacionVenta
from negocios.models import Negocio
from tests.support.api import crear_rol
from tests.support.factories import crear_dos_negocios


FAST = {"PASSWORD_HASHERS": ["django.contrib.auth.hashers.MD5PasswordHasher"]}
PASSWORD = "Solo-Pruebas-Sucursales-482!"


@override_settings(**FAST)
class SucursalesTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.a, cls.b = crear_dos_negocios()
        cls.local = get_user_model().objects.create_user(username="local", password=PASSWORD)

    def setUp(self):
        carpeta = tempfile.TemporaryDirectory(prefix="gestion-sucursales-media-")
        self.addCleanup(carpeta.cleanup)
        self.enterContext(override_settings(DJANGO_PRIVATE_MEDIA_ROOT=carpeta.name))
        self.client = APIClient(enforce_csrf_checks=True)
        self.login(self.a.administrador)

    def login(self, usuario):
        self.client.force_login(usuario)
        self.client.get("/api/v1/auth/csrf/")

    def ruta(self, negocio=None, recurso="sucursales/"):
        return f"/api/v1/negocios/{negocio or self.a.negocio.pk}/{recurso}"

    def datos(self, **cambios):
        return {"nombre": "Tienda 2", "direccion": "Calle ficticia 20", "username": "local",
                "crear_cuenta": False, "clave_operacion": str(uuid4()), **cambios}

    def post(self, datos, negocio=None, recurso="sucursales/", status=201):
        r = self.client.post(self.ruta(negocio, recurso), datos, format="json",
                             HTTP_X_CSRFTOKEN=self.client.cookies["csrftoken"].value)
        self.assertEqual(r.status_code, status, r.content)
        return r.data

    def crear(self, **datos):
        return self.post(self.datos(**datos))["id"]

    def test_crear_cuenta_existente_sin_cambiar_credenciales_y_rol_completo_local(self):
        huella = self.local.password
        pk = self.crear()
        sucursal = Negocio.objects.get(pk=pk)
        self.assertEqual((sucursal.matriz_id, sucursal.tipo, sucursal.direccion), (self.a.negocio.pk, "tienda", "Calle ficticia 20"))
        miembro = Membresia.objects.get(negocio=sucursal, usuario=self.local)
        self.assertEqual(miembro.rol.nombre, ADMINISTRADOR_SUCURSAL)
        self.assertTrue(miembro.rol.predefinido)
        self.assertEqual(resolver_contexto_negocio(self.local, pk).permisos, set(PERMISOS_SUCURSAL))
        self.local.refresh_from_db()
        self.assertEqual(self.local.password, huella)
        self.assertTrue(ConfiguracionProductos.objects.filter(negocio=sucursal).exists())
        self.assertFalse(Membresia.objects.filter(usuario=self.a.administrador, negocio=sucursal).exists())

    def test_crear_cuenta_nueva_y_repetir_sin_duplicar_ni_resetear(self):
        datos = self.datos(username="cuenta_nueva", crear_cuenta=True, password=PASSWORD)
        uno = self.post(datos)
        cuenta = get_user_model().objects.get(username="cuenta_nueva")
        self.assertTrue(cuenta.check_password(PASSWORD))
        Negocio.objects.filter(pk=uno["id"]).update(nombre="Editado después")
        cuenta.set_password("Cambio-local-732!")
        cuenta.save()
        self.assertEqual(self.post(datos)["id"], uno["id"])
        self.assertEqual(Negocio.objects.get(pk=uno["id"]).nombre, "Editado después")
        cuenta.refresh_from_db()
        self.assertTrue(cuenta.check_password("Cambio-local-732!"))
        self.assertEqual(Negocio.objects.filter(matriz=self.a.negocio).count(), 1)
        self.post({**datos, "direccion": "Otra dirección"}, status=409)
        self.post({**datos, "password": "Otra-clave-732!"}, status=409)

    def test_validacion_de_cuenta_campos_y_nombres_sin_crear_residuos(self):
        for cambios in [dict(username="inexistente"), dict(crear_cuenta=True),
                        dict(password=PASSWORD), dict(clave_operacion="no-uuid"), dict(matriz_id=self.b.negocio.pk),
                        dict(nombre="Tienda"), dict(nombre=" "), dict(direccion="a" * 251),
                        dict(username="local", crear_cuenta=True, password=PASSWORD)]:
            with self.subTest(cambios=cambios.keys()):
                self.post(self.datos(**cambios), status=400)
                self.assertFalse(Negocio.objects.filter(matriz=self.a.negocio).exists())
        self.crear()
        self.post(self.datos(nombre=" TIENDA 2 "), status=400)

    def test_fallo_despues_de_crear_cuenta_revierte_toda_la_operacion(self):
        with patch("api.sucursales.services.preparar_administrador_negocio", side_effect=ValidationError({"nombre": "Fallo de preparación"})):
            self.post(self.datos(username="revertida", crear_cuenta=True, password=PASSWORD), status=400)
        self.assertFalse(get_user_model().objects.filter(username="revertida").exists())
        self.assertFalse(Negocio.objects.filter(matriz=self.a.negocio).exists())

    def test_csrf_y_sesion_sin_efectos_parciales(self):
        r = self.client.post(self.ruta(), self.datos(), format="json")
        self.assertEqual(r.status_code, 403)
        self.client.logout()
        self.assertEqual(self.client.get(self.ruta()).status_code, 403)
        self.assertFalse(Negocio.objects.filter(matriz=self.a.negocio).exists())

    def test_listado_paginado_incluye_principal_y_excluye_otros_negocios(self):
        primero = self.crear()
        self.crear(nombre="Tienda 3")
        r = self.client.get(self.ruta()).data
        self.assertEqual(r["count"], 3)
        self.assertEqual([x["id"] for x in r["results"]], [self.a.negocio.pk, primero])
        self.assertEqual(len(self.client.get(r["next"]).data["results"]), 1)
        self.assertEqual(self.client.get(self.ruta(self.b.negocio.pk)).status_code, 403)

    def test_administrador_local_no_crea_sucursales_ni_accede_matriz_u_otra(self):
        uno = self.crear()
        dos = self.crear(nombre="Tienda 3", username=self.b.administrador.username)
        self.login(self.local)
        for negocio in [uno, dos, self.a.negocio.pk, self.b.negocio.pk]:
            self.assertEqual(self.client.get(self.ruta(negocio)).status_code, 403)
            self.post(self.datos(), negocio=negocio, status=403)
        self.assertEqual({n["id"] for n in self.client.get("/api/v1/auth/me/").data["negocios"]}, {uno})

    def test_general_hereda_operaciones_y_sesion_sin_delegar_creacion_en_sucursal(self):
        pk = self.crear()
        ctx = resolver_contexto_negocio(self.a.administrador, pk)
        self.assertTrue(ctx.acceso_heredado)
        self.assertEqual(ctx.permisos, set(PERMISOS_SUCURSAL))
        self.post(self.datos(), negocio=pk, status=403)
        sesion = self.client.get("/api/v1/auth/me/").data
        local = next(n for n in sesion["negocios"] if n["id"] == pk)
        self.assertEqual((local["matriz_id"], local["matriz_nombre"], local["acceso_heredado"]),
                         (self.a.negocio.pk, self.a.negocio.nombre, True))
        self.assertEqual(local["rol_id"], Membresia.objects.get(negocio_id=pk, usuario=self.local).rol_id)

    def test_revocar_rol_membresia_o_permiso_general_elimina_acceso_heredado(self):
        pk = self.crear()
        rol = crear_rol(self.a.negocio, "Operador", ["listar_productos"])
        self.a.membresia.rol = rol
        self.a.membresia.save()
        self.assertEqual(self.client.get(self.ruta(pk, "productos/")).status_code, 403)
        self.assertNotIn(pk, [n["id"] for n in datos_sesion(self.a.administrador)["negocios"]])
        self.a.membresia.rol = self.a.rol
        self.a.membresia.save()
        RolPermiso.objects.filter(rol=self.a.rol, permiso__codigo="crear_producto").delete()
        self.assertNotIn("crear_producto", resolver_contexto_negocio(self.a.administrador, pk).permisos)
        self.assertNotIn("crear_producto", next(n for n in datos_sesion(self.a.administrador)["negocios"] if n["id"] == pk)["permisos"])
        self.a.membresia.activo = False
        self.a.membresia.save()
        self.assertEqual(self.client.get(self.ruta(pk, "productos/")).status_code, 403)

    def test_cuenta_y_matriz_inactivas_bloquean_los_locales(self):
        pk = self.crear()
        self.login(self.local)
        Negocio.objects.filter(pk=self.a.negocio.pk).update(activo=False)
        self.assertEqual(self.client.get(self.ruta(pk, "productos/")).status_code, 403)
        self.assertEqual(datos_sesion(self.local)["negocios"], [])
        Negocio.objects.filter(pk=self.a.negocio.pk).update(activo=True)
        get_user_model().objects.filter(pk=self.local.pk).update(is_active=False)
        self.assertEqual(self.client.get(self.ruta(pk, "productos/")).status_code, 403)

    def test_usuario_general_desactivado_no_usa_contexto_capturado_antes(self):
        pk = self.crear()
        usuario_capturado = self.a.administrador
        get_user_model().objects.filter(pk=usuario_capturado.pk).update(is_active=False)
        with self.assertRaises(PermissionDenied):
            resolver_contexto_negocio(usuario_capturado, pk)

    def test_permisos_de_sucursales_no_son_delegables_a_roles_personalizados(self):
        r = self.client.get(self.ruta(recurso="permisos/")).data
        codigos = []
        while True:
            codigos += [p["codigo"] for p in r["results"]]
            if not r["next"]:
                break
            r = self.client.get(r["next"]).data
        self.assertNotIn("crear_sucursal", codigos)
        permiso = Permiso.objects.get(codigo="crear_sucursal")
        self.post({"nombre": "Escalada", "permiso_ids": [permiso.pk]}, recurso="roles/", status=400)
        rol = crear_rol(self.a.negocio, "Limitado")
        with self.assertRaises(ValidationError):
            RolPermiso.objects.create(rol=rol, permiso=permiso)

    def test_ultimo_administrador_local_no_se_puede_degradar(self):
        pk = self.crear()
        rol = crear_rol(Negocio.objects.get(pk=pk), "Cajero", ["registrar_venta"])
        miembro = Membresia.objects.get(usuario=self.local, negocio_id=pk)
        r = self.client.patch(self.ruta(pk, f"membresias/{miembro.pk}/"), {"rol_id": rol.pk}, format="json",
                              HTTP_X_CSRFTOKEN=self.client.cookies["csrftoken"].value)
        self.assertEqual(r.status_code, 400, r.content)
        miembro.refresh_from_db()
        self.assertEqual(miembro.rol.nombre, ADMINISTRADOR_SUCURSAL)

    def test_operacion_completa_local_stock_venta_anulacion_y_aislamiento(self):
        pk = self.crear()
        self.login(self.local)
        cat = self.post({"nombre": "General"}, pk, "categorias/")
        producto = self.post({"categoria_id": cat["id"], "nombre": "Producto local", "sku": "LOCAL-1",
                              "unidad": "unidad", "precio_venta": "2.50"}, pk, "productos/")
        self.post({"producto_id": producto["id"], "tipo": "entrada", "cantidad": "10",
                   "motivo": "Inicial", "clave_operacion": str(uuid4())}, pk, "movimientos/")
        venta = self.post({"clave_operacion": str(uuid4()), "detalles": [{"producto_id": producto["id"],
                          "cantidad": "2", "precio_unitario_esperado": "2.50"}]}, pk, "ventas/")
        self.assertEqual(venta["total"], "5.00")
        self.post({"clave_operacion": str(uuid4()), "motivo": "Devolución"}, pk, f"ventas/{venta['id']}/anulacion/", status=200)
        self.assertEqual(self.client.get(self.ruta(pk, f"existencias/{producto['id']}/")).data["cantidad"], "10.000")
        self.login(self.a.administrador)
        self.assertEqual(self.client.get(self.ruta(recurso=f"productos/{producto['id']}/")).status_code, 404)
        self.assertFalse(Producto.objects.filter(negocio=self.a.negocio).exists())

    def test_modelo_rechaza_anidamiento_y_cambio_de_matriz(self):
        pk = self.crear()
        sucursal = Negocio.objects.get(pk=pk)
        with self.assertRaises(ValidationError):
            Negocio.objects.create(nombre="Anidada", tipo="tienda", matriz=sucursal)
        sucursal.matriz = self.b.negocio
        with self.assertRaises(ValidationError):
            sucursal.save()
        self.a.negocio.nombre = sucursal.nombre
        with self.assertRaises(ValidationError):
            self.a.negocio.save()

    def test_general_opera_ventas_archivos_y_transiciones_sin_membresia_copiada(self):
        pk = self.crear()
        categoria = self.post({"nombre": "Catálogo local"}, pk, "categorias/")
        producto = self.post({"categoria_id": categoria["id"], "nombre": "Operación heredada", "sku": "HEREDADO",
                              "unidad": "unidad", "precio_venta": "2.50"}, pk, "productos/")
        p = producto["id"]
        self.post({"producto_id": p, "tipo": "entrada", "cantidad": "10", "motivo": "Inicial",
                   "clave_operacion": str(uuid4())}, pk, "movimientos/")
        venta = self.post({"clave_operacion": str(uuid4()), "detalles": [{"producto_id": p,
                          "cantidad": "2", "precio_unitario_esperado": "2.50"}]}, pk, "ventas/")
        self.post({"clave_operacion": str(uuid4()), "motivo": "Devolución general"}, pk,
                  f"ventas/{venta['id']}/anulacion/", status=200)
        self.assertEqual(Existencia.objects.get(producto_id=p).cantidad, 10)
        cfg_ruta = self.ruta(pk, "configuracion/productos/")
        cfg = self.client.get(cfg_ruta).data
        cabeceras = {"HTTP_X_CSRFTOKEN": self.client.cookies["csrftoken"].value}
        cfg = self.client.patch(cfg_ruta, {"version_esperada": cfg["version"], "imagenes": True, "lotes": True},
                                format="json", **cabeceras)
        self.assertEqual(cfg.status_code, 200, cfg.content)
        archivo = self.client.post(self.ruta(pk, f"productos/{p}/archivos/"), {
            "archivo": SimpleUploadedFile("heredado.png", imagen("Heredado"), content_type="image/png"),
            "tipo": "imagen", "clave_operacion": str(uuid4()),
        }, format="multipart", **cabeceras)
        self.assertEqual(archivo.status_code, 201, archivo.content)
        transicion = self.post({"version_esperada": 3, "unidad_esperada": "unidad",
            "configuracion_version_esperada": cfg.data["version"], "control_vencimiento": False,
            "clave_operacion": str(uuid4()), "motivo": "Identificación heredada",
            "lotes": [{"codigo": "GENERAL", "cantidad": "10", "fecha_vencimiento": None}]}, pk, f"productos/{p}/transicion-lotes/")
        self.assertFalse(Membresia.objects.filter(negocio_id=pk, usuario=self.a.administrador).exists())
        self.a.membresia.rol = crear_rol(self.a.negocio, "Anterior administrador", ["listar_productos"])
        self.a.membresia.save()
        # El histórico sigue siendo válido al revocar el rol; no se conserva acceso.
        self.assertEqual(AnulacionVenta.objects.get(venta_id=venta["id"]).usuario_id, self.a.administrador.pk)
        ArchivoProducto.objects.get(pk=archivo.data["id"]).full_clean()
        TransicionLotes.objects.get(pk=transicion["id"]).full_clean()
        self.assertEqual(self.client.get(self.ruta(pk, "productos/")).status_code, 403)
        self.login(self.local)
        respuesta = self.client.patch(self.ruta(pk, f"productos/{p}/archivos/{archivo.data['id']}/"),
                                      {"activo": False}, format="json",
                                      HTTP_X_CSRFTOKEN=self.client.cookies["csrftoken"].value)
        self.assertEqual(respuesta.status_code, 200, respuesta.content)


@override_settings(**FAST)
class ConcurrenciaSucursalesTests(TransactionTestCase):
    def setUp(self):
        self.a, _ = crear_dos_negocios()
        self.local = get_user_model().objects.create_user(username="local")

    def ejecutar(self, clave, nombre="Local concurrente"):
        connections.close_all()
        try:
            ctx = resolver_contexto_negocio(get_user_model().objects.get(pk=self.a.administrador.pk), self.a.negocio.pk)
            return crear_sucursal(ctx, nombre=nombre, direccion="", username="local", crear_cuenta=False, clave_operacion=clave).pk
        finally:
            connections.close_all()

    def test_reintentos_simultaneos_crean_un_solo_local_y_membresia(self):
        clave = uuid4()
        with ThreadPoolExecutor(max_workers=2) as pool:
            ids = list(pool.map(self.ejecutar, [clave, clave]))
        self.assertEqual(ids[0], ids[1])
        self.assertEqual(Negocio.objects.filter(matriz=self.a.negocio).count(), 1)
        self.assertEqual(Membresia.objects.filter(negocio_id=ids[0]).count(), 1)

    def test_mismo_nombre_con_claves_distintas_deja_una_sucursal(self):
        def crear(clave):
            try:
                return self.ejecutar(clave)
            except ValidationError:
                return None
        with ThreadPoolExecutor(max_workers=2) as pool:
            ids = list(pool.map(crear, [uuid4(), uuid4()]))
        self.assertEqual(sum(pk is not None for pk in ids), 1)
        self.assertEqual(Negocio.objects.filter(matriz=self.a.negocio).count(), 1)
