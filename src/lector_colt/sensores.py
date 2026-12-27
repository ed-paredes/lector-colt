from dataclasses import dataclass


@dataclass(frozen=True)
class Sensor:
    clave: str
    etiqueta: str
    unidad: str
    comando: str
    rapido: bool = False


# El adaptador lee los sensores de uno en uno. Pedal, mariposa pedida y mariposa
# van seguidos para que las tres lecturas que se comparan estén lo más juntas posible.
SENSORES = (
    Sensor("pedal", "Pedal", "%", "ACCELERATOR_POS_D", rapido=True),
    Sensor("mariposa_pedida", "Mariposa pedida", "%", "THROTTLE_ACTUATOR", rapido=True),
    Sensor("mariposa", "Mariposa", "%", "THROTTLE_POS", rapido=True),
    Sensor("rpm", "Revoluciones", "rpm", "RPM", rapido=True),
    Sensor("velocidad", "Velocidad", "km/h", "SPEED"),
    Sensor("carga", "Carga del motor", "%", "ENGINE_LOAD"),
    Sensor("lambda_antes", "Lambda antes del catalizador", "V", "O2_B1S1"),
    Sensor("lambda_despues", "Lambda después del catalizador", "V", "O2_B1S2"),
    Sensor("ajuste_corto", "Ajuste de mezcla corto", "%", "SHORT_FUEL_TRIM_1"),
    Sensor("ajuste_largo", "Ajuste de mezcla largo", "%", "LONG_FUEL_TRIM_1"),
    Sensor("refrigerante", "Refrigerante", "°C", "COOLANT_TEMP"),
    Sensor("voltaje", "Voltaje", "V", "CONTROL_MODULE_VOLTAGE"),
)

POR_CLAVE = {s.clave: s for s in SENSORES}
