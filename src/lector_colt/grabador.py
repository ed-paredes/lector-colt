import csv
from datetime import datetime
from pathlib import Path

from .sensores import POR_CLAVE


def _numero(valor) -> str:
    return "" if valor is None else f"{valor:.2f}".replace(".", ",")


class Grabador:
    """Escribe un CSV con punto y coma y coma decimal, que es lo que abre Excel en español."""

    def __init__(self, carpeta: Path, claves: tuple[str, ...], simulada: bool):
        carpeta.mkdir(parents=True, exist_ok=True)
        prefijo = "simulado" if simulada else "trayecto"
        self.ruta = carpeta / f"{prefijo}-{datetime.now():%Y%m%d-%H%M%S-%f}.csv"
        self.claves = claves
        self.filas = 0
        self._inicio: float | None = None
        self._archivo = self.ruta.open("x", newline="", encoding="utf-8-sig")
        self._csv = csv.writer(self._archivo, delimiter=";")
        self._csv.writerow(
            ["fecha_hora", "segundo"]
            + [f"{POR_CLAVE[c].etiqueta} ({POR_CLAVE[c].unidad})" for c in claves]
            + ["aviso"]
        )

    def escribir(self, t: float, muestra: dict, aviso: str | None) -> None:
        if self._inicio is None:
            self._inicio = t
        self._csv.writerow(
            [datetime.now().isoformat(sep=" ", timespec="milliseconds"), _numero(t - self._inicio)]
            + [_numero(muestra.get(c)) for c in self.claves]
            + [aviso or ""]
        )
        # Si se corta la corriente o se cierra el portátil, solo se pierde la última fila.
        self._archivo.flush()
        self.filas += 1

    def cerrar(self) -> None:
        self._archivo.close()
