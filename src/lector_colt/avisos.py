PEDAL = "El pedal sube y la mariposa casi no abre"
ORDEN = "La mariposa no llega a donde le pide la centralita"


class Detector:
    """Avisa cuando el pedal, la orden y la mariposa no cuadran durante un rato.

    Cada sensor marca un valor distinto en reposo, así que se compara cuánto sube
    cada uno desde su mínimo. Los umbrales son orientativos: hay que ajustarlos con
    una grabación del coche funcionando bien.
    """

    PEDAL_MINIMO = 20
    RESPUESTA_MINIMA = 0.2
    DESVIO_ORDEN = 15
    DURACION = 1.0
    HUECO_MAXIMO = 3.0
    RPM_EN_MARCHA = 400

    def __init__(self):
        self._reposo: dict[str, float] = {}
        self._desde: dict[str, float] = {}
        self._ultimo: float | None = None

    def _subida(self, muestra: dict, clave: str) -> float | None:
        valor = muestra.get(clave)
        if valor is None:
            return None
        self._reposo[clave] = min(valor, self._reposo.get(clave, valor))
        return valor - self._reposo[clave]

    def revisar(self, t: float, muestra: dict) -> str | None:
        if self._ultimo is not None and t - self._ultimo > self.HUECO_MAXIMO:
            self._desde.clear()
        self._ultimo = t

        pedal = self._subida(muestra, "pedal")
        pedida = self._subida(muestra, "mariposa_pedida")
        mariposa = self._subida(muestra, "mariposa")
        rpm = muestra.get("rpm")
        # Con el motor parado muchos coches no mueven la mariposa.
        en_marcha = rpm is None or rpm > self.RPM_EN_MARCHA

        condiciones = {
            ORDEN: None not in (pedida, mariposa) and abs(pedida - mariposa) >= self.DESVIO_ORDEN,
            PEDAL: None not in (pedal, mariposa) and pedal >= self.PEDAL_MINIMO
            and mariposa < pedal * self.RESPUESTA_MINIMA,
        }
        activo = None
        for aviso, cumple in condiciones.items():
            if not (cumple and en_marcha):
                self._desde.pop(aviso, None)
            elif t - self._desde.setdefault(aviso, t) >= self.DURACION and activo is None:
                activo = aviso
        return activo
