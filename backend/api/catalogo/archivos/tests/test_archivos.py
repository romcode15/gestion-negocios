import os
import shutil
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from io import StringIO
from pathlib import Path
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import close_old_connections, connections
from django.test import TestCase, TransactionTestCase, override_settings
from rest_framework.test import APIClient

from accesos.models import Membresia
from api.catalogo.archivos import services
from api.catalogo.marcas.tests.base_nombrados import habilitar
from api.common.access import resolver_contexto_negocio
from catalogo import archivos as almacen
from catalogo.models import ArchivoProducto
from desarrollo.ampliaciones.muestras import imagen, pdf
from tests.support.api import crear_rol
from tests.support.factories import crear_contexto_negocio, crear_dos_negocios
from tests.support.fase2 import crear_producto_prueba

CAMPOS = {"id", "negocio_id", "producto_id", "nombre_original", "tipo", "mime", "tamano", "sha256", "activo",
          "creado_en"}
PNG = imagen("Muestra ficticia")
PDF = pdf(["Ficha tecnica ficticia"])


class RaizTemporal:
    """Cada clase de prueba usa su propia raíz privada temporal, nunca la de desarrollo."""

    def setUp(self):
        super().setUp()
        self.raiz = Path(tempfile.mkdtemp(prefix="archivos-"))
        os.chmod(self.raiz, 0o777)
        ajuste = override_settings(DJANGO_PRIVATE_MEDIA_ROOT=self.raiz)
        ajuste.enable()
        self.addCleanup(ajuste.disable)
        self.addCleanup(shutil.rmtree, self.raiz, ignore_errors=True)

    def guardados(self, carpeta="objetos"):
        return sorted(p for p in (self.raiz / carpeta).rglob("*") if p.is_file())


class BaseArchivos(RaizTemporal, TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.ctx, cls.otro = crear_dos_negocios()
        cls.negocio = cls.ctx.negocio
        habilitar(cls.ctx, imagenes=True, documentos=True)
        cls.producto = crear_producto_prueba(cls.negocio, sku="TAL-1")
        cls.hermano = crear_producto_prueba(cls.negocio, sku="TAL-2")
        cls.ajeno = crear_producto_prueba(cls.otro.negocio, sku="TAL-1")

    def setUp(self):
        super().setUp()
        self.client = APIClient(enforce_csrf_checks=True)
        self.login(self.ctx.administrador)

    def login(self, usuario):
        self.client.force_login(usuario)
        self.client.get("/api/v1/auth/csrf/")
        self.csrf = self.client.cookies["csrftoken"].value

    def miembro(self, username, codigos):
        usuario = get_user_model().objects.create_user(username=username)
        Membresia.objects.create(usuario=usuario, negocio=self.negocio, rol=crear_rol(self.negocio, username, codigos))
        return usuario

    def url(self, producto_id=None, extra=""):
        return f"/api/v1/negocios/{self.negocio.pk}/productos/{producto_id or self.producto.pk}/archivos/{extra}"

    def subir(self, contenido=PNG, nombre="foto.png", mime="image/png", tipo="imagen", clave=None, producto_id=None,
              **extra):
        datos = {"archivo": SimpleUploadedFile(nombre, contenido, content_type=mime), "tipo": tipo,
                 "clave_operacion": str(clave or uuid4()), **extra}
        return self.client.post(self.url(producto_id), datos, format="multipart", HTTP_X_CSRFTOKEN=self.csrf)

    def assert_error(self, response, status, code, campo=None):
        self.assertEqual(response.status_code, status, getattr(response, "data", response))
        self.assertEqual(response.data["code"], code)
        if campo:
            self.assertIn(campo, response.data["errors"])

    def assert_sin_rastro(self):
        self.assertFalse(ArchivoProducto.objects.exists())
        self.assertEqual(self.guardados(), [])
        self.assertEqual(self.guardados("staging"), [])


class CargaTests(BaseArchivos):
    def test_carga_imagen_y_pdf_con_metadatos_sin_ruta(self):
        response = self.subir()
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(set(response.data), CAMPOS)
        self.assertEqual((response.data["mime"], response.data["tamano"], response.data["sha256"]),
                         ("image/png", len(PNG), sha256(PNG).hexdigest()))
        response = self.subir(PDF, "ficha técnica.pdf", "application/pdf", "documento")
        self.assertEqual((response.status_code, response.data["nombre_original"]), (201, "ficha técnica.pdf"))
        guardados = self.guardados()
        self.assertEqual(len(guardados), 2)
        # Clave aleatoria interna: el nombre del cliente no aparece en la ruta.
        self.assertTrue(all(p.suffix == ".bin" and p.parent.name == str(self.negocio.pk) for p in guardados))
        self.assertEqual(self.guardados("staging"), [])

    def test_contenido_invalido_sin_metadatos_ni_archivos(self):
        svg = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
        casos = [
            ("svg", dict(contenido=svg, nombre="logo.svg", mime="image/svg+xml")),
            ("html como png", dict(contenido=b"<html><script>alert(1)</script></html>")),
            ("jpeg con extensión png", dict(contenido=imagen("x", "JPEG"))),
            ("mime engañoso", dict(mime="image/jpeg")),
            ("imagen truncada", dict(contenido=PNG[:80])),
            ("vacío", dict(contenido=b"")),
            ("pdf como imagen", dict(contenido=PDF, nombre="a.pdf", mime="application/pdf")),
            ("png como documento", dict(tipo="documento")),
            ("pdf con javascript", dict(contenido=pdf(["x"], "/OpenAction << /S /JavaScript /JS (app.alert(1)) >> "),
                                        nombre="a.pdf", mime="application/pdf", tipo="documento")),
            ("pdf con adjunto", dict(contenido=pdf(["x"], "/Names << /EmbeddedFiles << /Names [] >> >> "),
                                     nombre="a.pdf", mime="application/pdf", tipo="documento")),
            ("pdf cifrado", dict(contenido=PDF.replace(b"/Root 1 0 R", b"/Root 1 0 R /Encrypt << /Filter /Standard /V 1 /R 2 /O <00> /U <00> /P -4 >>"),
                                 nombre="a.pdf", mime="application/pdf", tipo="documento")),
            ("pdf ilegible", dict(contenido=b"%PDF-1.4\nbasura", nombre="a.pdf", mime="application/pdf",
                                  tipo="documento")),
            ("ruta en nombre", dict(nombre="..png")),
            ("nombre oculto", dict(nombre=".foto.png")),
            ("nombre largo", dict(nombre="a" * 147 + ".png")),
        ]
        for descripcion, kwargs in casos:
            with self.subTest(descripcion):
                self.assert_error(self.subir(**kwargs), 400, "validation_error", "archivo")
                self.assert_sin_rastro()

    def test_limites_de_tamano(self):
        grande = b"\x89PNG\r\n\x1a\n" + b"0" * (5 * 1024 * 1024)
        self.assert_error(self.subir(grande), 400, "validation_error", "archivo")
        respuesta = self.client.post(self.url(), {"tipo": "imagen"}, format="multipart", HTTP_X_CSRFTOKEN=self.csrf,
                                     CONTENT_LENGTH=str(11 * 1024 * 1024))
        self.assert_error(respuesta, 400, "validation_error", "archivo")
        self.assert_sin_rastro()

    def test_campos_estrictos(self):
        casos = [
            ("extra", self.subir(extra="x"), "extra"),
            ("clave inválida", self.subir(clave="no-es-uuid"), "clave_operacion"),
            ("tipo", self.subir(tipo="video"), "tipo"),
            ("sin archivo", self.client.post(self.url(), {"tipo": "imagen", "clave_operacion": str(uuid4())},
                                             format="multipart", HTTP_X_CSRFTOKEN=self.csrf), "archivo"),
            ("archivo como texto", self.client.post(self.url(), {"archivo": "x", "tipo": "imagen",
                                                                 "clave_operacion": str(uuid4())},
                                                    format="multipart", HTTP_X_CSRFTOKEN=self.csrf), "archivo"),
        ]
        for descripcion, respuesta, campo in casos:
            with self.subTest(descripcion):
                self.assert_error(respuesta, 400, "validation_error", campo)
        json = self.client.post(self.url(), {"tipo": "imagen"}, format="json", HTTP_X_CSRFTOKEN=self.csrf)
        self.assert_error(json, 415, "unsupported_media_type")
        self.assert_sin_rastro()

    def test_capacidad_cupo_y_reactivacion(self):
        habilitar(self.ctx, imagenes=False)
        self.assert_error(self.subir(), 400, "validation_error", "tipo")
        self.assert_sin_rastro()
        habilitar(self.ctx, imagenes=True)
        ids = [self.subir(imagen(f"img {i}")).data["id"] for i in range(5)]
        self.assert_error(self.subir(imagen("sexta")), 400, "validation_error", "non_field_errors")
        self.assertEqual(len(self.guardados()), 5)
        baja = self.client.patch(self.url(extra=f"{ids[0]}/"), {"activo": False}, format="json",
                                 HTTP_X_CSRFTOKEN=self.csrf)
        self.assertEqual((baja.status_code, baja.data["activo"]), (200, False))
        self.assertEqual(self.subir(imagen("sexta")).status_code, 201)
        self.assert_error(self.client.patch(self.url(extra=f"{ids[0]}/"), {"activo": True}, format="json",
                                            HTTP_X_CSRFTOKEN=self.csrf), 400, "validation_error", "non_field_errors")
        # La baja lógica conserva el contenido de los seis.
        self.assertEqual(len(self.guardados()), 6)

    def test_repeticion_misma_clave(self):
        clave = uuid4()
        primero = self.subir(clave=clave)
        repetido = self.subir(clave=clave)
        self.assertEqual((repetido.status_code, repetido.data["id"]), (201, primero.data["id"]))
        self.assertEqual((ArchivoProducto.objects.count(), len(self.guardados())), (1, 1))
        self.assert_error(self.subir(imagen("otro"), clave=clave), 409, "conflict")
        self.assert_error(self.subir(clave=clave, producto_id=self.hermano.pk), 409, "conflict")
        otro_admin = self.miembro("otro_admin", ["editar_producto"])
        self.login(otro_admin)
        self.assert_error(self.subir(clave=clave), 409, "conflict")
        self.assertEqual((ArchivoProducto.objects.count(), len(self.guardados())), (1, 1))
        self.assertEqual(self.guardados("staging"), [])


class AccesoTests(BaseArchivos):
    def setUp(self):
        super().setUp()
        self.activo = self.subir().data["id"]
        self.inactivo = self.subir(PDF, "ficha.pdf", "application/pdf", "documento").data["id"]
        self.client.patch(self.url(extra=f"{self.inactivo}/"), {"activo": False}, format="json",
                          HTTP_X_CSRFTOKEN=self.csrf)

    def contenido(self, archivo_id, producto_id=None, **extra):
        return self.client.get(self.url(producto_id, f"{archivo_id}/contenido/"), **extra)

    def test_descarga_protegida_con_cabeceras(self):
        respuesta = self.contenido(self.activo, HTTP_ACCEPT="image/png")
        self.assertEqual(respuesta.status_code, 200)
        self.assertEqual(b"".join(respuesta.streaming_content), PNG)
        self.assertEqual(respuesta["Content-Type"], "image/png")
        self.assertEqual(respuesta["X-Content-Type-Options"], "nosniff")
        self.assertEqual(respuesta["Cache-Control"], "private, no-store")
        self.assertTrue(respuesta["Content-Disposition"].startswith("attachment"))
        self.assertEqual(self.contenido(self.inactivo).status_code, 200)

    def test_listado_filtros_y_detalle(self):
        self.assertEqual(self.client.get(self.url()).data["count"], 2)
        self.assertEqual(self.client.get(self.url(), {"activo": "true"}).data["count"], 1)
        self.assertEqual(self.client.get(self.url(), {"search": "FICHA"}).data["count"], 1)
        self.assert_error(self.client.get(self.url(), {"tipo": "imagen"}), 400, "validation_error", "tipo")
        detalle = self.client.get(self.url(extra=f"{self.activo}/"))
        self.assertEqual(set(detalle.data), CAMPOS)
        self.assert_error(self.client.patch(self.url(extra=f"{self.activo}/"), {}, format="json",
                                            HTTP_X_CSRFTOKEN=self.csrf), 400, "validation_error")
        self.assert_error(self.client.patch(self.url(extra=f"{self.activo}/"), {"nombre_original": "x.png"},
                                            format="json", HTTP_X_CSRFTOKEN=self.csrf),
                          400, "validation_error", "nombre_original")
        self.assert_error(self.client.put(self.url(extra=f"{self.activo}/"), {}, format="json",
                                          HTTP_X_CSRFTOKEN=self.csrf), 405, "method_not_allowed")

    def test_sin_sesion_permiso_minimo_y_ajenos(self):
        lector = self.miembro("lector", ["listar_productos"])
        self.login(lector)
        self.assertEqual(self.client.get(self.url()).status_code, 200)
        self.assertEqual(self.contenido(self.activo).status_code, 200)
        self.assert_error(self.contenido(self.inactivo), 403, "permission_denied")
        self.assert_error(self.subir(), 403, "permission_denied")
        self.login(self.miembro("vendedor", ["registrar_venta"]))
        self.assert_error(self.contenido(self.activo), 403, "permission_denied")
        self.login(self.ctx.administrador)
        self.assert_error(self.contenido(self.activo, self.hermano.pk), 404, "not_found")
        self.assert_error(self.client.get(self.url(self.ajeno.pk)), 404, "not_found")
        self.assert_error(self.subir(producto_id=self.ajeno.pk), 404, "not_found")
        self.login(self.otro.administrador)
        self.assert_error(self.contenido(self.activo), 403, "permission_denied")
        self.client.logout()
        self.assert_error(self.contenido(self.activo), 403, "not_authenticated")
        self.assert_error(self.client.post(self.url(), {}, format="multipart"), 403, "not_authenticated")

    def test_csrf_obligatorio(self):
        respuesta = self.client.post(self.url(), {"archivo": SimpleUploadedFile("a.png", PNG, "image/png"),
                                                  "tipo": "imagen", "clave_operacion": str(uuid4())},
                                     format="multipart")
        self.assert_error(respuesta, 403, "csrf_failed")

    def test_contenido_ausente_no_se_inventa(self):
        registro = ArchivoProducto.objects.get(pk=self.activo)
        almacen.ruta_absoluta(registro.archivo.name).unlink()
        self.assert_error(self.contenido(self.activo), 404, "not_found")


class FallosYLimpiezaTests(BaseArchivos):
    def contexto(self):
        return resolver_contexto_negocio(self.ctx.administrador, self.negocio.pk)

    def cargar(self, contenido=PNG, nombre="a.png", mime="image/png"):
        return services.cargar_archivo(self.contexto(), self.producto.pk, tipo="imagen", clave_operacion=uuid4(),
                                       archivo=SimpleUploadedFile(nombre, contenido, content_type=mime))

    def test_fallo_de_base_tras_guardar_contenido_compensa(self):
        with patch.object(ArchivoProducto, "save", side_effect=RuntimeError("fallo simulado de base")), \
                self.assertRaises(RuntimeError):
            self.cargar()
        self.assert_sin_rastro()

    def test_commit_incierto_conserva_el_archivo_para_la_limpieza(self):
        with patch.object(ArchivoProducto, "save", side_effect=RuntimeError("conexión perdida")), \
                patch.object(almacen, "esta_referenciado", return_value=None), self.assertRaises(RuntimeError):
            self.cargar()
        self.assertFalse(ArchivoProducto.objects.exists())
        self.assertEqual(len(self.guardados()), 1)

    def test_fallo_de_almacenamiento_no_deja_metadatos(self):
        with patch("catalogo.archivos.os.replace", side_effect=OSError("disco lleno")), self.assertRaises(OSError):
            self.cargar()
        self.assert_sin_rastro()

    def envejecer(self, ruta, horas=25):
        antiguo = time.time() - horas * 3600
        os.utime(ruta, (antiguo, antiguo))

    def test_limpieza_inspecciona_por_defecto_y_solo_borra_huerfanos_antiguos(self):
        vigente = self.cargar()
        ruta_vigente = almacen.ruta_absoluta(vigente.archivo.name)
        huerfano = self.raiz / "objetos" / str(self.negocio.pk) / "huerfano.bin"
        huerfano.write_bytes(b"x")
        staging = self.raiz / "staging" / "abandonado.part"
        staging.write_bytes(b"x")
        reciente = self.raiz / "objetos" / "reciente.bin"
        reciente.write_bytes(b"x")
        ajeno = self.raiz / "otra-app" / "dato.bin"
        ajeno.parent.mkdir()
        ajeno.write_bytes(b"x")
        for ruta in (ruta_vigente, huerfano, staging, ajeno):
            self.envejecer(ruta)
        salida = StringIO()
        call_command("limpiar_archivos_privados", stdout=salida)
        self.assertIn("2 huérfanos", salida.getvalue())
        self.assertTrue(huerfano.exists() and staging.exists())
        call_command("limpiar_archivos_privados", "--confirmar", stdout=StringIO())
        self.assertFalse(huerfano.exists() or staging.exists())
        self.assertTrue(ruta_vigente.exists() and reciente.exists() and ajeno.exists())
        call_command("limpiar_archivos_privados", "--confirmar", stdout=salida)
        self.assertIn("Eliminados 0 de 0", salida.getvalue())
        with self.assertRaises(CommandError):
            call_command("limpiar_archivos_privados", "--horas", "1")

    def test_limpieza_no_sigue_ni_borra_enlaces_simbolicos(self):
        self.cargar()
        ajeno = self.raiz / "otra-app" / "dato.bin"
        ajeno.parent.mkdir()
        ajeno.write_bytes(b"x")
        enlace = self.raiz / "objetos" / "enlace.bin"
        try:
            enlace.symlink_to(ajeno)
        except OSError as error:
            if getattr(error, "winerror", None) == 1314:
                self.skipTest("Windows requiere permiso de enlaces simbólicos para este caso.")
            raise
        self.envejecer(ajeno)
        call_command("limpiar_archivos_privados", "--confirmar", stdout=StringIO())
        self.assertTrue(enlace.is_symlink())
        self.assertEqual(ajeno.read_bytes(), b"x")

    def test_clave_interna_usa_barras_y_limpieza_respeta_registros_con_barra_invertida(self):
        registro = self.cargar()
        self.assertNotIn("\\", registro.archivo.name)
        ruta = almacen.ruta_absoluta(registro.archivo.name)
        # Registro guardado en Windows antes de normalizar: no debe tratarse como huérfano.
        ArchivoProducto.objects.filter(pk=registro.pk).update(archivo=registro.archivo.name.replace("/", "\\"))
        self.envejecer(ruta)
        call_command("limpiar_archivos_privados", "--confirmar", stdout=StringIO())
        self.assertTrue(ruta.exists())
        self.assertEqual(self.contenido_descargado(registro), PNG)

    def contenido_descargado(self, registro):
        cliente = APIClient()
        cliente.force_login(self.ctx.administrador)
        respuesta = cliente.get(self.url(extra=f"{registro.pk}/contenido/"))
        return b"".join(respuesta.streaming_content)


class CargasConcurrentesTests(RaizTemporal, TransactionTestCase):
    def test_misma_clave_simultanea_crea_un_solo_registro_y_archivo(self):
        ctx = crear_contexto_negocio()
        habilitar(ctx, imagenes=True)
        producto = crear_producto_prueba(ctx.negocio, sku="A")
        clave, barrera = uuid4(), Barrier(2)

        def cargar():
            close_old_connections()
            try:
                contexto = resolver_contexto_negocio(ctx.administrador, ctx.negocio.pk)
                barrera.wait(5)
                return services.cargar_archivo(contexto, producto.pk, tipo="imagen", clave_operacion=clave,
                                               archivo=SimpleUploadedFile("a.png", PNG, content_type="image/png")).pk
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            ids = [f.result(timeout=20) for f in [pool.submit(cargar), pool.submit(cargar)]]
        self.assertEqual(len(set(ids)), 1)
        self.assertEqual(ArchivoProducto.objects.count(), 1)
        self.assertEqual(len(self.guardados()), 1)
        self.assertEqual(self.guardados("staging"), [])


@override_settings(DEBUG=True)
class DocumentacionArchivosTests(TestCase):
    def test_multipart_y_descarga_documentados(self):
        schema = APIClient().get("/api/schema/?format=json").data
        base = "/api/v1/negocios/{negocio_id}/productos/{producto_id}/archivos/"
        paths = schema["paths"]
        self.assertEqual(set(paths[base]), {"get", "post"})
        self.assertEqual(set(paths[base + "{archivo_id}/"]), {"get", "patch"})
        self.assertEqual(set(paths[base + "{archivo_id}/contenido/"]), {"get"})
        cuerpo = paths[base]["post"]["requestBody"]["content"]
        self.assertEqual(set(cuerpo), {"multipart/form-data"})
        self.assertIn("409", paths[base]["post"]["responses"])
        self.assertIn("application/octet-stream", paths[base + "{archivo_id}/contenido/"]["get"]["responses"]["200"]["content"])
        self.assertEqual(set(schema["components"]["schemas"]["ArchivoProducto"]["properties"]), CAMPOS)
