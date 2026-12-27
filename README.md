# lector-colt

Lee las averías y los sensores del coche con un adaptador ELM327 y compara en una gráfica el pedal con la mariposa. Sirve para buscar por qué el Colt se queda sin fuerza.

Solo lee. No borra averías ni cambia nada en el coche.

Hay dos versiones con la misma gráfica y los mismos avisos:

- **Móvil** (`movil/`): una página que se abre en Chrome para Android. No necesita ordenador.
- **Ordenador** (`src/lector_colt/`): un programa en Python.

Ninguna se ha probado todavía con un adaptador real ni con el Colt.

# Versión para el móvil

## Probarla en el ordenador

```powershell
uv run python -m http.server 8766 --bind 127.0.0.1 --directory movil
```

Abre http://127.0.0.1:8766/ y pulsa "Probar con el simulador".

## Usarla con el coche

Necesitas Chrome 138 o posterior en Android y un ELM327 con Bluetooth clásico (2.x o 3.0). Los de solo BLE o wifi no sirven.

Abre en el móvil https://ed-paredes.github.io/lector-colt/movil/

Chrome solo deja usar el Bluetooth en páginas https, y GitHub Pages ya lo pone.

Las grabaciones se guardan en el navegador del móvil y se descargan en CSV. La página tiene bloqueado el envío de datos a otros sitios (la línea `Content-Security-Policy` de `movil/index.html`).

# Versión para el ordenador

## Probarlo sin coche

```powershell
uv run lector-colt panel --simulador
```

Se abre una página con un trayecto inventado que se repite cada minuto. A los 30 segundos la mariposa deja de obedecer.

## Usarlo con el coche

1. Enchufa el adaptador y da el contacto.
2. Empareja el adaptador en los ajustes de Bluetooth de Windows.
3. Mira qué puerto le ha tocado:

   ```powershell
   uv run lector-colt puertos
   ```

   Por Bluetooth pueden salir dos. El bueno es el que Windows llama "saliente".

4. Lee las averías, cambiando `COM5` por tu puerto:

   ```powershell
   uv run lector-colt averias --puerto COM5
   ```

5. Abre la gráfica y graba desde que conecte:

   ```powershell
   uv run lector-colt panel --puerto COM5 --grabar
   ```

El adaptador admite un solo programa a la vez. Cierra AndrOBD u otros antes de empezar.

Conduciendo, no mires la pantalla: deja el portátil grabando o que lo lleve otra persona.

## Las grabaciones

Se guardan en `grabaciones/`, en CSV con punto y coma y coma decimal, para abrirlas en Excel en español. Las del simulador empiezan por `simulado-`.

En cada fila hay pedal, mariposa, revoluciones y uno de los demás sensores, por turnos. Por eso esos otros tienen huecos.

## Los avisos

- **El pedal sube y la mariposa casi no abre:** pisas, pero el motor no recibe más aire.
- **La mariposa no llega a donde le pide la centralita:** la orden sale, pero la mariposa no la cumple.

Son pistas, no un diagnóstico. Los umbrales están en `src/lector_colt/avisos.py` y hay que ajustarlos con una grabación del coche funcionando bien.

## Si va lento

Prueba `--rapido`. Algunos clones de ELM327 fallan con esa opción; si salen datos raros, quítala.

## Pruebas

```powershell
uv run pytest
```

```powershell
npm test
```

Las primeras son de la versión de ordenador y las segundas de la del móvil. Usan un adaptador falso, así que no hace falta el coche.

Los umbrales de los avisos están repetidos en `src/lector_colt/avisos.py` y `movil/avisos.js`. Si cambias unos, cambia los otros.
