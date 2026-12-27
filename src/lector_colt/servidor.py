import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.resources import files
from urllib.parse import parse_qs, urlsplit

from .lector import Lector
from .sensores import SENSORES


def crear_servidor(lector: Lector, puerto: int) -> ThreadingHTTPServer:
    pagina = (files(__package__) / "web" / "index.html").read_text(encoding="utf-8")
    sensores = [{"clave": s.clave, "etiqueta": s.etiqueta, "unidad": s.unidad} for s in SENSORES]
    pagina = pagina.replace("__SENSORES__", json.dumps(sensores, ensure_ascii=False)).encode()

    class Peticion(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _enviar(self, codigo: int, cuerpo: bytes, tipo: str = "application/json") -> None:
            self.send_response(codigo)
            self.send_header("Content-Type", f"{tipo}; charset=utf-8")
            self.send_header("Content-Length", str(len(cuerpo)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(cuerpo)

        def _permitida(self) -> bool:
            # Evita que otra web abierta en el navegador hable con este servidor.
            propio = self.server.server_address[1]
            if self.headers.get("Host") in (f"127.0.0.1:{propio}", f"localhost:{propio}"):
                return True
            self._enviar(403, b"{}")
            return False

        def do_GET(self):
            if not self._permitida():
                return
            url = urlsplit(self.path)
            if url.path == "/":
                self._enviar(200, pagina, "text/html")
            elif url.path == "/api/estado":
                desde = parse_qs(url.query).get("desde", ["0"])[0]
                estado = lector.estado(int(desde) if desde.isdecimal() else 0)
                self._enviar(200, json.dumps(estado, ensure_ascii=False).encode())
            else:
                self._enviar(404, b"{}")

        def do_POST(self):
            if not self._permitida():
                return
            # Una web ajena no puede mandar esta cabecera sin permiso del navegador.
            if self.headers.get("X-Lector") != "1":
                self._enviar(403, b"{}")
                return
            acciones = {
                "/api/grabar": lambda: lector.grabar(True),
                "/api/parar": lambda: lector.grabar(False),
                "/api/averias": lector.pedir_averias,
            }
            accion = acciones.get(self.path)
            if accion is None:
                self._enviar(404, b"{}")
                return
            accion()
            self._enviar(200, b"{}")

    return ThreadingHTTPServer(("127.0.0.1", puerto), Peticion)
