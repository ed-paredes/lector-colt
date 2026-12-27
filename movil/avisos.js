export const PEDAL = "El pedal sube y la mariposa casi no abre";
export const ORDEN = "La mariposa no llega a donde le pide la centralita";

const PEDAL_MINIMO = 20, RESPUESTA_MINIMA = 0.2, DESVIO_ORDEN = 15;
const DURACION = 1, HUECO_MAXIMO = 3, RPM_EN_MARCHA = 400;

/**
 * Avisa cuando el pedal, la orden y la mariposa no cuadran durante un rato.
 *
 * Cada sensor marca un valor distinto en reposo, así que se compara cuánto sube
 * cada uno desde su mínimo. Los umbrales son orientativos y son los mismos que en
 * src/lector_colt/avisos.py: si cambias unos, cambia los otros.
 */
export class Detector {
  #reposo = {};
  #desde = new Map();
  #ultimo = null;

  #subida(muestra, clave) {
    const valor = muestra[clave];
    if (valor == null) return null;
    this.#reposo[clave] = Math.min(valor, this.#reposo[clave] ?? valor);
    return valor - this.#reposo[clave];
  }

  revisar(t, muestra) {
    if (this.#ultimo !== null && t - this.#ultimo > HUECO_MAXIMO) this.#desde.clear();
    this.#ultimo = t;

    const pedal = this.#subida(muestra, "pedal");
    const pedida = this.#subida(muestra, "mariposa_pedida");
    const mariposa = this.#subida(muestra, "mariposa");
    // Con el motor parado muchos coches no mueven la mariposa.
    const enMarcha = muestra.rpm == null || muestra.rpm > RPM_EN_MARCHA;

    const condiciones = [
      [ORDEN, pedida !== null && mariposa !== null && Math.abs(pedida - mariposa) >= DESVIO_ORDEN],
      [PEDAL, pedal !== null && mariposa !== null && pedal >= PEDAL_MINIMO && mariposa < pedal * RESPUESTA_MINIMA],
    ];
    let activo = null;
    for (const [aviso, cumple] of condiciones) {
      if (!cumple || !enMarcha) {
        this.#desde.delete(aviso);
        continue;
      }
      if (!this.#desde.has(aviso)) this.#desde.set(aviso, t);
      if (t - this.#desde.get(aviso) >= DURACION) activo ??= aviso;
    }
    return activo;
  }
}
