# ANIMATION STUDIO AI — versión 0.5 Studio

Estudio audiovisual local con editor de un proyecto Remotion, asistente creativo, Director IA, historial, barra de progreso y diagnóstico técnico del renderizado.

## Cambios de la versión 0.5

- **Corrección de motor gráfico para Three.js:** Remotion 4 usa Chromium para renderizar. La aplicación ahora selecciona `ANGLE` como backend OpenGL en equipos de escritorio y reintenta con `SWANGLE` cuando detecta un fallo relacionado con WebGL/GPU. La documentación de Remotion recomienda configurar ANGLE al renderizar composiciones con WebGL/Three.js en Remotion 4.
- **MP4 protegido:** el archivo temporal se genera primero y solo sustituye la vista previa anterior cuando el render termina correctamente. Un render fallido ya no destruye la última vista previa válida.
- **Cola de cambios:** si pides otro cambio mientras un render está activo, se guarda y se genera una segunda versión al terminar el render actual. El estado de actividad permanece visible durante la transición.
- **Errores técnicos visibles:** el panel muestra el motivo del fallo y los detalles técnicos.
- **Diagnóstico integrado:** el botón “Diagnóstico” revisa Node.js, dependencias de Remotion/Three.js, carpeta de salida, backend gráfico y último error.
- **Inicio más estable:** el navegador se abre con un pequeño retraso después de iniciar el servidor.
- **Interfaz refinada:** jerarquía visual, tarjetas, controles, panel de progreso, ventanas y diseño adaptable mejorados.
- **Datos conservados:** el servidor reconstruye `data/render-props.json` desde `data/project.json` al iniciar, para evitar props faltantes o desactualizadas.

## Requisitos

- Windows 10/11 de 64 bits (el servidor también puede ejecutarse en macOS/Linux).
- Node.js LTS instalado: https://nodejs.org/
- Conexión a internet para instalar dependencias la primera vez y para usar la API de IA.

## Instalar y abrir

1. Descomprime la carpeta `anima-studio-ai`.
2. Si ya tienes un proyecto en una versión anterior, copia tu carpeta `data` a esta nueva carpeta antes de abrirla.
3. Copia también tu archivo `.env` anterior, si conectaste la IA. No lo compartas ni lo subas a GitHub.
4. Haz doble clic en `INICIAR_ESTUDIO.bat`.
5. El iniciador comprueba que estén presentes los paquetes clave de Remotion y Three.js. Si detecta una instalación incompleta, ejecuta `npm install` para repararla. Después se abrirá el navegador en `http://localhost:4173`.
6. Mantén abierta la ventana de terminal mientras utilizas el estudio.

También puedes iniciar desde una terminal dentro de la carpeta:

```bash
npm install
npm start
```

## Generación de video y motor WebGL

La escena actual usa `ThreeCanvas` de `@remotion/three`, por lo que el render necesita que Chromium pueda crear un contexto WebGL. En Remotion 4, el backend gráfico puede seleccionarse mediante `chromiumOptions.gl`; esta versión utiliza `angle` primero y prueba `swangle` si detecta un error de WebGL/GPU.

Para mantener estable el uso de memoria, el render local limita el trabajo paralelo a dos procesos. La selección gráfica se controla con `REMOTION_GL` en `.env`:

```env
REMOTION_GL=angle
```

En equipos sin una GPU compatible se puede probar:

```env
REMOTION_GL=swangle
```

Si el video falla por dependencias ausentes, cierra la app y vuelve a abrir `INICIAR_ESTUDIO.bat`: ahora el iniciador comprueba los paquetes y repara instalaciones incompletas. También puedes abrir **Diagnóstico** o desplegar **Ver detalles técnicos del error** bajo la barra de progreso. Comparte ese texto para identificar la causa exacta.

El porcentaje de la barra procede del progreso que informa Remotion; la preparación inicial y la finalización del archivo MP4 se muestran como etapas separadas. El MP4 anterior se conserva si una generación falla.

## Conectar la IA

Sin una clave de API, el panel funciona en modo local básico. Para habilitar la interpretación de instrucciones en lenguaje natural:

1. Duplica `.env.example` y cambia el nombre de la copia a `.env`.
2. Abre `.env` en un editor de texto.
3. Pega tu clave en `OPENAI_API_KEY=` y guarda el archivo.
4. Reinicia Animation Studio AI.

Puedes cambiar el modelo usando `OPENAI_MODEL`. No compartas el archivo `.env` ni subas tu clave a repositorios públicos. La clave solo se utiliza en el servidor local. El uso de la API puede generar cargos según la cuenta y el modelo configurado.

## Qué puede generar esta versión

Esta aplicación todavía renderiza la composición 3D educativa del motor que forma parte del prototipo. Permite cambiar título, subtítulo, estilo, etiquetas de fases y colores. El Director IA crea un storyboard de cuatro escenas para planificar un video, pero todavía no convierte automáticamente cualquier idea en cuatro escenas 3D distintas, imágenes, video externo, voz o música.

Tampoco edita cualquier MP4 importado, recorta clips ni mezcla pistas de audio. Esas capacidades necesitan módulos adicionales de generación y edición.

## Comandos

```bash
npm start      # abrir el panel local
npm run dev    # abrir Remotion Studio con ANGLE
npm run render # exportar la composición con ANGLE
npm run render:software # alternativa para equipos sin GPU compatible
npm run still  # generar una imagen fija con ANGLE
```

## Estructura

- `server.mjs`: servidor local, chat, validación, persistencia, diagnóstico y render.
- `public/`: panel web, estilos y lógica del navegador.
- `src/`: composición Remotion y escena 3D.
- `data/project.json`: configuración persistente del proyecto.
- `data/chat-history.json`: historial del chat.
- `data/render-props.json`: parámetros de la composición.
- `out/preview.mp4`: última vista previa completada correctamente.
- `out/preview.rendering.mp4`: archivo temporal que solo se publica tras completar el render.

## GitHub

Se añadió un flujo de GitHub Actions en `.github/workflows/quality.yml` que comprueba la sintaxis, valida TypeScript y realiza un render de prueba con `SWANGLE` (backend de software apropiado para runners sin GPU). En esta sesión la extensión GitHub no devolvió repositorios accesibles, así que no pude crear una rama ni subir commits. Antes de subir el proyecto, revisa `.gitignore`: los datos locales, el historial de chat, `.env` y los videos de `out/` quedan excluidos para proteger tu información.
