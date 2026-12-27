import { describir } from "./averias.js";
import { Almacen } from "./almacen.js";
import { FuenteElm } from "./elm.js";
import { Grabacion } from "./grabacion.js";
import { Lector } from "./lector.js";
import { SENSORES } from "./sensores.js";
import { Simulador } from "./simulador.js";

const SERIES = [
  { clave: "pedal", nombre: "Pedal", trazo: "" },
  { clave: "mariposa", nombre: "Mariposa", trazo: "" },
  { clave: "mariposa_pedida", nombre: "Mariposa pedida", trazo: "5 4", color: "pedida" },
];
const VENTANA = 60, MARGEN = { izq: 40, der: 12, arr: 10, aba: 24 };
const $ = (id) => document.getElementById(id);
const nodo = (tipo, texto) => { const e = document.createElement(tipo); if (texto !== undefined) e.textContent = texto; return e; };
const svg = (tipo, atributos, texto) => {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tipo);
  for (const [k, v] of Object.entries(atributos)) e.setAttribute(k, v);
  if (texto !== undefined) e.textContent = texto;
  return e;
};
const color = (s) => `var(--${s.color ?? s.clave})`;
const numero = (v, d = 1) => v == null ? "sin dato" : v.toLocaleString("es-ES", { maximumFractionDigits: d });
const DECIMALES = { rpm: 0, velocidad: 0, refrigerante: 0, lambda_antes: 2, lambda_despues: 2 };

let lector = null, vistas = [], pausada = false, elegida = null, disponibles = [], firmaAverias = "";
let almacen = null, pantalla = null, pintura = 0, terminando = false;

for (const s of SERIES) {
  const item = nodo("span"), marca = svg("svg", { viewBox: "0 0 28 10", "aria-hidden": "true" });
  marca.append(svg("line", { x1: 0, x2: 28, y1: 5, y2: 5, "stroke-width": 2.5, "stroke-dasharray": s.trazo, style: `stroke:${color(s)}` }));
  item.append(marca, s.nombre);
  item.id = `leyenda-${s.clave}`;
  $("leyenda").append(item);
}
const cabeza = nodo("tr");
for (const t of ["Hace (s)", ...SERIES.map((s) => `${s.nombre} (%)`)]) { const c = nodo("th", t); c.scope = "col"; cabeza.append(c); }
$("t-cabeza").append(cabeza);

function medidas() {
  const { width, height } = $("grafica").getBoundingClientRect();
  const fin = vistas.length ? vistas.at(-1).t : 0;
  return {
    width, height, fin,
    x: (t) => MARGEN.izq + (1 - (fin - t) / VENTANA) * (width - MARGEN.izq - MARGEN.der),
    y: (v) => MARGEN.arr + (1 - v / 100) * (height - MARGEN.arr - MARGEN.aba),
  };
}

function dibujar() {
  const g = $("grafica"), m = medidas();
  if (!m.width) return;
  g.setAttribute("viewBox", `0 0 ${m.width} ${m.height}`);
  g.replaceChildren();
  for (const v of [0, 25, 50, 75, 100]) {
    g.append(svg("line", { x1: MARGEN.izq, x2: m.width - MARGEN.der, y1: m.y(v), y2: m.y(v), style: "stroke:var(--linea)" }));
    g.append(svg("text", { x: MARGEN.izq - 6, y: m.y(v) + 4, "text-anchor": "end" }, `${v} %`));
  }
  for (const s of [60, 40, 20, 0]) {
    g.append(svg("text", { x: m.x(m.fin - s), y: m.height - 6, "text-anchor": s ? "middle" : "end" }, s ? `-${s} s` : "ahora"));
  }
  for (const s of SERIES) {
    let trazado = "", previo = null;
    for (const p of vistas) {
      const v = p.v[s.clave];
      if (v == null) { previo = null; continue; }
      // Un hueco sin lecturas se deja en blanco, no se une con una recta.
      trazado += `${previo === null || p.t - previo > 3 ? "M" : "L"}${m.x(p.t).toFixed(1)} ${m.y(v).toFixed(1)}`;
      previo = p.t;
    }
    if (trazado) g.append(svg("path", { d: trazado, fill: "none", "stroke-width": 2, "stroke-dasharray": s.trazo, "stroke-linejoin": "round", style: `stroke:${color(s)}` }));
  }
  const detalle = $("detalle"), punto = vistas.find((p) => p.n === elegida);
  detalle.hidden = !punto;
  if (!punto) return;
  const x = m.x(punto.t);
  g.append(svg("line", { x1: x, x2: x, y1: MARGEN.arr, y2: m.height - MARGEN.aba, style: "stroke:var(--suave)" }));
  detalle.replaceChildren(nodo("div", `Hace ${numero(m.fin - punto.t)} s`));
  for (const s of SERIES) {
    if (!disponibles.includes(s.clave)) continue;
    const v = punto.v[s.clave];
    detalle.append(nodo("div", `${s.nombre}: ${numero(v)}${v == null ? "" : " %"}`));
    if (v != null) g.append(svg("circle", { cx: x, cy: m.y(v), r: 4, "stroke-width": 2, style: `fill:${color(s)};stroke:var(--panel)` }));
  }
  const ancho = detalle.offsetWidth;
  detalle.style.left = `${x + 12 + ancho > m.width ? Math.max(0, x - 12 - ancho) : x + 12}px`;
}

function tabla() {
  $("t-cuerpo").replaceChildren(...vistas.slice(-20).reverse().map((p) => {
    const fila = nodo("tr");
    fila.append(nodo("td", numero(vistas.at(-1).t - p.t)), ...SERIES.map((s) => nodo("td", numero(p.v[s.clave]))));
    return fila;
  }));
}

function actualizarVista() {
  if (!pausada && lector) {
    const muestras = lector.estado.muestras;
    const fin = muestras.length ? muestras.at(-1).t : 0;
    vistas = muestras.filter((p) => p.t >= fin - VENTANA);
  }
  dibujar();
  tabla();
}

function pintarAverias(a, hora, leyendo) {
  const firma = JSON.stringify([a, hora, leyendo]);
  if (firma === firmaAverias) return;
  firmaAverias = firma;
  $("releer").textContent = leyendo ? "Leyendo averías" : "Leer averías";
  if (!a) return;
  const caja = $("averias");
  caja.replaceChildren();
  for (const [titulo, codigos] of [["Guardadas", a.guardadas], ["Pendientes", a.pendientes]]) {
    if (codigos === null) { caja.append(nodo("p", `${titulo}: el coche no ha contestado`)); continue; }
    if (!codigos.length) { caja.append(nodo("p", `${titulo}: ninguna`)); continue; }
    const lista = nodo("ul");
    for (const c of codigos) { const li = nodo("li"); li.append(nodo("code", c), describir(c)); lista.append(li); }
    caja.append(nodo("p", `${titulo}:`), lista);
  }
  const congelados = SENSORES.filter((s) => a.congelados[s.clave] != null)
    .map((s) => `${s.etiqueta.toLowerCase()} ${numero(a.congelados[s.clave], DECIMALES[s.clave] ?? 1)} ${s.unidad}`);
  if (congelados.length) caja.append(nodo("p", `Al saltar ${a.codigo_congelado}: ${congelados.join(", ")}`));
  const leido = nodo("p", `Leídas a las ${hora.toLocaleTimeString("es-ES")}`);
  leido.className = "suave";
  caja.append(leido);
}

function escribir(id, texto) { if ($(id).textContent !== texto) $(id).textContent = texto; }

function pintar() {
  pintura = 0;
  if (!lector || terminando) return;
  const e = lector.estado, grabando = Boolean(e.grabacion || e.enEspera);
  if (e.disponibles.length) disponibles = e.disponibles;
  escribir("conexion", !e.conectado ? e.mensaje : lector.fuente.simulada ? "Leyendo del simulador" : "Leyendo del coche");
  $("simulado").hidden = !lector.fuente.simulada;
  $("lecturas").hidden = !e.muestras.length && !e.conectado;

  escribir("grabar", grabando ? "Parar grabación" : "Grabar");
  escribir("grabando", e.grabacion ? `Grabando ${e.grabacion.nombre}` : e.enEspera ? "Empezará a grabar al conectar." : "");
  $("grabando").hidden = !grabando;
  if (e.error) avisarProblema(e.error);

  for (const s of SERIES) $(`leyenda-${s.clave}`).hidden = !disponibles.includes(s.clave);
  const comparables = disponibles.includes("mariposa") && (disponibles.includes("pedal") || disponibles.includes("mariposa_pedida"));
  const hayDatos = e.conectado && e.muestras.length > 0, aviso = e.muestras.at(-1)?.aviso;
  $("aviso").className = !hayDatos ? "" : aviso || !comparables ? "mal" : "bien";
  escribir("aviso", !hayDatos ? "" : !comparables ? "Este coche no da los datos para comparar el pedal con la mariposa."
    : aviso ? `Aviso: ${aviso.charAt(0).toLowerCase()}${aviso.slice(1)}` : "Sin avisos ahora mismo");

  $("sensores").replaceChildren(...SENSORES.filter((s) => disponibles.includes(s.clave)).map((s) => {
    const caja = nodo("div"), v = e.ultimos[s.clave];
    caja.append(nodo("dt", s.etiqueta), nodo("dd", !e.conectado || v == null ? "sin dato" : `${numero(v, DECIMALES[s.clave] ?? 1)} ${s.unidad}`));
    return caja;
  }));
  const faltan = SENSORES.filter((s) => !disponibles.includes(s.clave)).map((s) => s.etiqueta.toLowerCase());
  escribir("faltan", disponibles.length && faltan.length ? `Tu coche no ofrece: ${faltan.join(", ")}.` : "");
  pintarAverias(e.averias, e.averiasHora, e.leyendoAverias);
  $("releer").disabled = !e.conectado || e.leyendoAverias;
  actualizarVista();
}

const repintar = () => { pintura ||= requestAnimationFrame(pintar); };

function avisarProblema(texto) {
  escribir("problema", texto);
  $("problema").hidden = !texto;
}

async function mantenerPantalla() {
  if (!lector || document.hidden || (pantalla && !pantalla.released)) return;
  // Con poca batería Android lo niega. La lectura funciona igual.
  try { pantalla = await navigator.wakeLock?.request("screen"); } catch { pantalla = null; }
}

function empezar(fuente) {
  avisarProblema("");
  vistas = []; disponibles = []; elegida = null; pausada = false; firmaAverias = "";
  escribir("pausa", "Pausar gráfica");
  $("averias").replaceChildren(nodo("p", "Todavía no se han leído."));
  lector = new Lector(fuente, {
    alCambiar: repintar,
    crearGrabacion: (f) => {
      if (!almacen) throw new Error("este navegador no deja guardar datos");
      return new Grabacion(almacen, f.disponibles, f.simulada);
    },
  });
  $("inicio").hidden = true;
  $("mandos").hidden = false;
  $("lecturas").hidden = true;
  lector.arrancar();
  pintar();
  mantenerPantalla();
}

async function terminar() {
  if (!lector || terminando) return;
  terminando = true;
  $("desconectar").disabled = true;
  escribir("conexion", "Desconectando");
  await lector.parar();
  lector = null;
  await pantalla?.release().catch(() => {});
  pantalla = null;
  for (const id of ["mandos", "lecturas", "simulado", "grabando"]) $(id).hidden = true;
  $("inicio").hidden = false;
  $("desconectar").disabled = false;
  escribir("conexion", "Sin conectar");
  terminando = false;
  await listarGrabaciones();
}

async function listarGrabaciones() {
  if (!almacen) return;
  const actual = lector?.estado.grabacion?.nombre;
  const fichas = (await almacen.listar()).filter((f) => f.nombre !== actual);
  if (!fichas.length) {
    $("grabaciones").replaceChildren(nodo("li", "Todavía no hay ninguna."));
    return;
  }
  $("grabaciones").replaceChildren(...fichas.map((ficha) => {
    const li = nodo("li"), texto = nodo("span", `${ficha.nombre} (${ficha.filas} lecturas)`), botones = nodo("div");
    texto.className = "nombre";
    botones.className = "acciones";
    const boton = (nombre, accion) => {
      const b = nodo("button", nombre);
      b.type = "button";
      b.setAttribute("aria-label", `${nombre} ${ficha.nombre}`);
      b.onclick = () => accion().catch((error) => avisarProblema(`No he podido completar la acción: ${error.message}`));
      botones.append(b);
    };
    const archivo = async () => new File([await almacen.leer(ficha.id)], ficha.nombre, { type: "text/csv" });
    boton("Descargar", async () => {
      const enlace = nodo("a"), url = URL.createObjectURL(await archivo());
      enlace.href = url;
      enlace.download = ficha.nombre;
      enlace.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
    if (navigator.canShare?.({ files: [new File([""], "a.csv", { type: "text/csv" })] })) {
      boton("Compartir", async () => {
        try { await navigator.share({ files: [await archivo()] }); } catch (error) { if (error.name !== "AbortError") throw error; }
      });
    }
    boton("Borrar", async () => {
      if (!confirm(`¿Borrar ${ficha.nombre}? No se puede recuperar.`)) return;
      await almacen.borrar(ficha.id);
      await listarGrabaciones();
    });
    li.append(texto, botones);
    return li;
  }));
}

$("conectar").onclick = async () => {
  let puerto;
  try {
    puerto = await navigator.serial.requestPort();
  } catch (error) {
    if (error.name !== "NotFoundError") avisarProblema(`Chrome no deja usar el Bluetooth: ${error.message}`);
    else avisarProblema("No has elegido ningún adaptador. Si no salía en la lista, emparéjalo antes en los ajustes de Bluetooth.");
    return;
  }
  empezar(new FuenteElm(puerto));
};
$("simular").onclick = () => empezar(new Simulador());
$("desconectar").onclick = terminar;
$("releer").onclick = () => lector?.pedirAverias();
$("grabar").onclick = async () => {
  if (!lector) return;
  avisarProblema("");
  const activar = !(lector.estado.grabacion || lector.estado.enEspera);
  // Sin este permiso Chrome puede borrar las grabaciones cuando falta espacio.
  if (activar) navigator.storage?.persist?.().catch(() => {});
  $("grabar").disabled = true;
  await lector.grabar(activar);
  $("grabar").disabled = false;
  await listarGrabaciones();
};
$("pausa").onclick = () => { pausada = !pausada; escribir("pausa", pausada ? "Seguir en directo" : "Pausar gráfica"); actualizarVista(); };
$("grafica").onpointerdown = $("grafica").onpointermove = (ev) => {
  if (!vistas.length) return;
  const x = ev.clientX - $("grafica").getBoundingClientRect().left, m = medidas();
  elegida = vistas.reduce((a, b) => Math.abs(m.x(b.t) - x) < Math.abs(m.x(a.t) - x) ? b : a).n;
  dibujar();
};
$("grafica").onpointerleave = $("grafica").onblur = () => { elegida = null; dibujar(); };
$("grafica").onkeydown = (ev) => {
  const paso = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
  if (!paso || !vistas.length) return;
  ev.preventDefault();
  const i = vistas.findIndex((p) => p.n === elegida);
  elegida = vistas[i < 0 ? vistas.length - 1 : Math.min(vistas.length - 1, Math.max(0, i + paso))].n;
  dibujar();
};
addEventListener("resize", dibujar);
document.addEventListener("visibilitychange", mantenerPantalla);
addEventListener("beforeunload", (ev) => { if (lector?.estado.grabacion) ev.preventDefault(); });

if (!isSecureContext || !navigator.serial) {
  $("conectar").disabled = true;
  avisarProblema(isSecureContext
    ? "Este navegador no puede conectar con el adaptador. Abre la página en Chrome 138 o posterior. El simulador sí funciona."
    : "Para conectar con el adaptador, la página tiene que abrirse con https. El simulador sí funciona.");
}
Almacen.abrir().then((a) => { almacen = a; return listarGrabaciones(); })
  .catch(() => { $("grabaciones").replaceChildren(nodo("li", "Este navegador no deja guardar grabaciones.")); });
