import { POR_CLAVE, SENSORES } from "./sensores.js";

export class SinConexion extends Error {}

const PERDIDA = "Se ha perdido la conexión con el adaptador.";
const CONGELADOS = ["rpm", "velocidad", "mariposa", "carga", "refrigerante"];
const hex = (n) => n.toString(16).toUpperCase().padStart(2, "0");

/** Convierte la respuesta del ELM327, con cabeceras, en un mensaje por centralita. */
export function interpretar(texto, protocolo) {
  const can = "6789".includes(protocolo);
  const largoCabecera = !can ? 6 : "68".includes(protocolo) ? 3 : 8;
  const mensajes = [], aMedias = new Map();
  for (const linea of texto.split(/[\r\n]+/)) {
    const limpia = linea.replace(/^.*(\.\.\.|BUS INIT: ?OK)/, "").replace(/\s/g, "");
    if (!/^[0-9A-F]+$/i.test(limpia) || limpia.length <= largoCabecera) continue;
    const origen = limpia.slice(0, largoCabecera);
    const bytes = (limpia.slice(largoCabecera).match(/../g) ?? []).map((b) => parseInt(b, 16));
    if (!can) {
      // El último byte es la suma de comprobación, que el adaptador ya ha revisado.
      mensajes.push({ origen, datos: bytes.slice(0, -1) });
      continue;
    }
    const tipo = bytes[0] >> 4;
    if (tipo === 0) {
      mensajes.push({ origen, datos: bytes.slice(1, 1 + bytes[0]) });
    } else if (tipo === 1) {
      aMedias.set(origen, { origen, largo: ((bytes[0] & 15) << 8) | bytes[1], datos: bytes.slice(2), siguiente: 1 });
    } else if (tipo === 2 && aMedias.has(origen)) {
      const m = aMedias.get(origen);
      // Si se pierde un trozo se descarta el mensaje: mejor sin dato que con uno falso.
      if ((bytes[0] & 15) !== m.siguiente) {
        aMedias.delete(origen);
        continue;
      }
      m.siguiente = (m.siguiente + 1) & 15;
      m.datos.push(...bytes.slice(1));
      if (m.datos.length >= m.largo) {
        mensajes.push({ origen, datos: m.datos.slice(0, m.largo) });
        aMedias.delete(origen);
      }
    }
  }
  return mensajes;
}

export function codigos(datos, can) {
  const pares = can ? datos.slice(2, 2 + datos[1] * 2) : datos.slice(1);
  const lista = [];
  for (let i = 0; i + 1 < pares.length; i += 2) {
    const [a, b] = [pares[i], pares[i + 1]];
    if (a || b) lista.push("PCBU"[a >> 6] + ((a >> 4) & 3) + (a & 15).toString(16).toUpperCase() + hex(b));
  }
  return lista;
}

/** Habla con el coche a través de un ELM327 abierto con Web Serial. Solo manda órdenes de lectura. */
export class FuenteElm {
  simulada = false;
  nombre = "adaptador";
  disponibles = [];
  #puerto; #limites; #lector = null; #escritor = null; #protocolo = ""; #motor = null;
  #recibido = ""; #roto = false; #avisar = () => {};

  constructor(puerto, limites = {}) {
    this.#puerto = puerto;
    this.#limites = { orden: 10000, saludo: 3000, busqueda: 25000, ...limites };
  }

  async conectar() {
    await this.cerrar();
    try {
      await this.#puerto.open({ baudRate: 38400 });
      this.#lector = this.#puerto.readable.getReader();
      this.#escritor = this.#puerto.writable.getWriter();
      this.#recibido = "";
      this.#roto = false;
      this.#recibir(this.#lector);
    } catch {
      await this.cerrar();
      throw new SinConexion("No puedo abrir el adaptador. Comprueba que esté enchufado y que no lo use otra app.");
    }
    try {
      await this.#saludar();
      for (const orden of ["ATE0", "ATL0", "ATH1", "ATSP0"]) await this.#enviar(orden, this.#limites.orden, /OK|\?/);
    } catch {
      await this.cerrar();
      throw new SinConexion("El aparato no responde como un adaptador ELM327. Desenchúfalo, vuelve a enchufarlo y prueba otra vez.");
    }

    // El protocolo solo se sabe después de la primera respuesta del coche.
    const primera = await this.#enviar("0100", this.#limites.busqueda);
    this.#protocolo = (await this.#enviar("ATDPN")).trim().slice(-1).toUpperCase();
    const centralitas = interpretar(primera, this.#protocolo).filter((m) => m.datos[0] === 0x41 && m.datos[1] === 0);
    if (!centralitas.length) {
      await this.cerrar();
      throw new SinConexion("El adaptador funciona, pero el coche no contesta. Da el contacto.");
    }
    const cuantos = (m) => m.datos.slice(2, 6).reduce((n, b) => n + b.toString(2).replaceAll("0", "").length, 0);
    // 7E8 es siempre la del motor. En otros protocolos, la que más sensores ofrece.
    this.#motor = (centralitas.find((m) => m.origen === "7E8")
      ?? centralitas.reduce((a, b) => (cuantos(b) > cuantos(a) ? b : a))).origen;

    const ofrece = new Set();
    for (let base = 0; base <= 0x40; base += 0x20) {
      const mapa = await this.#dato([1, base], 4);
      if (!mapa) break;
      mapa.forEach((b, i) => { for (let k = 0; k < 8; k++) if (b & (128 >> k)) ofrece.add(base + i * 8 + k + 1); });
      if (!ofrece.has(base + 0x20)) break;
    }
    this.disponibles = SENSORES.filter((s) => ofrece.has(s.pid)).map((s) => s.clave);
  }

  async #saludar() {
    // Si el adaptador estaba a medias de otra orden, se traga el primer saludo.
    for (let intento = 0; intento < 3; intento++) {
      await this.#escribir("ATZ");
      if (await this.#respuesta(this.#limites.saludo, /ELM|OBD|v\d/i)) return;
    }
    throw new SinConexion(PERDIDA);
  }

  async #enviar(orden, limite = this.#limites.orden, esperado = null) {
    try {
      await this.#escribir(orden);
      const texto = await this.#respuesta(limite, esperado);
      if (texto !== null) return texto;
    } catch { /* el aviso es el mismo que si no contesta */ }
    // Una respuesta que llegara tarde se confundiría con la siguiente, así que se cierra.
    await this.cerrar();
    throw new SinConexion(PERDIDA);
  }

  async #escribir(orden) {
    if (!this.#escritor || this.#roto) throw new SinConexion(PERDIDA);
    let reloj;
    const agotado = new Promise((_, fallar) => { reloj = setTimeout(() => fallar(new SinConexion(PERDIDA)), this.#limites.orden); });
    try {
      await Promise.race([this.#escritor.write(new TextEncoder().encode(`${orden}\r`)), agotado]);
    } finally {
      clearTimeout(reloj);
    }
  }

  async #recibir(lector) {
    const texto = new TextDecoder("latin1");
    try {
      while (true) {
        const { value, done } = await lector.read();
        if (done) break;
        if (lector !== this.#lector) return;
        this.#recibido += texto.decode(value, { stream: true }).replaceAll("\0", "");
        this.#avisar();
      }
    } catch { /* cortado: se trata igual que el final */ }
    if (lector !== this.#lector) return;
    this.#roto = true;
    this.#avisar();
  }

  /** Devuelve lo recibido hasta el siguiente ">", o null si no llega a tiempo. Salta lo que no encaje con lo esperado. */
  async #respuesta(limite, esperado) {
    const fin = Date.now() + limite;
    while (true) {
      const corte = this.#recibido.indexOf(">");
      if (corte >= 0) {
        const texto = this.#recibido.slice(0, corte);
        this.#recibido = this.#recibido.slice(corte + 1);
        if (!esperado || esperado.test(texto)) return texto;
        continue;
      }
      if (this.#roto || !this.#lector) throw new SinConexion(PERDIDA);
      const queda = fin - Date.now();
      if (queda <= 0) return null;
      await new Promise((seguir) => {
        const reloj = setTimeout(seguir, queda);
        this.#avisar = () => { clearTimeout(reloj); seguir(); };
      });
    }
  }

  async #pedir(bytes) {
    const mensajes = interpretar(await this.#enviar(bytes.map(hex).join("")), this.#protocolo);
    return mensajes.filter((m) => m.datos[0] === bytes[0] + 0x40);
  }

  async #dato(bytes, largo) {
    const eco = bytes.slice(1);
    const mensaje = (await this.#pedir(bytes))
      .find((m) => m.origen === this.#motor && eco.every((b, i) => m.datos[i + 1] === b));
    const datos = mensaje?.datos.slice(bytes.length, bytes.length + largo);
    return datos?.length === largo ? datos : null;
  }

  async leer(clave) {
    const sensor = POR_CLAVE[clave];
    const datos = await this.#dato([1, sensor.pid], sensor.bytes);
    return datos && Math.round(sensor.valor(datos) * 100) / 100;
  }

  async #codigos(modo) {
    const mensajes = await this.#pedir([modo]);
    if (!mensajes.length) return null;
    const can = "6789".includes(this.#protocolo);
    return [...new Set(mensajes.flatMap((m) => codigos(m.datos, can)))];
  }

  /** Una lista a null significa que el coche no contestó, no que esté sin averías. */
  async averias() {
    const resultado = { guardadas: await this.#codigos(3), pendientes: await this.#codigos(7), codigo_congelado: null, congelados: {} };
    const causa = await this.#dato([1, 2], 2);
    resultado.codigo_congelado = causa ? codigos([0, ...causa], false)[0] ?? null : null;
    if (!resultado.codigo_congelado) return resultado;
    for (const clave of CONGELADOS) {
      const sensor = POR_CLAVE[clave];
      const datos = await this.#dato([2, sensor.pid, 0], sensor.bytes);
      if (datos) resultado.congelados[clave] = Math.round(sensor.valor(datos) * 100) / 100;
    }
    return resultado;
  }

  async cerrar() {
    const lector = this.#lector, escritor = this.#escritor;
    this.#lector = this.#escritor = null;
    this.#avisar();
    if (lector) {
      await lector.cancel().catch(() => {});
      lector.releaseLock();
    }
    escritor?.releaseLock();
    await this.#puerto.close().catch(() => {});
  }
}
