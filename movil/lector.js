import { Detector } from "./avisos.js";
import { SinConexion } from "./elm.js";
import { POR_CLAVE } from "./sensores.js";

const HISTORIAL_S = 120;

export class Lector {
  estado = {
    conectado: false, mensaje: "Conectando con el coche", muestras: [], ultimos: {}, disponibles: [],
    averias: null, averiasHora: null, leyendoAverias: false, grabacion: null, enEspera: false, error: null,
  };
  #crearGrabacion; #alCambiar; #reintento; #parado = false; #despertar = () => {}; #bucle = null; #numero = 0; #abriendo = false;

  constructor(fuente, { crearGrabacion, alCambiar = () => {}, reintento = 5000 }) {
    this.fuente = fuente;
    this.#crearGrabacion = crearGrabacion;
    this.#alCambiar = alCambiar;
    this.#reintento = reintento;
  }

  arrancar() { this.#bucle = this.#leerSiempre(); }

  async parar() {
    this.#parado = true;
    this.#despertar();
    // Cerrar el puerto corta también una lectura que se haya quedado esperando.
    await this.fuente.cerrar();
    await this.#bucle;
    await this.grabar(false);
  }

  pedirAverias() {
    this.estado.leyendoAverias = true;
    this.#alCambiar();
  }

  async grabar(activar) {
    const e = this.estado;
    e.enEspera = activar && !e.conectado;
    if (activar && e.conectado && !e.grabacion && !this.#abriendo) await this.#abrirGrabacion();
    else if (!activar && e.grabacion) await this.#cerrarGrabacion();
    this.#alCambiar();
  }

  async #abrirGrabacion() {
    this.#abriendo = true;
    this.estado.error = null;
    try {
      const grabacion = this.#crearGrabacion(this.fuente);
      await grabacion.abrir();
      this.estado.grabacion = grabacion;
    } catch (error) {
      this.estado.error = `No puedo crear la grabación: ${error.message}`;
    } finally {
      this.#abriendo = false;
    }
  }

  async #cerrarGrabacion() {
    const grabacion = this.estado.grabacion;
    this.estado.grabacion = null;
    await grabacion.cerrar().catch(() => {});
  }

  async #leerSiempre() {
    const e = this.estado;
    while (!this.#parado) {
      try {
        await this.fuente.conectar();
        await this.#sesion();
      } catch (error) {
        e.mensaje = error instanceof SinConexion ? error.message : `Error al leer: ${error.message}`;
      }
      e.conectado = false;
      if (this.#parado) break;
      // Se sigue grabando al reconectar, en otro archivo.
      if (e.grabacion) {
        await this.#cerrarGrabacion();
        e.enEspera = true;
      }
      this.#alCambiar();
      await new Promise((seguir) => { this.#despertar = seguir; setTimeout(seguir, this.#reintento); });
    }
    await this.fuente.cerrar();
  }

  async #sesion() {
    const e = this.estado, detector = new Detector();
    const claves = this.fuente.disponibles;
    const rapidos = claves.filter((c) => POR_CLAVE[c].rapido), lentos = claves.filter((c) => !POR_CLAVE[c].rapido);
    if (!claves.length) throw new SinConexion("El coche no ofrece ninguno de los sensores que necesito.");
    Object.assign(e, { conectado: true, mensaje: "", ultimos: {}, disponibles: claves, leyendoAverias: true });
    if (e.enEspera) {
      e.enEspera = false;
      await this.#abrirGrabacion();
    }

    for (let vuelta = 0; !this.#parado; vuelta++) {
      if (e.leyendoAverias) {
        this.#alCambiar();
        e.averias = await this.fuente.averias();
        e.averiasHora = new Date();
        e.leyendoAverias = false;
      }
      const v = {};
      for (const clave of lentos.length ? [...rapidos, lentos[vuelta % lentos.length]] : rapidos) v[clave] = await this.fuente.leer(clave);
      this.#guardar(performance.now() / 1000, v, detector);
    }
  }

  #guardar(t, v, detector) {
    const e = this.estado, aviso = detector.revisar(t, v), grabacion = e.grabacion;
    Object.assign(e.ultimos, v);
    e.muestras.push({ n: ++this.#numero, t, v, aviso });
    while (e.muestras[0].t < t - HISTORIAL_S) e.muestras.shift();
    grabacion?.escribir(t, v, aviso).catch((error) => {
      if (e.grabacion !== grabacion) return;
      e.grabacion = null;
      e.error = `He dejado de grabar: ${error.message}`;
      this.#alCambiar();
    });
    this.#alCambiar();
  }
}
