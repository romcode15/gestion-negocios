"""Muestras ficticias pequeñas y deterministas para el paso de archivos (#126).

Se generan en memoria: no hay fotos, logotipos ni documentos reales en el repositorio. El mismo
texto produce siempre los mismos bytes, de modo que la huella de cada carga es estable.
"""
import io

from PIL import Image, ImageDraw


def imagen(texto, formato="PNG", color=(40, 90, 160), tamano=(160, 120)):
    """Imagen sólida con un rótulo; formato PNG, JPEG o WEBP."""
    lienzo = Image.new("RGB", tamano, color)
    ImageDraw.Draw(lienzo).text((8, 8), texto, fill=(255, 255, 255))
    salida = io.BytesIO()
    opciones = {"quality": 80} if formato in ("JPEG", "WEBP") else {}
    lienzo.save(salida, format=formato, **opciones)
    return salida.getvalue()


def _escapar(texto):
    return texto.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def pdf(lineas, extra_catalogo=""):
    """PDF de una página con texto en Helvetica (solo ASCII). `extra_catalogo` solo se usa en pruebas."""
    contenido = "BT /F1 12 Tf 50 780 Td 16 TL " + " ".join(
        f"({_escapar(linea)}) Tj T*" for linea in lineas) + " ET"
    objetos = [
        f"<< /Type /Catalog /Pages 2 0 R {extra_catalogo}>>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> "
        "/Contents 5 0 R >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        f"<< /Length {len(contenido.encode('latin-1'))} >>\nstream\n{contenido}\nendstream",
    ]
    salida = bytearray(b"%PDF-1.4\n")
    posiciones = []
    for numero, cuerpo in enumerate(objetos, start=1):
        posiciones.append(len(salida))
        salida += f"{numero} 0 obj\n{cuerpo}\nendobj\n".encode("latin-1")
    inicio_xref = len(salida)
    salida += f"xref\n0 {len(objetos) + 1}\n0000000000 65535 f \n".encode("latin-1")
    for posicion in posiciones:
        salida += f"{posicion:010d} 00000 n \n".encode("latin-1")
    salida += f"trailer\n<< /Size {len(objetos) + 1} /Root 1 0 R >>\nstartxref\n{inicio_xref}\n%%EOF\n".encode("latin-1")
    return bytes(salida)
