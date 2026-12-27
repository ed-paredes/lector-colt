from dataclasses import asdict, dataclass, field

from obd.codes import DTC

DESCRIPCIONES = {
    "P0101": "Caudalímetro: señal fuera de rango",
    "P0113": "Temperatura del aire de admisión: señal alta",
    "P0120": "Sensor de posición de la mariposa o el pedal A: fallo del circuito",
    "P0121": "Sensor de posición de la mariposa o el pedal A: señal fuera de rango",
    "P0122": "Sensor de posición de la mariposa o el pedal A: señal baja",
    "P0123": "Sensor de posición de la mariposa o el pedal A: señal alta",
    "P0130": "Sonda lambda antes del catalizador: fallo del circuito",
    "P0133": "Sonda lambda antes del catalizador: respuesta lenta",
    "P0135": "Sonda lambda antes del catalizador: fallo del calentador",
    "P0136": "Sonda lambda después del catalizador: fallo del circuito",
    "P0141": "Sonda lambda después del catalizador: fallo del calentador",
    "P0171": "Mezcla pobre (banco 1)",
    "P0172": "Mezcla rica (banco 1)",
    "P0220": "Sensor de posición de la mariposa o el pedal B: fallo del circuito",
    "P0300": "Fallos de encendido en varios cilindros",
    "P0301": "Fallos de encendido en el cilindro 1",
    "P0302": "Fallos de encendido en el cilindro 2",
    "P0303": "Fallos de encendido en el cilindro 3",
    "P0304": "Fallos de encendido en el cilindro 4",
    "P0420": "Rendimiento del catalizador por debajo del límite (banco 1)",
    "P0505": "Control del ralentí: fallo",
    "P0562": "Voltaje del sistema bajo",
    "P0606": "Fallo del procesador de la centralita",
    "P0638": "Control de la mariposa: fuera de rango",
    "P2100": "Motor de la mariposa: circuito abierto",
    "P2101": "Motor de la mariposa: fuera de rango",
    "P2111": "Mariposa atascada abierta",
    "P2112": "Mariposa atascada cerrada",
    "P2122": "Sensor del pedal D: señal baja",
    "P2123": "Sensor del pedal D: señal alta",
    "P2127": "Sensor del pedal E: señal baja",
    "P2128": "Sensor del pedal E: señal alta",
    "P2135": "Sensores de la mariposa o el pedal A y B: no coinciden",
    "P2138": "Sensores del pedal D y E: no coinciden",
}


def describir(codigo: str) -> str:
    if codigo in DESCRIPCIONES:
        return DESCRIPCIONES[codigo]
    # Los códigos de fabricante (P1xxx) significan cosas distintas en cada marca.
    if codigo[1:2] == "1":
        return "Código propio del fabricante: búscalo para Mitsubishi"
    return DTC.get(codigo) or "Sin descripción"


@dataclass
class Averias:
    """Un campo a None significa que el coche no contestó, no que esté sin averías."""

    guardadas: list[str] | None = None
    pendientes: list[str] | None = None
    codigo_congelado: str | None = None
    congelados: dict[str, float] = field(default_factory=dict)

    def como_dict(self) -> dict:
        datos = asdict(self)
        for lista in ("guardadas", "pendientes"):
            codigos = datos[lista]
            if codigos is not None:
                datos[lista] = [{"codigo": c, "texto": describir(c)} for c in codigos]
        return datos
