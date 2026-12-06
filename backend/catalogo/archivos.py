"""Archivos privados de producto (#126): staging, validación de contenido y compensación.

El almacenamiento no es transaccional. Flujo: el contenido se copia a `staging/` dentro de la
raíz privada mientras se calcula tamaño y SHA-256; se valida por contenido real (no por la
extensión ni el MIME del navegador); dentro de la transacción se mueve a `objetos/` y se
guardan los metadatos. Si la transacción falla se compensa el archivo nuevo solo cuando una
conexión nueva confirma que ningún registro lo referencia. Lo que quede por un fallo abrupto
lo elimina `limpiar_archivos_privados` tras 24 horas.
"""
import hashlib
import io
import os
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from uuid import uuid4

from django.conf import settings
from django.db import connections
from PIL import Image, UnidentifiedImageError
from pypdf import PdfReader
from pypdf.generic import ArrayObject, DictionaryObject, IndirectObject
from rest_framework.exceptions import ValidationError

from .almacenamiento import ruta_archivo_producto

MIB = 1024 * 1024
LIMITES = {"imagen": 5 * MIB, "documento": 10 * MIB}
MAX_ACTIVOS_POR_TIPO = 5
CARPETAS_GESTIONADAS = ("staging", "objetos")
FORMATOS_IMAGEN = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}
EXTENSIONES = {
    "image/jpeg": {".jpg", ".jpeg"}, "image/png": {".png"}, "image/webp": {".webp"}, "application/pdf": {".pdf"},
}
# Declarado por el navegador: debe coincidir con el contenido; octet-stream no afirma nada.
MIME_NEUTRO = "application/octet-stream"
MAX_PIXELES = 40_000_000
# Claves que por sí solas implican contenido activo o adjuntos.
_CLAVES_PDF_ACTIVAS = {"/JS", "/JavaScript", "/EmbeddedFile", "/EmbeddedFiles", "/RichMedia", "/XFA"}
# Tipos de acción (/S) peligrosos; /GoTo y /URI de un PDF normal se permiten.
_ACCIONES_PDF = {"/JavaScript", "/Launch", "/SubmitForm", "/ImportData", "/GoToE", "/GoToR", "/Rendition"}
_BLOQUE = 64 * 1024


def raiz():
    return Path(os.path.abspath(settings.DJANGO_PRIVATE_MEDIA_ROOT))


def ruta_absoluta(nombre):
    """Ruta absoluta de una clave interna, contenida en las carpetas gestionadas; None si escapa."""
    base = raiz()
    ruta = Path(os.path.abspath(base / nombre.replace("\\", "/")))
    for carpeta in CARPETAS_GESTIONADAS:
        if ruta.is_relative_to(base / carpeta) and ruta != base / carpeta:
            return ruta
    return None


@dataclass
class ArchivoPreparado:
    staging: Path
    nombre_original: str
    tipo: str
    mime: str
    tamano: int
    sha256: str

    def descartar(self):
        self.staging.unlink(missing_ok=True)


def _error(mensaje, campo="archivo"):
    return ValidationError({campo: [mensaje]})


def normalizar_nombre(nombre):
    """Nombre seguro 1–150: sin rutas, controles, nombres ocultos ni '..'."""
    if not isinstance(nombre, str):
        raise _error("El archivo debe tener un nombre.")
    nombre = unicodedata.normalize("NFC", nombre).strip()
    if not 1 <= len(nombre) <= 150:
        raise _error("El nombre del archivo debe tener entre 1 y 150 caracteres.")
    if any(c in nombre for c in "/\\:") or nombre.startswith(".") or ".." in nombre:
        raise _error("El nombre del archivo no puede incluir rutas.")
    if any(unicodedata.category(c).startswith("C") for c in nombre):
        raise _error("El nombre del archivo tiene caracteres no permitidos.")
    return nombre


def _copiar_a_staging(origen, limite):
    carpeta = raiz() / "staging"
    carpeta.mkdir(parents=True, exist_ok=True)
    destino = carpeta / f"{uuid4().hex}.part"
    resumen, tamano = hashlib.sha256(), 0
    try:
        with open(destino, "xb") as salida:
            if hasattr(origen, "seek"):
                origen.seek(0)
            for bloque in iter(lambda: origen.read(_BLOQUE), b""):
                tamano += len(bloque)
                if tamano > limite:
                    raise _error(f"El archivo supera el máximo de {limite // MIB} MiB.")
                resumen.update(bloque)
                salida.write(bloque)
    except BaseException:
        destino.unlink(missing_ok=True)
        raise
    if tamano == 0:
        destino.unlink(missing_ok=True)
        raise _error("El archivo está vacío.")
    return destino, tamano, resumen.hexdigest()


def _mime_por_firma(cabecera):
    if cabecera.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if cabecera.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if cabecera[:4] == b"RIFF" and cabecera[8:12] == b"WEBP":
        return "image/webp"
    if cabecera.startswith(b"%PDF-"):
        return "application/pdf"
    return None


def _validar_imagen(ruta, mime):
    try:
        with Image.open(ruta) as imagen:
            if FORMATOS_IMAGEN.get(imagen.format) != mime:
                raise _error("El contenido no coincide con una imagen JPEG, PNG o WebP.")
            if imagen.width * imagen.height > MAX_PIXELES:
                raise _error("La imagen tiene demasiados píxeles.")
            imagen.verify()
        with Image.open(ruta) as imagen:
            imagen.load()  # Decodifica completamente: rechaza imágenes truncadas o corruptas.
    except ValidationError:
        raise
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, Image.DecompressionBombError) as error:
        raise _error("La imagen no se puede leer o está dañada.") from error


def _activo_pdf(objeto, vistos):
    """True si algún diccionario alcanzable declara JavaScript, acciones o adjuntos."""
    pendientes = [objeto]
    while pendientes:
        actual = pendientes.pop()
        if isinstance(actual, IndirectObject):
            clave = (actual.idnum, actual.generation)
            if clave in vistos:
                continue
            vistos.add(clave)
            actual = actual.get_object()
        if isinstance(actual, DictionaryObject):
            if _CLAVES_PDF_ACTIVAS & set(actual.keys()):
                return True
            if str(actual.get("/S", "")) in _ACCIONES_PDF:
                return True
            pendientes.extend(v for k, v in actual.items() if k not in ("/Parent", "/P"))
        elif isinstance(actual, ArrayObject):
            pendientes.extend(actual)
    return False


def _validar_pdf(ruta):
    with open(ruta, "rb") as contenido:
        datos = contenido.read()
    try:
        lector = PdfReader(io.BytesIO(datos), strict=False)
        if lector.is_encrypted:
            raise _error("El PDF está cifrado o protegido con contraseña.")
        if len(lector.pages) < 1:
            raise _error("El PDF no tiene páginas legibles.")
        lector.pages[0].extract_text()
        vistos = set()
        if _activo_pdf(lector.trailer["/Root"], vistos):
            raise _error("El PDF contiene JavaScript, acciones automáticas o adjuntos.")
        for pagina in lector.pages:
            if _activo_pdf(pagina, vistos):
                raise _error("El PDF contiene JavaScript, acciones automáticas o adjuntos.")
    except ValidationError:
        raise
    except Exception as error:  # pypdf lanza tipos variados ante estructuras dañadas.
        raise _error("El PDF no se puede leer o está dañado.") from error
    # Cadenas sin comprimir que delatan contenido activo aunque el árbol no las enlace.
    for token in (b"/JavaScript", b"/Launch", b"/EmbeddedFile", b"/RichMedia"):
        if token in datos:
            raise _error("El PDF contiene JavaScript, acciones automáticas o adjuntos.")


def preparar_archivo(archivo, tipo):
    """Copia a staging privado y valida tamaño, firma, extensión, MIME declarado y contenido.

    Devuelve ArchivoPreparado; ante cualquier rechazo no deja nada en staging.
    """
    if tipo not in LIMITES:
        raise _error("Selecciona imagen o documento.", "tipo")
    nombre = normalizar_nombre(getattr(archivo, "name", None))
    declarado = (getattr(archivo, "content_type", None) or MIME_NEUTRO).split(";")[0].strip().lower()
    staging, tamano, huella = _copiar_a_staging(archivo, LIMITES[tipo])
    try:
        with open(staging, "rb") as contenido:
            mime = _mime_por_firma(contenido.read(16))
        esperado = {"imagen": {"image/jpeg", "image/png", "image/webp"}, "documento": {"application/pdf"}}[tipo]
        if mime not in esperado:
            raise _error("Solo se aceptan imágenes JPEG, PNG o WebP." if tipo == "imagen" else "Solo se aceptan documentos PDF.")
        if Path(nombre).suffix.lower() not in EXTENSIONES[mime]:
            raise _error("La extensión del nombre no coincide con el contenido.")
        if declarado not in (mime, MIME_NEUTRO) and not (mime == "image/jpeg" and declarado == "image/jpg"):
            raise _error("El tipo MIME declarado no coincide con el contenido.")
        if tipo == "imagen":
            _validar_imagen(staging, mime)
        else:
            _validar_pdf(staging)
    except BaseException:
        staging.unlink(missing_ok=True)
        raise
    return ArchivoPreparado(staging, nombre, tipo, mime, tamano, huella)


def mover_a_destino(preparado, instancia):
    """Mueve el contenido validado a su clave aleatoria definitiva y la asigna al FileField."""
    # Clave con "/" en todos los sistemas (en Windows Path usaría "\\"), igual que el storage de Django.
    nombre = str(ruta_archivo_producto(instancia, preparado.nombre_original)).replace("\\", "/")
    destino = ruta_absoluta(nombre)
    destino.parent.mkdir(parents=True, exist_ok=True)
    os.replace(preparado.staging, destino)
    instancia.archivo.name = nombre
    return destino


def variantes(nombre):
    """La misma clave con "/" y con "\\" (registros guardados en Windows antes de normalizar)."""
    nombre = nombre.replace("\\", "/")
    return nombre, nombre.replace("/", "\\")


def esta_referenciado(nombre):
    """Consulta con una conexión nueva si un registro confirmado usa `nombre`.

    Devuelve None si no se puede comprobar (commit incierto o base no disponible).
    """
    conexion = connections.create_connection("default")
    try:
        with conexion.cursor() as cursor:
            cursor.execute("SELECT 1 FROM catalogo_archivoproducto WHERE archivo IN (%s, %s) LIMIT 1",
                           list(variantes(nombre)))
            return cursor.fetchone() is not None
    except Exception:
        return None
    finally:
        conexion.close()


def compensar(destino, nombre):
    """Borra el archivo nuevo solo si se confirmó que ningún registro lo referencia."""
    if destino is not None and esta_referenciado(nombre) is False:
        destino.unlink(missing_ok=True)
