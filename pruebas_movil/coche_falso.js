const mapa = (base, pids) => {
  const bytes = [0, 0, 0, 0];
  for (const p of pids) bytes[(p - base - 1) >> 3] |= 128 >> ((p - base - 1) & 7);
  return bytes.map((b) => b.toString(16).toUpperCase().padStart(2, "0")).join(" ");
};

export const CAN = {
  "0100": `7E8 06 41 00 ${mapa(0, [1, 2, 4, 5, 6, 7, 12, 13, 17, 20, 21, 32])}\r7E9 06 41 00 ${mapa(0, [1, 13])}`,
  "0120": `7E8 06 41 20 ${mapa(32, [64])}`,
  "0140": `7E8 06 41 40 ${mapa(64, [66, 73, 76])}`,
  "0102": "7E8 04 41 02 06 38", "0104": "7E8 03 41 04 33", "0105": "7E8 03 41 05 80", "0106": "7E8 03 41 06 80",
  "0107": "7E8 03 41 07 84", "010C": "7E8 04 41 0C 0C F2", "010D": "7E9 03 41 0D 63\r7E8 03 41 0D 36", "0111": "7E8 03 41 11 21",
  "0114": "7E8 04 41 14 5A 80", "0115": "7E8 04 41 15 82 FF", "0142": "7E8 04 41 42 37 14", "0149": "7E8 03 41 49 26",
  "014C": "7E8 03 41 4C 21", "03": "7E8 06 43 02 06 38 04 20 AA", "07": "7E8 02 47 00 AA AA AA AA AA",
  "020C00": "7E8 05 42 0C 00 20 D0", "020D00": "7E8 04 42 0D 00 36", "021100": "7E8 04 42 11 00 29",
};

/** Puerto de Web Serial con un ELM327 dentro. Reparte las respuestas en trozos, como el Bluetooth. */
export class PuertoFalso {
  recibidas = [];
  abierto = false;

  constructor({ respuestas = CAN, protocolo = "A6", trozo = 3, mudo = false, contacto = true, retraso = 0 } = {}) {
    Object.assign(this, { respuestas: contacto ? { ...respuestas } : {}, protocolo, trozo, mudo, contacto, retraso });
  }

  async open() {
    if (this.abierto || this.roto) throw new Error("no se puede abrir");
    this.abierto = true;
    let pendiente = "";
    this.readable = new ReadableStream({ start: (c) => { this.salida = c; } });
    this.writable = new WritableStream({
      write: (bytes) => {
        pendiente += new TextDecoder().decode(bytes);
        while (pendiente.includes("\r")) {
          const i = pendiente.indexOf("\r"), orden = pendiente.slice(0, i);
          pendiente = pendiente.slice(i + 1);
          setTimeout(() => this.#contestar(orden), this.retraso);
        }
      },
    });
  }

  #contestar(orden) {
    this.recibidas.push(orden);
    if (this.mudo || !this.abierto) return;
    let r = this.respuestas[orden] ?? (this.contacto ? "NO DATA" : "UNABLE TO CONNECT");
    if (orden === "ATZ") r = "\0ATZ\r\r\rELM327 v1.5";
    else if (orden === "ATDPN") r = this.protocolo;
    else if (orden.startsWith("AT")) r = "OK";
    else if (orden === "0100") r = `SEARCHING...\r${r}`;
    const bytes = new TextEncoder().encode(`${r}\r\r>`);
    for (let i = 0; i < bytes.length; i += this.trozo) this.salida.enqueue(bytes.slice(i, i + this.trozo));
  }

  cortar() {
    this.abierto = false;
    this.salida.error(new Error("Bluetooth desconectado"));
  }

  async close() {
    if (!this.abierto) throw new Error("ya estaba cerrado");
    if (this.readable.locked || this.writable.locked) throw new Error("sigue en uso");
    this.abierto = false;
  }
}
