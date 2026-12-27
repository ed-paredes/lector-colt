import threading
import time
from collections import deque
from pathlib import Path

from .avisos import Detector
from .fuentes import Fuente, SinConexion
from .grabador import Grabador
from .sensores import POR_CLAVE

HISTORIAL_S = 120


class Lector:
    """Lee la fuente en su propio hilo: el adaptador solo admite una consulta a la vez."""

    def __init__(self, fuente: Fuente, carpeta: Path, reintento: float = 5):
        self.fuente = fuente
        self.carpeta = carpeta
        self.reintento = reintento
        self._cerrojo = threading.Lock()
        self._parar = threading.Event()
        self._leer_averias = threading.Event()
        self._hilo = threading.Thread(target=self._bucle, daemon=True)
        self._muestras: deque[dict] = deque()
        self._ultimos: dict[str, float] = {}
        self._numero = 0
        self._conectado = False
        self._mensaje = "Conectando con el coche"
        self._averias: dict | None = None
        self._averias_hora: float | None = None
        self._grabador: Grabador | None = None
        self._ultima_grabacion: str | None = None
        self._error_grabacion: str | None = None
        self._grabar_al_conectar = False

    def arrancar(self) -> None:
        self._hilo.start()

    def parar(self) -> None:
        self._parar.set()
        self._hilo.join(timeout=15)
        self.grabar(False)

    def pedir_averias(self) -> None:
        self._leer_averias.set()

    def grabar(self, activar: bool) -> None:
        with self._cerrojo:
            self._grabar_al_conectar = activar and not self._conectado
            if activar and self._grabador is None and self._conectado:
                self._abrir_grabacion()
            elif not activar and self._grabador is not None:
                self._cerrar_grabacion()

    def _abrir_grabacion(self) -> None:
        self._error_grabacion = None
        try:
            self._grabador = Grabador(self.carpeta, self.fuente.disponibles, self.fuente.simulada)
        except OSError as error:
            self._error_grabacion = f"No puedo crear la grabación: {error}"

    def _cerrar_grabacion(self) -> None:
        self._ultima_grabacion = str(self._grabador.ruta)
        try:
            self._grabador.cerrar()
        except OSError as error:
            self._error_grabacion = f"La grabación puede estar incompleta: {error}"
        self._grabador = None

    def _bucle(self) -> None:
        while not self._parar.is_set():
            try:
                self.fuente.conectar()
                self._sesion()
            except SinConexion as error:
                mensaje = str(error)
            except Exception as error:  # una respuesta rara del coche no debe matar el hilo
                mensaje = f"Error al leer: {error}"
            else:
                break
            with self._cerrojo:
                self._conectado = False
                self._mensaje = mensaje
                # Se sigue grabando al reconectar, en otro archivo.
                if self._grabador is not None:
                    self._cerrar_grabacion()
                    self._grabar_al_conectar = True
            self._parar.wait(self.reintento)
        self.fuente.cerrar()

    def _sesion(self) -> None:
        detector = Detector()
        rapidos = [c for c in self.fuente.disponibles if POR_CLAVE[c].rapido]
        lentos = [c for c in self.fuente.disponibles if not POR_CLAVE[c].rapido]
        with self._cerrojo:
            self._conectado = True
            self._mensaje = "Leyendo"
            self._ultimos = {}
            if self._grabar_al_conectar:
                self._abrir_grabacion()
                self._grabar_al_conectar = False
        self._leer_averias.set()

        vuelta = 0
        while not self._parar.is_set():
            if self._leer_averias.is_set():
                self._leer_averias.clear()
                averias = self.fuente.averias().como_dict()
                with self._cerrojo:
                    self._averias, self._averias_hora = averias, time.time()

            claves = rapidos + ([lentos[vuelta % len(lentos)]] if lentos else [])
            if not claves:
                raise SinConexion("El coche no ofrece ninguno de los sensores que necesito.")
            vuelta += 1
            valores = {clave: self.fuente.leer(clave) for clave in claves}
            t = time.monotonic()
            self._guardar(t, valores, detector.revisar(t, valores))

    def _guardar(self, t: float, valores: dict, aviso: str | None) -> None:
        with self._cerrojo:
            self._numero += 1
            self._ultimos.update(valores)
            self._muestras.append({"n": self._numero, "t": t, "v": valores, "aviso": aviso})
            while self._muestras[0]["t"] < t - HISTORIAL_S:
                self._muestras.popleft()
            if self._grabador is not None:
                try:
                    self._grabador.escribir(t, valores, aviso)
                except OSError as error:
                    self._cerrar_grabacion()
                    self._error_grabacion = f"He dejado de grabar: {error}"

    def estado(self, desde: int = 0) -> dict:
        with self._cerrojo:
            grabador = self._grabador
            return {
                "conectado": self._conectado,
                "mensaje": self._mensaje,
                "fuente": self.fuente.nombre,
                "simulada": self.fuente.simulada,
                "disponibles": list(self.fuente.disponibles) if self._conectado else [],
                "ultimos": dict(self._ultimos),
                "muestras": [m for m in self._muestras if m["n"] > desde],
                "averias": self._averias,
                "averias_hora": self._averias_hora,
                "leyendo_averias": self._leer_averias.is_set(),
                "grabacion": {
                    "activa": grabador is not None,
                    "en_espera": self._grabar_al_conectar,
                    "ruta": str(grabador.ruta) if grabador else self._ultima_grabacion,
                    "filas": grabador.filas if grabador else 0,
                    "error": self._error_grabacion,
                },
            }
