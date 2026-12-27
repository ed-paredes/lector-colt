import math
import time
from typing import Protocol

import obd
from obd import OBDCommand, OBDStatus
from obd.protocols import ECU
from serial.tools import list_ports

from .averias import Averias
from .sensores import POR_CLAVE, SENSORES


class SinConexion(Exception):
    pass


class Fuente(Protocol):
    nombre: str
    simulada: bool
    disponibles: tuple[str, ...]

    def conectar(self) -> None: ...
    def leer(self, clave: str) -> float | None: ...
    def averias(self) -> Averias: ...
    def cerrar(self) -> None: ...


def puertos() -> list[tuple[str, str]]:
    return [(p.device, p.description) for p in list_ports.comports()]


def _congelado(clave: str) -> OBDCommand:
    """Lee un sensor tal como estaba al saltar la avería (modo 02, registro 00).

    python-OBD pide el modo 02 sin número de registro y muchos coches no contestan,
    así que aquí se añade y se descarta de la respuesta antes de decodificar.
    """
    vivo = obd.commands[POR_CLAVE[clave].comando]

    def decodificar(mensajes):
        datos = mensajes[0].data
        mensajes[0].data = datos[:2] + datos[3:]
        return vivo.decode(mensajes)

    return OBDCommand(
        f"CONGELADO_{clave}",
        f"{clave} al saltar la avería",
        b"02" + vivo.command[2:] + b"00",
        vivo.bytes + 1,
        decodificar,
        ECU.ENGINE,
    )


CONGELADOS = {
    clave: _congelado(clave)
    for clave in ("rpm", "velocidad", "mariposa", "carga", "refrigerante")
}


class FuenteObd:
    simulada = False

    def __init__(self, puerto: str | None = None, baudios: int | None = None, rapido: bool = False):
        self.puerto = puerto
        self.baudios = baudios
        self.rapido = rapido
        self.nombre = puerto or "adaptador"
        self.disponibles: tuple[str, ...] = ()
        self._con: obd.OBD | None = None

    def conectar(self) -> None:
        self.cerrar()
        # El margen de 0,1 s que trae la librería se queda corto por Bluetooth.
        self._con = obd.OBD(self.puerto, baudrate=self.baudios, fast=self.rapido, timeout=1)
        estado = self._con.status()
        if estado != OBDStatus.CAR_CONNECTED:
            self.cerrar()
            raise SinConexion({
                OBDStatus.NOT_CONNECTED: "No encuentro el adaptador. Revisa el puerto y que esté emparejado.",
                OBDStatus.ELM_CONNECTED: "El adaptador responde, pero no está enchufado al coche.",
                OBDStatus.OBD_CONNECTED: "El adaptador está enchufado, pero el coche no contesta. Da el contacto.",
            }.get(estado, "No puedo conectar con el coche."))
        self.nombre = f"{self._con.port_name()} · {self._con.protocol_name()}"
        self.disponibles = tuple(
            s.clave for s in SENSORES if self._con.supports(obd.commands[s.comando])
        )

    def _consultar(self, comando: OBDCommand, forzar: bool = False):
        if self._con is None or not self._con.is_connected():
            raise SinConexion("Se ha perdido la conexión con el adaptador.")
        respuesta = self._con.query(comando, force=forzar)
        if not self._con.is_connected():
            raise SinConexion("Se ha perdido la conexión con el adaptador.")
        return respuesta

    def leer(self, clave: str) -> float | None:
        respuesta = self._consultar(obd.commands[POR_CLAVE[clave].comando])
        return None if respuesta.is_null() else float(respuesta.value.magnitude)

    def _codigos(self, comando: str) -> list[str] | None:
        orden = obd.commands[comando]
        respuesta = self._consultar(orden, forzar=True)
        # python-OBD devuelve una lista vacía también cuando el coche no contesta.
        # Una respuesta de verdad empieza por el modo pedido más 0x40.
        if not any(m.data and m.data[0] == orden.mode + 0x40 for m in respuesta.messages):
            return None
        return list(dict.fromkeys(codigo for codigo, _ in respuesta.value or []))

    def averias(self) -> Averias:
        resultado = Averias(self._codigos("GET_DTC"), self._codigos("GET_CURRENT_DTC"))
        causa = self._consultar(obd.commands["FREEZE_DTC"])
        if causa.is_null() or not causa.value:
            return resultado
        resultado.codigo_congelado = causa.value[0]
        for clave, comando in CONGELADOS.items():
            respuesta = self._consultar(comando, forzar=True)
            if not respuesta.is_null():
                resultado.congelados[clave] = round(float(respuesta.value.magnitude), 2)
        return resultado

    def cerrar(self) -> None:
        if self._con is not None:
            self._con.close()
            self._con = None


class Simulador:
    """Trayecto inventado de 60 s que se repite. El fallo empieza en FALLO y dura hasta FIN."""

    nombre = "Simulador"
    simulada = True
    CICLO, FALLO, FIN = 60, 30, 46
    # En reposo estos sensores no marcan 0 en un coche real, y aquí tampoco.
    REPOSO_PEDAL, REPOSO_MARIPOSA = 15.0, 13.0
    PISADAS = ((0, 0), (4, 0), (7, 35), (14, 30), (16, 0), (20, 0), (24, 45),
               (30, 50), (33, 80), (44, 80), (46, 0), (60, 0))

    def __init__(self, reloj=time.monotonic, espera: float = 0.03, averiado: bool = False):
        self._reloj = reloj
        self._espera = espera
        self._averiado = averiado
        self._inicio = reloj()
        self.disponibles = tuple(s.clave for s in SENSORES)

    def conectar(self) -> None:
        self._inicio = self._reloj()

    def cerrar(self) -> None:
        pass

    def _pisada(self, t: float) -> float:
        for (t0, v0), (t1, v1) in zip(self.PISADAS, self.PISADAS[1:]):
            if t0 <= t <= t1:
                return v0 + (v1 - v0) * (t - t0) / (t1 - t0)
        return 0.0

    def _valores(self) -> dict[str, float]:
        total = self._reloj() - self._inicio
        t = total % self.CICLO
        pisada = self._pisada(t)
        apertura = pedida = pisada * 0.8
        if self.FALLO <= t < self.FIN:
            apertura = max(3.0, 40.0 - (t - self.FALLO) * 25)
            # La centralita sigue pidiendo gas unos segundos y luego se rinde.
            if t > self.FALLO + 5:
                pedida = 3.0
        onda = math.sin(total * 5)
        return {
            "pedal": self.REPOSO_PEDAL + pisada * 0.8,
            "mariposa_pedida": self.REPOSO_MARIPOSA + pedida,
            "mariposa": self.REPOSO_MARIPOSA + apertura + 0.3 * onda,
            "rpm": 800 + apertura * 48 + 12 * onda,
            "velocidad": min(90.0, apertura * 1.6),
            "carga": 20 + apertura,
            "lambda_antes": 0.45 + 0.35 * onda,
            "lambda_despues": 0.65 + 0.02 * onda,
            "ajuste_corto": 2 * onda,
            "ajuste_largo": 3.1,
            "refrigerante": min(88.0, 60 + total / 4),
            "voltaje": 14.1 + 0.05 * onda,
        }

    def leer(self, clave: str) -> float | None:
        time.sleep(self._espera)
        return round(self._valores()[clave], 2)

    def averias(self) -> Averias:
        if not self._averiado and self._reloj() - self._inicio < self.FALLO + 2:
            return Averias([], [])
        return Averias(
            ["P0638"], [], "P0638",
            {"rpm": 2100.0, "velocidad": 54.0, "mariposa": 16.1, "carga": 23.0, "refrigerante": 68.0},
        )
