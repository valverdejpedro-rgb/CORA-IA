# CORA-IA 1.2

Asistente de IA conversacional. En la PC se le escribe (o se le habla desde el celular); responde con voz.

## Qué hace
- Conversa de forma natural y precisa, con memoria de la charla (unos 15 turnos).
- Consulta internet **sin abrir el navegador**: búsqueda integrada de Groq (modelos gpt-oss) o, con cualquier proveedor, su propio buscador y lector de páginas.
- Abre el navegador (Brave, Chrome o Edge) solo cuando se lo pides: una página concreta, YouTube, pausar, etc.
- Herramientas simples: hora y fecha, calculadora, temporizador.
- No controla el PC (volumen, audio, energía, aplicaciones): eso es de NEXODECK.

## Primer uso (PC)
1. Pulsa **Ajustes** (se abre solo si falta la clave).
2. Elige **Groq** y pega tu clave gratuita (console.groq.com/keys).
3. Escribe tu pregunta. La voz del navegador no necesita clave; Gemini (más natural) pide la suya.

## CORA Mic (el celular como micrófono)
La app del celular **no es la IA**: solo es un micrófono. Tú hablas al celular, la voz viaja por tu Wi-Fi al PC, el PC la convierte en texto (con la clave de Groq del PC) y CORA-IA ejecuta la orden y responde en el PC. Funciona solo si **CORA-IA (PC) y CORA Mic (celular) están abiertas** y en el mismo Wi-Fi.

Vincular (una sola vez):
1. En el PC abre CORA-IA → **Ajustes**: abajo verás «Micrófono del celular» con la dirección del PC y un código de 6 números. Si Windows pregunta por el firewall, pulsa **Permitir** (red privada).
2. En el celular abre **CORA Mic**, escribe esa dirección y el código, y pulsa Conectar.
3. Toca el micrófono, habla y deja de hablar: se envía solo (o toca de nuevo para terminar). **Callar** hace que CORA-IA deje de hablar en el PC.

Seguridad: solo acepta conexiones de la red local, exige el código, bloquea 5 minutos tras 5 intentos fallidos y se puede apagar o cambiar el código en Ajustes. Si el router le cambia la dirección al PC, el celular lo vuelve a buscar solo.

## Monitor del equipo (temperaturas y uso)
Muestra uso y temperatura de CPU y GPU, VRAM, RAM y discos (espacio, actividad y velocidad). Solo lee: no toca ventiladores ni configuraciones.
- En el PC: **Ajustes → Abrir monitor**. En otro equipo o el celular: abre en el navegador `http://IP-DEL-PC:38428/panel` (la dirección aparece en Ajustes) y escribe el código de 6 números.
- No carga la laptop: solo consulta mientras la página está abierta y en primer plano; a los 12 s sin nadie mirando se detiene todo.
- GPU: usa `nvidia-smi` (viene con el driver de NVIDIA). Temperatura de CPU: el instalador trae **LibreHardwareMonitor** y su driver **PawnIO**. La primera vez que abres CORA-IA, Windows pide permiso de administrador una sola vez; después el sensor arranca solo al iniciar sesión (solo escucha en el propio PC). Si cancelaste el permiso, pulsa **Ajustes → Activar sensor de temperatura**. Para quitarlo: elimina la tarea «CORA-IA Sensor» y la carpeta `C:\Program Files\CORA-IA\Sensor`, y desinstala PawnIO desde Programas.
- En el **celular**: botón **Monitor** dentro de CORA Mic (usa el PC ya vinculado). En una **laptop con Windows 7/8/8.1**: instala `CORA-Monitor-Setup-X.exe` de la release (Electron 22), escribe la dirección y el código una sola vez. La pantalla la sirve CORA-IA, así que se mantiene al día sola.
- Colores de temperatura: verde hasta 74 °C, ámbar 75-87 °C, rojo desde 88 °C.

## Stream Dock (controlar el PC desde otra laptop o el celular)
Es la pestaña **Dock** de la misma pantalla del Monitor (en el PC: **Ajustes → Abrir monitor**; en la otra laptop: CORA Monitor; en el celular: botón **Dock** de CORA Mic). Usa la misma dirección y el mismo código de 6 números.
- **Volumen**: todas las salidas de sonido y todas las aplicaciones que estén usando sonido, cada una con su deslizador y su botón de silencio.
- **Micrófonos**: deslizador, silenciar/activar cada uno y «Silenciar todos».
- **Accesos**: botones para abrir programas. Solo se pueden fijar programas que CORA-IA encuentra en el menú Inicio del PC (más Calculadora, Bloc de notas y Explorador). Botón **Editar** para quitar, **＋** para agregar.
- **Navegadores**: abrir/cerrar Chrome, Edge o Brave, abrir una dirección web en el que elijas y sitios rápidos (YouTube, Google, Gmail, WhatsApp Web).
- **Ventanas abiertas**: cerrar una aplicación (cierre normal, como con la X; si pide guardar algo, espera). Pide un segundo toque para confirmar. CORA-IA y las partes de Windows no se pueden cerrar desde aquí.
- Los accesos fijados se guardan en el PC (`cora-dock.json`). El celular solo manda un identificador: nunca una ruta ni un comando.
- Una aplicación solo aparece en el volumen cuando ya usó sonido, y se controla en la salida de sonido que esté en uso.

## Android (APK)
Cada release genera `CORA-Mic-X.Y.Z.apk` en la página de la release. Se instala permitiendo «instalar apps de origen desconocido». Pide permiso de micrófono la primera vez.
La APK se firma con una llave que vive en los **secretos de GitHub** (`ANDROID_KEYSTORE_BASE64` y `ANDROID_KEYSTORE_PASSWORD`), nunca dentro del proyecto.

## Actualizar
Sube los archivos a GitHub y crea la release con etiqueta `vX.Y.Z` o `X.Y.Z` (por ejemplo `v1.2.0`): el instalador .exe y la APK se generan solos.
La app instalada del PC se actualiza sola al abrirse.

## Archivos
- `main.js`, `preload.js`: ventana, actualizaciones y puente seguro.
- `remote.js`: servidor local que recibe la voz del celular y sirve el monitor (`/panel`, `/metricas`).
- `metricas.js`: lectura de CPU, RAM, discos, GPU y temperaturas. `app/panel.html`: pantalla del monitor.
- `browser.js`: control del navegador (Playwright). `netproxy.js`: llamadas a Groq/Gemini/OpenRouter, búsqueda web y lectura de páginas.
- `app/index.html`: interfaz y cerebro del PC.
- `dock.js`: Stream Dock (volumen, micrófonos, abrir y cerrar aplicaciones). Se muestra en la pestaña Dock de `app/panel.html`.
- `mobile/index.html`: app del celular (micrófono, monitor y dock). `android/`: proyecto Android.
