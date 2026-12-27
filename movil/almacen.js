const pedir = (p) => new Promise((bien, mal) => { p.onsuccess = () => bien(p.result); p.onerror = () => mal(p.error); });
const acabar = (tx) => new Promise((bien, mal) => { tx.oncomplete = () => bien(); tx.onabort = tx.onerror = () => mal(tx.error); });

/** Guarda las grabaciones en el propio navegador, trozo a trozo. */
export class Almacen {
  #db;

  static async abrir(nombre = "lector-colt") {
    const peticion = indexedDB.open(nombre, 1);
    peticion.onupgradeneeded = () => {
      peticion.result.createObjectStore("grabaciones", { keyPath: "id", autoIncrement: true });
      peticion.result.createObjectStore("trozos", { autoIncrement: true }).createIndex("grabacion", "grabacion");
    };
    const almacen = new Almacen();
    almacen.#db = await pedir(peticion);
    return almacen;
  }

  crear(nombre) {
    return pedir(this.#db.transaction("grabaciones", "readwrite").objectStore("grabaciones").add({ nombre, filas: 0 }));
  }

  async anadir(id, texto, filas) {
    const tx = this.#db.transaction(["grabaciones", "trozos"], "readwrite"), fin = acabar(tx);
    tx.objectStore("trozos").add({ grabacion: id, texto });
    const fichas = tx.objectStore("grabaciones"), lectura = fichas.get(id);
    lectura.onsuccess = () => fichas.put({ ...lectura.result, filas: lectura.result.filas + filas });
    await fin;
  }

  async listar() {
    return (await pedir(this.#db.transaction("grabaciones").objectStore("grabaciones").getAll())).reverse();
  }

  async leer(id) {
    const trozos = await pedir(this.#db.transaction("trozos").objectStore("trozos").index("grabacion").getAll(id));
    return trozos.map((t) => t.texto).join("");
  }

  async borrar(id) {
    const tx = this.#db.transaction(["grabaciones", "trozos"], "readwrite"), fin = acabar(tx);
    tx.objectStore("grabaciones").delete(id);
    const cursor = tx.objectStore("trozos").index("grabacion").openKeyCursor(IDBKeyRange.only(id));
    cursor.onsuccess = () => {
      if (!cursor.result) return;
      tx.objectStore("trozos").delete(cursor.result.primaryKey);
      cursor.result.continue();
    };
    await fin;
  }
}
