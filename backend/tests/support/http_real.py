"""Cliente de pruebas sobre TCP real: sesión, rotación CSRF, JSON y multipart."""
import json
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.parse import urlparse
from urllib.request import HTTPCookieProcessor, Request, build_opener
from uuid import uuid4


class ClienteHTTP:
    def __init__(self, base):
        self.base = base.rstrip("/")
        self.cookies = CookieJar()
        self.opener = build_opener(HTTPCookieProcessor(self.cookies))

    def csrf(self):
        return next((c.value for c in self.cookies if c.name == "csrftoken"), "")

    def request(self, method, ruta, *, datos=None, status=200, csrf=True, tipo="application/json", headers=None):
        url = ruta if ruta.startswith("http") else self.base + ruta
        assert urlparse(url).netloc == urlparse(self.base).netloc, "URL fuera del servidor de pruebas."
        cabeceras = {"Accept": "application/json", "Origin": self.base, **(headers or {})}
        if datos is not None:
            cabeceras["Content-Type"] = tipo
            datos = datos if isinstance(datos, bytes) else json.dumps(datos).encode("utf-8")
        if csrf and method not in ("GET", "HEAD", "OPTIONS"):
            cabeceras["X-CSRFToken"] = self.csrf()
        req = Request(url, data=datos, headers=cabeceras, method=method)
        try:
            respuesta = self.opener.open(req, timeout=20)
        except HTTPError as error:
            respuesta = error
        with respuesta:
            contenido = respuesta.read()
            recibido = respuesta.status
            tipo_respuesta = respuesta.headers.get("Content-Type", "")
            resultado = json.loads(contenido) if "application/json" in tipo_respuesta else contenido
            assert recibido == status, f"{method} {urlparse(url).path}: {recibido}, esperado {status}: {str(resultado)[:900]}"
            return resultado, dict(respuesta.headers)

    def json(self, method, ruta, datos=None, status=200, **opciones):
        return self.request(method, ruta, datos=datos, status=status, **opciones)[0]

    def login(self, username, password):
        self.json("GET", "/api/v1/auth/csrf/", status=204)
        anterior = self.csrf()
        sesion = self.json("POST", "/api/v1/auth/login/", {"username": username, "password": password})
        assert self.csrf() and self.csrf() != anterior
        return sesion

    def paginas(self, ruta):
        filas = []
        for _ in range(200):
            datos = self.json("GET", ruta)
            assert len(datos["results"]) <= 2
            filas.extend(datos["results"])
            ruta = datos["next"]
            if ruta is None:
                assert len(filas) == datos["count"]
                return filas
        raise AssertionError("La paginación no termina.")

    def archivo(self, ruta, contenido, nombre, mime, tipo, clave=None, status=201, csrf=True):
        separador = "cierre123" + uuid4().hex
        partes = []
        for campo, valor in {"tipo": tipo, "clave_operacion": str(clave or uuid4())}.items():
            partes.append(f'--{separador}\r\nContent-Disposition: form-data; name="{campo}"\r\n\r\n{valor}\r\n'.encode())
        partes.append(f'--{separador}\r\nContent-Disposition: form-data; name="archivo"; filename="{nombre}"\r\nContent-Type: {mime}\r\n\r\n'.encode())
        partes.extend([contenido, f"\r\n--{separador}--\r\n".encode()])
        return self.json("POST", ruta, b"".join(partes), status=status, csrf=csrf,
                         tipo=f"multipart/form-data; boundary={separador}")
