import { POR_CLAVE } from "./sensores.js";

const dos = (n) => String(n).padStart(2, "0");
const dia = (f) => [f.getFullYear(), dos(f.getMonth() + 1), dos(f.getDate())];
const hora = (f) => [dos(f.getHours()), dos(f.getMinutes()), dos(f.getSeconds())];
const numero = (v) => (v == null ? "" : v.toFixed(2).replace(".", ","));

/** CSV con punto y coma y coma decimal, que es lo que abre Excel en español. */
export class Grabacion {
  filas = 0;
  #almacen; #claves; #inicio = null; #cola = Promise.resolve(); #id;

  constructor(almacen, claves, simulada, ahora = new Date()) {
    this.#almacen = almacen;
    this.#claves = claves;
    this.nombre = `${simulada ? "simulado" : "trayecto"}-${dia(ahora).join("")}-${hora(ahora).join("")}.csv`;
  }

  async abrir() {
    this.#id = await this.#almacen.crear(this.nombre);
    const titulos = this.#claves.map((c) => `${POR_CLAVE[c].etiqueta} (${POR_CLAVE[c].unidad})`);
    // La marca inicial hace que Excel lea bien los acentos.
    await this.#almacen.anadir(this.#id, "\ufeff" + ["fecha_hora", "segundo", ...titulos, "aviso"].join(";") + "\r\n", 0);
  }

  /** Cada fila se guarda al momento: Android puede cerrar la pestaña sin avisar. */
  escribir(t, muestra, aviso, ahora = new Date()) {
    this.#inicio ??= t;
    const fecha = `${dia(ahora).join("-")} ${hora(ahora).join(":")}.${String(ahora.getMilliseconds()).padStart(3, "0")}`;
    const fila = [fecha, numero(t - this.#inicio), ...this.#claves.map((c) => numero(muestra[c])), aviso ?? ""].join(";") + "\r\n";
    this.#cola = this.#cola.then(() => this.#almacen.anadir(this.#id, fila, 1)).then(() => { this.filas += 1; });
    return this.#cola;
  }

  cerrar() { return this.#cola; }
}
