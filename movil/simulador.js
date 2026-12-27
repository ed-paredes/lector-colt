import { SENSORES } from "./sensores.js";

const CICLO = 60, FALLO = 30, FIN = 46;
// En reposo estos sensores no marcan 0 en un coche real, y aquí tampoco.
const REPOSO_PEDAL = 15, REPOSO_MARIPOSA = 13;
const PISADAS = [[0, 0], [4, 0], [7, 35], [14, 30], [16, 0], [20, 0], [24, 45], [30, 50], [33, 80], [44, 80], [46, 0], [60, 0]];

function pisadaEn(t) {
  const i = PISADAS.findIndex(([t1], k) => k > 0 && t <= t1);
  const [t0, v0] = PISADAS[i - 1], [t1, v1] = PISADAS[i];
  return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
}

/** El mismo trayecto inventado que en src/lector_colt/fuentes.py: 60 s que se repiten, con fallo del 30 al 46. */
export class Simulador {
  simulada = true;
  nombre = "simulador";
  disponibles = SENSORES.map((s) => s.clave);
  #reloj; #espera; #inicio;

  constructor({ reloj = () => performance.now() / 1000, espera = 30 } = {}) {
    this.#reloj = reloj;
    this.#espera = espera;
    this.#inicio = reloj();
  }

  async conectar() { this.#inicio = this.#reloj(); }
  async cerrar() {}

  valores() {
    const total = this.#reloj() - this.#inicio, t = total % CICLO;
    const pisada = pisadaEn(t);
    let apertura = pisada * 0.8, pedida = apertura;
    if (t >= FALLO && t < FIN) {
      apertura = Math.max(3, 40 - (t - FALLO) * 25);
      // La centralita sigue pidiendo gas unos segundos y luego se rinde.
      if (t > FALLO + 5) pedida = 3;
    }
    const onda = Math.sin(total * 5);
    return {
      pedal: REPOSO_PEDAL + pisada * 0.8,
      mariposa_pedida: REPOSO_MARIPOSA + pedida,
      mariposa: REPOSO_MARIPOSA + apertura + 0.3 * onda,
      rpm: 800 + apertura * 48 + 12 * onda,
      velocidad: Math.min(90, apertura * 1.6),
      carga: 20 + apertura,
      lambda_antes: 0.45 + 0.35 * onda,
      lambda_despues: 0.65 + 0.02 * onda,
      ajuste_corto: 2 * onda,
      ajuste_largo: 3.1,
      refrigerante: Math.min(88, 60 + total / 4),
      voltaje: 14.1 + 0.05 * onda,
    };
  }

  async leer(clave) {
    await new Promise((seguir) => setTimeout(seguir, this.#espera));
    return Math.round(this.valores()[clave] * 100) / 100;
  }

  async averias() {
    if (this.#reloj() - this.#inicio < FALLO + 2) return { guardadas: [], pendientes: [], codigo_congelado: null, congelados: {} };
    return {
      guardadas: ["P0638"], pendientes: [], codigo_congelado: "P0638",
      congelados: { rpm: 2100, velocidad: 54, mariposa: 16.1, carga: 23, refrigerante: 68 },
    };
  }
}
