import socketserver
import threading


def mapa(base: int, pids: list[int]) -> str:
    bits = sum(1 << (32 - (p - base)) for p in pids)
    return " ".join(f"{b:02X}" for b in bits.to_bytes(4))


class ElmFalso:
    """Adaptador ELM327 por TCP que responde como un coche CAN de 11 bits a 500 kb."""

    def __init__(self, contacto: bool = True):
        self.recibidos: list[str] = []
        self.respuestas = {
            "0100": f"7E8 06 41 00 {mapa(0, [1, 2, 4, 5, 6, 7, 12, 13, 17, 20, 21, 32])}",
            "0120": f"7E8 06 41 20 {mapa(32, [64])}",
            "0140": f"7E8 06 41 40 {mapa(64, [66, 73, 76])}",
            "0102": "7E8 04 41 02 06 38",
            "0104": "7E8 03 41 04 33",
            "0105": "7E8 03 41 05 80",
            "0106": "7E8 03 41 06 80",
            "0107": "7E8 03 41 07 84",
            "010C": "7E8 04 41 0C 0C F2",
            "010D": "7E8 03 41 0D 36",
            "0111": "7E8 03 41 11 21",
            "0114": "7E8 04 41 14 5A 80",
            "0115": "7E8 04 41 15 82 FF",
            "0142": "7E8 04 41 42 37 14",
            "0149": "7E8 03 41 49 26",
            "014C": "7E8 03 41 4C 21",
            "03": "7E8 06 43 02 06 38 04 20",
            "07": "7E8 02 47 00",
            "020C00": "7E8 05 42 0C 00 20 D0",
            "020D00": "7E8 04 42 0D 00 36",
            "021100": "7E8 04 42 11 00 29",
        }
        if not contacto:
            self.respuestas = {}
        self.contacto = contacto
        propio = self

        class Conexion(socketserver.StreamRequestHandler):
            def handle(self):
                propio.conexion = self.connection
                pendiente = b""
                while trozo := self._recibir():
                    pendiente += trozo
                    while b"\r" in pendiente:
                        linea, pendiente = pendiente.split(b"\r", 1)
                        respuesta = propio.contestar(linea.decode("latin1"))
                        self.wfile.write(f"{respuesta}\r\r>".encode())

            def _recibir(self):
                try:
                    return self.connection.recv(1024)
                except OSError:
                    return b""

        self._servidor = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Conexion)
        self._servidor.daemon_threads = True
        threading.Thread(target=self._servidor.serve_forever, daemon=True).start()
        self.puerto = f"socket://127.0.0.1:{self._servidor.server_address[1]}"

    def contestar(self, linea: str) -> str:
        orden = linea.replace(" ", "").upper()
        self.recibidos.append(orden)
        if orden == "ATZ":
            return "ELM327 v1.5"
        if orden == "ATRV":
            return "12.4V"
        if orden == "ATDPN":
            return "A6"
        if orden.startswith("AT"):
            return "OK"
        return self.respuestas.get(orden, "NO DATA" if self.contacto else "UNABLE TO CONNECT")

    def cortar(self) -> None:
        self._servidor.shutdown()
        self._servidor.server_close()
        self.conexion.shutdown(2)

    def cerrar(self) -> None:
        self._servidor.shutdown()
        self._servidor.server_close()
