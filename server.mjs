import http from 'node:http';
import { readFile, writeFile, mkdir, stat, unlink, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const OUT = path.join(ROOT, 'out');
const PROJECT_FILE = path.join(DATA, 'project.json');
const PROPS_FILE = path.join(DATA, 'render-props.json');
const CHAT_FILE = path.join(DATA, 'chat-history.json');
const VERSIONS_FILE = path.join(DATA, 'versions.json');
const PREVIEW_FILE = path.join(OUT, 'preview.mp4');
const TEMP_PREVIEW_FILE = path.join(OUT, 'preview.rendering.mp4');
const PORT = Number(process.env.PORT || 4173);

await mkdir(DATA, { recursive: true });
await mkdir(OUT, { recursive: true });

function loadDotEnv() {
  const p = path.join(ROOT, '.env');
  if (!existsSync(p)) return;
  const raw = requireEnvText(p);
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!match || process.env[match[1]]) continue;
    process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}
function requireEnvText(p) {
  // Read synchronously only during startup; no user data is served from this file.
  return readFileSync(p, 'utf8');
}
loadDotEnv();

const DEFAULT_PROJECT = {
  projectName: 'Mi primer proyecto',
  title: '¿Cómo funciona un motor de automóvil?',
  subtitle: 'Del movimiento del pistón a la rotación del cigüeñal',
  style: 'mixto',
  phaseLabels: ['ADMISIÓN', 'COMPRESIÓN', 'COMBUSTIÓN', 'ESCAPE'],
  footerText: 'Animación educativa · ANIMA STUDIO AI',
  accentColor: '#65d9ff',
  backgroundColor: '#07111f',
  durationInFrames: 450,
  fps: 30,
  width: 1080,
  height: 1920,
};

let project;
try {
  project = { ...DEFAULT_PROJECT, ...JSON.parse(await readFile(PROJECT_FILE, 'utf8')) };
} catch {
  project = { ...DEFAULT_PROJECT };
  await saveProject();
}
let chatHistory = [];
try { chatHistory = JSON.parse(await readFile(CHAT_FILE, 'utf8')); } catch { await saveChat(); }
let versions = [];
try { versions = JSON.parse(await readFile(VERSIONS_FILE, 'utf8')); } catch { await saveVersions(); }
// Rebuild render props from the persisted project on every startup, avoiding stale or missing props after an update.
await saveProject();

let renderState = { running: false, success: false, error: null, technicalError: null, progress: 0, stage: 'Listo', stageDetail: '', renderedFrames: 0, encodedFrames: 0, totalFrames: null, estimatedTimeMs: null, stitchStage: null, renderer: null, queued: false, startedAt: null, finishedAt: null };
let bundleLocation = null;
let bundlePromise = null;
let rerenderRequested = false;

async function saveProject() {
  const temp = PROJECT_FILE + '.tmp';
  await writeFile(temp, JSON.stringify(project, null, 2));
  await import('node:fs/promises').then(({rename}) => rename(temp, PROJECT_FILE));
  const props = {
    title: project.title,
    subtitle: project.subtitle,
    style: project.style,
    phaseLabels: project.phaseLabels,
    footerText: project.footerText,
    accentColor: project.accentColor,
    backgroundColor: project.backgroundColor,
  };
  await writeFile(PROPS_FILE, JSON.stringify(props, null, 2));
}
async function saveChat() {
  await writeFile(CHAT_FILE, JSON.stringify(chatHistory.slice(-100), null, 2));
}

async function saveVersions() {
  await writeFile(VERSIONS_FILE, JSON.stringify(versions.slice(0, 40), null, 2));
}

async function createVersion(label) {
  const snapshot = JSON.stringify(project);
  if (versions.length && JSON.stringify(versions[0].project) === snapshot) return;
  versions.unshift({ id: randomUUID(), label: cleanText(label, 80) || 'Edición guardada', createdAt: new Date().toISOString(), project: JSON.parse(snapshot) });
  versions = versions.slice(0, 40);
  await saveVersions();
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
async function readBody(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 40_000) throw new Error('El mensaje es demasiado largo.');
  }
  return body ? JSON.parse(body) : {};
}

function cleanText(value, max = 120) {
  if (typeof value !== 'string') return null;
  const result = value.replace(/[<>]/g, '').trim().slice(0, max);
  return result || null;
}
function validHex(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : null;
}
function validateChanges(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const changes = {};
  const title = cleanText(raw.title, 90);
  const subtitle = cleanText(raw.subtitle, 150);
  const footerText = cleanText(raw.footerText, 90);
  if (title) changes.title = title;
  if (subtitle) changes.subtitle = subtitle;
  if (footerText) changes.footerText = footerText;
  if (['realista', 'estilizado', 'mixto'].includes(raw.style)) changes.style = raw.style;
  if (Array.isArray(raw.phaseLabels)) {
    const labels = raw.phaseLabels.slice(0, 4).map((x) => cleanText(x, 24)).filter(Boolean);
    if (labels.length === 4) changes.phaseLabels = labels;
  }
  const accentColor = validHex(raw.accentColor);
  const backgroundColor = validHex(raw.backgroundColor);
  if (accentColor) changes.accentColor = accentColor;
  if (backgroundColor) changes.backgroundColor = backgroundColor;
  return changes;
}

async function askOpenAI(message) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const schema = {
    type: 'object', additionalProperties: false,
    properties: {
      reply: { type: 'string' },
      changes: {
        type: 'object', additionalProperties: false,
        properties: {
          title: { type: ['string', 'null'] },
          subtitle: { type: ['string', 'null'] },
          style: { type: ['string', 'null'], enum: ['realista', 'estilizado', 'mixto', null] },
          phaseLabels: { type: ['array', 'null'], items: { type: 'string' }, minItems: 4, maxItems: 4 },
          footerText: { type: ['string', 'null'] },
          accentColor: { type: ['string', 'null'] },
          backgroundColor: { type: ['string', 'null'] },
        },
        required: ['title', 'subtitle', 'style', 'phaseLabels', 'footerText', 'accentColor', 'backgroundColor'],
      },
    }, required: ['reply', 'changes'],
  };
  const recent = chatHistory.slice(-8).map(({ role, content }) => ({ role, content }));
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: `Eres el asistente de edición de Animation Studio AI. El proyecto actual renderiza una animación 3D educativa de un motor con Remotion. Interpreta instrucciones en español y propone únicamente cambios compatibles con este esquema: título, subtítulo, estilo (realista, estilizado o mixto), cuatro etiquetas de fases, texto de pie y colores hexadecimales. No afirmes que puedes recortar metraje importado, cambiar pistas de audio, generar escenas 3D nuevas, crear voz ni modificar videos externos: esas funciones aún no están implementadas. Si la petición excede las capacidades, explícalo en reply y deja changes sin cambios usando null. Conserva los elementos que el usuario no pidió cambiar. El estilo solo puede ser realista, estilizado o mixto. Devuelve español natural y no incluyas Markdown.` },
        ...recent,
        { role: 'user', content: `Proyecto actual: ${JSON.stringify(project)}\n\nNueva instrucción: ${message}` },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'animation_edit', strict: true, schema } },
      temperature: 0.3,
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error?.message || `La API respondió con HTTP ${response.status}.`);
  const content = payload?.choices?.[0]?.message?.content;
  if (!content) throw new Error('La IA no devolvió una respuesta válida.');
  return JSON.parse(content);
}

function localAssistant(message) {
  const text = message.trim();
  const lower = text.toLocaleLowerCase('es-MX');
  const changes = {};
  let reply = 'Puedo aplicar cambios sencillos sin conectar una API: cambiar el estilo o el título. Para entender instrucciones más abiertas y proponer ediciones automáticamente, configura una clave de IA en el archivo .env.';

  const styleMatch = lower.match(/\b(realista|estilizado|mixto)\b/);
  if (styleMatch && /estilo|hazlo|hacerlo|cambia|cambiar|pon|quiero/.test(lower)) {
    changes.style = styleMatch[1];
    reply = `Listo. Cambié el estilo a ${changes.style}. Voy a actualizar la vista previa.`;
  }
  const titleMatch = text.match(/(?:t[ií]tulo|tema)\s+(?:a|por|como)\s+["“]?(.+?)["”]?$/i);
  if (titleMatch?.[1]) {
    changes.title = titleMatch[1].replace(/[.!?]+$/, '').trim().slice(0, 90);
    reply = `Actualicé el título a “${changes.title}”. Voy a actualizar la vista previa.`;
  }
  if (/subt[ií]tulo/.test(lower)) {
    const subtitleMatch = text.match(/subt[ií]tulo\s+(?:a|por|como)\s+["“]?(.+?)["”]?$/i);
    if (subtitleMatch?.[1]) {
      changes.subtitle = subtitleMatch[1].replace(/[.!?]+$/, '').trim().slice(0, 150);
      reply = 'Actualicé el subtítulo y voy a actualizar la vista previa.';
    }
  }
  if (/m[aá]s (?:azul|naranja|c[aá]lido|fr[ií]o)/.test(lower)) {
    if (/naranja|c[aá]lido/.test(lower)) changes.accentColor = '#ff9b45';
    if (/azul|fr[ií]o/.test(lower)) changes.accentColor = '#65d9ff';
    reply = 'Ajusté el color de acento. Voy a actualizar la vista previa.';
  }
  if (Object.keys(changes).length === 0) {
    if (/recorta|corta|segundos|m[uú]sica|voz|narraci[oó]n|subt[ií]tulos|escena nueva|fondo nuevo/.test(lower)) {
      reply = 'Esa edición todavía no está disponible en esta primera versión. Actualmente puedo cambiar título, subtítulo, estilo, etiquetas de las fases y colores de la animación. La edición de metraje, audio y escenas nuevas será una siguiente etapa.';
    }
  }
  return { reply, changes };
}

function localDirectorPlan(prompt) {
  const topic = cleanText(prompt, 180) || 'Una historia visual';
  const lower = topic.toLocaleLowerCase('es-MX');
  const visualTone = /futur|ciencia ficci[oó]n|espacio|robot/.test(lower)
    ? 'atmósfera futurista, iluminación volumétrica y detalles tecnológicos'
    : /natur|bosque|animal|planeta|mar/.test(lower)
      ? 'entorno natural, luz cinematográfica y texturas detalladas'
      : 'composición cinematográfica, iluminación cuidada y profundidad visual';
  return {
    reply: 'Preparé un primer guion gráfico de cuatro escenas. Puedes revisar la estructura y después pedir cambios en el chat. En esta versión el storyboard organiza la producción; todavía no genera por sí solo nuevos modelos 3D ni metraje externo.',
    title: topic.length > 90 ? topic.slice(0, 87) + '…' : topic,
    subtitle: 'Propuesta audiovisual creada con el Director IA',
    style: 'mixto',
    scenes: [
      { name: 'APERTURA', description: `Presenta el tema “${topic}” con una imagen de impacto y establece el tono de la historia.`, narration: `Todo comienza con ${topic}.`, camera: 'Plano general de establecimiento con acercamiento lento', durationSeconds: 3 },
      { name: 'CONTEXTO', description: `Introduce el contexto y los elementos principales de ${topic}.`, narration: 'Conoce los elementos que dan forma a esta historia.', camera: 'Travelling lateral y plano medio de los elementos principales', durationSeconds: 4 },
      { name: 'DESARROLLO', description: `Muestra el momento central de ${topic}, destacando la acción o explicación más importante.`, narration: 'Aquí sucede lo más importante: observa cómo se desarrolla.', camera: 'Primeros planos alternados con un movimiento orbital suave', durationSeconds: 5 },
      { name: 'CIERRE', description: `Concluye la historia de ${topic} con una imagen memorable y una idea final.`, narration: 'Una última mirada para cerrar la historia.', camera: 'Plano general final con alejamiento y fundido', durationSeconds: 3 },
    ].map((scene) => ({ ...scene, visualPrompt: `${scene.description} Estética: ${visualTone}. Estilo ${'mixto'}.` })),
  };
}

function validateDirectorPlan(raw, prompt) {
  const fallback = localDirectorPlan(prompt);
  const scenes = Array.isArray(raw?.scenes) ? raw.scenes.slice(0, 4) : fallback.scenes;
  if (scenes.length !== 4) return fallback;
  const cleanScenes = scenes.map((scene, index) => ({
    name: cleanText(scene?.name, 24) || fallback.scenes[index].name,
    description: cleanText(scene?.description, 240) || fallback.scenes[index].description,
    narration: cleanText(scene?.narration, 220) || fallback.scenes[index].narration,
    camera: cleanText(scene?.camera, 120) || fallback.scenes[index].camera,
    visualPrompt: cleanText(scene?.visualPrompt, 320) || fallback.scenes[index].visualPrompt,
    durationSeconds: Number.isInteger(scene?.durationSeconds) ? Math.max(3, Math.min(15, scene.durationSeconds)) : fallback.scenes[index].durationSeconds,
  }));
  // La composición actual dura 15 segundos; ajustamos los planos para que coincidan.
  const durationBase = cleanScenes.map((scene) => scene.durationSeconds);
  let durationTotal = durationBase.reduce((sum, value) => sum + value, 0);
  while (durationTotal > 15) {
    const index = cleanScenes.map((scene, i) => ({ i, value: scene.durationSeconds }))
      .filter((item) => item.value > 3).sort((a, b) => b.value - a.value)[0]?.i;
    if (index === undefined) break;
    cleanScenes[index].durationSeconds -= 1;
    durationTotal -= 1;
  }
  while (durationTotal < 15) {
    const index = durationBase.indexOf(Math.max(...durationBase));
    cleanScenes[index].durationSeconds += 1;
    durationBase[index] = 0;
    durationTotal += 1;
  }
  return {
    reply: cleanText(raw?.reply, 1200) || fallback.reply,
    title: cleanText(raw?.title, 90) || fallback.title,
    subtitle: cleanText(raw?.subtitle, 150) || fallback.subtitle,
    style: ['realista', 'estilizado', 'mixto'].includes(raw?.style) ? raw.style : 'mixto',
    scenes: cleanScenes,
  };
}

async function askDirector(prompt) {
  if (!process.env.OPENAI_API_KEY) return { ...localDirectorPlan(prompt), mode: 'local' };
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const schema = {
    type: 'object', additionalProperties: false,
    properties: {
      reply: { type: 'string' }, title: { type: 'string' }, subtitle: { type: 'string' },
      style: { type: 'string', enum: ['realista', 'estilizado', 'mixto'] },
      scenes: { type: 'array', minItems: 4, maxItems: 4, items: {
        type: 'object', additionalProperties: false,
        properties: {
          name: { type: 'string' }, description: { type: 'string' }, narration: { type: 'string' },
          camera: { type: 'string' }, visualPrompt: { type: 'string' }, durationSeconds: { type: 'integer' },
        }, required: ['name', 'description', 'narration', 'camera', 'visualPrompt', 'durationSeconds'],
      } },
    }, required: ['reply', 'title', 'subtitle', 'style', 'scenes'],
  };
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, temperature: 0.6,
      messages: [
        { role: 'system', content: 'Eres el Director IA de Animation Studio AI. Convierte la idea del usuario en un guion gráfico de exactamente cuatro escenas para un video corto. Escribe en español. Cada escena debe tener nombre breve, descripción visual concreta, narración breve, movimiento de cámara, prompt visual y duración de 3 a 15 segundos. Mantén continuidad narrativa y propone planos realizables. No afirmes que ya generaste metraje, modelos 3D, audio o imágenes: solo estás creando la planificación.' },
        { role: 'user', content: `Idea del video: ${prompt}\nProyecto actual: ${JSON.stringify({ projectName: project.projectName, style: project.style, title: project.title })}` },
      ], response_format: { type: 'json_schema', json_schema: { name: 'director_storyboard', strict: true, schema } },
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error?.message || `La API respondió con HTTP ${response.status}.`);
  const content = payload?.choices?.[0]?.message?.content;
  if (!content) throw new Error('El Director IA no devolvió un plan válido.');
  return { ...validateDirectorPlan(JSON.parse(content), prompt), mode: 'openai' };
}

async function getRenderBundle() {
  if (bundleLocation) return bundleLocation;
  if (!bundlePromise) {
    bundlePromise = (async () => {
      const { bundle } = await import('@remotion/bundler');
      return bundle({
        entryPoint: path.join(ROOT, 'src/index.ts'),
        publicDir: path.join(ROOT, 'public'),
        webpackOverride: (config) => config,
      });
    })();
  }
  try {
    bundleLocation = await bundlePromise;
    return bundleLocation;
  } catch (error) {
    bundlePromise = null;
    throw error;
  }
}

function getRenderGlCandidates() {
  const configured = (process.env.REMOTION_GL || 'angle').trim().toLowerCase();
  const supported = new Set(['angle', 'swangle', 'swiftshader', 'egl', 'vulkan', 'angle-egl']);
  if (!supported.has(configured)) return ['angle', 'swangle'];
  // Remotion 4 + Three.js: use ANGLE on desktop first, then the software ANGLE backend.
  if (configured === 'angle') return ['angle', 'swangle'];
  if (configured === 'swangle') return ['swangle', 'angle'];
  return [configured];
}

function isGraphicsFailure(error) {
  const message = String(error?.message || error || '');
  return /webgl|webgl2|opengl|gpu|angle|egl|swiftshader|gl context|context lost|target closed|browser.*disconnect|failed to launch|gpu process|renderer process/i.test(message);
}

function getFriendlyRenderError(error) {
  const message = String(error?.message || error || 'Error desconocido');
  if (/ERR_MODULE_NOT_FOUND|Cannot find package|Cannot find module/i.test(message)) {
    return 'Faltan dependencias de Remotion o Three.js. Cierra la aplicación y vuelve a ejecutar INICIAR_ESTUDIO.bat para que compruebe e instale los paquetes necesarios.';
  }
  if (/webgl|webgl2|opengl|gpu|angle|egl|swiftshader|gl context|context lost/i.test(message)) {
    return 'El motor gráfico de Chrome no pudo iniciar WebGL. La aplicación ya probó los motores disponibles; actualiza el controlador gráfico y abre Diagnóstico para revisar el detalle técnico.';
  }
  if (/ffmpeg|h264|codec|encoder/i.test(message)) {
    return 'Falló la codificación del MP4. Revisa el espacio libre en disco y los detalles técnicos del renderizado.';
  }
  return `No se pudo generar el video: ${message}`;
}

function newRenderState({ queued = false } = {}) {
  return {
    running: true,
    success: false,
    error: null,
    technicalError: null,
    progress: 0,
    stage: queued ? 'Preparando cambios pendientes' : 'Preparando el proyecto',
    stageDetail: queued ? 'Se aplicará la última edición al terminar el render actual.' : 'Organizando escenas, recursos y composición',
    renderedFrames: 0,
    encodedFrames: 0,
    totalFrames: null,
    estimatedTimeMs: null,
    stitchStage: null,
    renderer: null,
    queued: false,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };
}

async function performRender() {
  try {
    renderState.stage = 'Preparando el proyecto';
    renderState.stageDetail = 'Organizando escenas, recursos y composición';
    const [serveUrl, inputProps] = await Promise.all([
      getRenderBundle(),
      readFile(PROPS_FILE, 'utf8').then((value) => JSON.parse(value)),
    ]);

    const { renderMedia, selectComposition } = await import('@remotion/renderer');
    renderState.stage = 'Calculando la duración';
    renderState.stageDetail = 'Preparando los fotogramas del video';
    const composition = await selectComposition({
      serveUrl,
      id: 'AnimaEducativo',
      inputProps,
    });
    renderState.totalFrames = composition.durationInFrames;
    renderState.stage = 'Iniciando motor gráfico';

    const glCandidates = getRenderGlCandidates();
    let rendered = false;
    let lastError = null;

    for (let index = 0; index < glCandidates.length; index += 1) {
      const gl = glCandidates[index];
      renderState.renderer = gl;
      renderState.progress = 0;
      renderState.renderedFrames = 0;
      renderState.encodedFrames = 0;
      renderState.estimatedTimeMs = null;
      renderState.stage = index === 0 ? 'Iniciando motor gráfico' : 'Reintentando renderizado';
      renderState.stageDetail = `Preparando WebGL con ${gl.toUpperCase()}…`;
      await unlink(TEMP_PREVIEW_FILE).catch(() => {});

      try {
        await renderMedia({
          composition,
          serveUrl,
          codec: 'h264',
          outputLocation: TEMP_PREVIEW_FILE,
          inputProps,
          overwrite: true,
          logLevel: 'error',
          chromiumOptions: { gl },
          concurrency: Math.max(1, Math.min(2, Number(process.env.REMOTION_CONCURRENCY) || 2)),
          onStart: ({ frameCount }) => {
            renderState.totalFrames = frameCount;
            renderState.stage = 'Renderizando fotogramas';
            renderState.stageDetail = `Preparando ${frameCount} fotogramas · motor ${gl.toUpperCase()}`;
          },
          onProgress: (update) => {
            const rawProgress = Number.isFinite(update.progress) ? update.progress : 0;
            // Reserve 100% for a completed MP4 file, not just the last frame callback.
            renderState.progress = Math.max(renderState.progress, Math.min(99, Math.round(rawProgress * 100)));
            renderState.renderedFrames = update.renderedFrames ?? renderState.renderedFrames;
            renderState.encodedFrames = update.encodedFrames ?? renderState.encodedFrames;
            renderState.estimatedTimeMs = update.renderEstimatedTime ?? null;
            renderState.stitchStage = update.stitchStage ?? null;
            renderState.stage = update.stitchStage === 'muxing' ? 'Finalizando el video' : 'Renderizando fotogramas';
            if (update.stitchStage === 'muxing') {
              renderState.stageDetail = 'Uniendo audio y video';
            } else {
              const current = Math.max(renderState.renderedFrames || 0, renderState.encodedFrames || 0);
              renderState.stageDetail = `Procesando fotogramas: ${current} de ${renderState.totalFrames || '…'} · ${gl.toUpperCase()}`;
            }
          },
        });
        rendered = true;
        break;
      } catch (error) {
        lastError = error;
        const hasFallback = index < glCandidates.length - 1;
        if (!hasFallback || !isGraphicsFailure(error)) throw error;
        renderState.stage = 'Cambiando motor gráfico';
        renderState.stageDetail = `No se pudo iniciar ${gl.toUpperCase()}. Se intentará ${glCandidates[index + 1].toUpperCase()}.`;
      }
    }

    if (!rendered) throw lastError || new Error('El renderizador terminó sin crear un archivo.');

    // Only replace the last good preview after a complete MP4 has been rendered.
    await unlink(PREVIEW_FILE).catch(() => {});
    await rename(TEMP_PREVIEW_FILE, PREVIEW_FILE);
    renderState.running = false;
    renderState.success = true;
    renderState.error = null;
    renderState.technicalError = null;
    renderState.progress = 100;
    renderState.stage = 'Video listo';
    renderState.stageDetail = `Vista previa actualizada correctamente · motor ${String(renderState.renderer || '').toUpperCase()}`;
    renderState.estimatedTimeMs = 0;
    renderState.finishedAt = new Date().toISOString();
  } catch (err) {
    await unlink(TEMP_PREVIEW_FILE).catch(() => {});
    renderState.running = false;
    renderState.success = false;
    renderState.error = getFriendlyRenderError(err);
    renderState.technicalError = String(err?.stack || err?.message || err).slice(0, 5000);
    renderState.stage = 'Error en el renderizado';
    renderState.stageDetail = 'El video anterior se conserva. Abre los detalles técnicos para identificar el problema.';
    renderState.finishedAt = new Date().toISOString();
  } finally {
    if (rerenderRequested) {
      rerenderRequested = false;
      // Keep the busy state active between queued renders so the browser does not stop polling.
      renderState = newRenderState({ queued: true });
      setImmediate(() => { void performRender(); });
    }
  }
}

function startRender() {
  if (renderState.running) {
    rerenderRequested = true;
    renderState.queued = true;
    return false;
  }
  renderState = newRenderState();
  // Run in the background so the HTTP server can keep reporting progress.
  void performRender();
  return true;
}

async function serveStatic(req, res, pathname) {
  if (pathname === '/media/preview.mp4') {
    try {
      const info = await stat(PREVIEW_FILE);
      const range = req.headers.range;
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'no-store');
      if (range) {
        const [startText, endText] = range.replace(/bytes=/, '').split('-');
        const start = Number(startText);
        const end = endText ? Math.min(Number(endText), info.size - 1) : info.size - 1;
        if (!Number.isInteger(start) || start < 0 || start > end) { res.writeHead(416); res.end(); return; }
        res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${info.size}`, 'Content-Length': end - start + 1 });
        const { createReadStream } = await import('node:fs');
        createReadStream(PREVIEW_FILE, { start, end }).pipe(res);
      } else {
        res.writeHead(200, { 'Content-Length': info.size });
        const { createReadStream } = await import('node:fs');
        createReadStream(PREVIEW_FILE).pipe(res);
      }
    } catch { res.writeHead(404); res.end('Todavía no hay vista previa.'); }
    return;
  }
  const safeName = pathname === '/' ? 'index.html' : pathname.slice(1);
  const file = path.resolve(PUBLIC, safeName);
  if (!file.startsWith(PUBLIC + path.sep) && file !== path.join(PUBLIC, 'index.html')) { res.writeHead(403); res.end(); return; }
  try {
    const body = await readFile(file);
    const ext = path.extname(file);
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch { res.writeHead(404); res.end('No encontrado'); }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (req.method === 'GET' && url.pathname === '/api/diagnostics') {
      const checks = {};
      for (const dependency of ['@remotion/renderer', '@remotion/bundler', '@remotion/three', 'three']) {
        try { await import(dependency); checks[dependency] = 'Disponible'; }
        catch (error) { checks[dependency] = `No disponible: ${error.code || error.message}`; }
      }
      let outputWritable = false;
      const probe = path.join(OUT, `.write-check-${process.pid}.tmp`);
      try { await writeFile(probe, 'ok'); await unlink(probe); outputWritable = true; } catch {}
      return sendJson(res, 200, {
        appVersion: '0.5.0', node: process.version, platform: process.platform,
        preferredGraphics: getRenderGlCandidates(), dependencies: checks,
        outputDirectoryWritable: outputWritable, previewExists: existsSync(PREVIEW_FILE),
        lastRender: renderState,
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/project') return sendJson(res, 200, project);
    if (req.method === 'GET' && url.pathname === '/api/history') return sendJson(res, 200, chatHistory.slice(-40));
    if (req.method === 'GET' && url.pathname === '/api/versions') return sendJson(res, 200, versions.map(({ id, label, createdAt, project: saved }) => ({ id, label, createdAt, projectName: saved.projectName, title: saved.title }))); 
    if (req.method === 'GET' && url.pathname === '/api/status') {
      let previewExists = false;
      try { await stat(PREVIEW_FILE); previewExists = true; } catch {}
      return sendJson(res, 200, { aiConfigured: Boolean(process.env.OPENAI_API_KEY), model: process.env.OPENAI_MODEL || 'gpt-4o-mini', render: renderState, previewExists });
    }
    if (req.method === 'GET') return serveStatic(req, res, url.pathname);
    if (req.method === 'POST' && url.pathname === '/api/project') {
      const body = await readBody(req);
      const allowed = validateChanges(body);
      if (Object.keys(allowed).some((key) => JSON.stringify(project[key]) !== JSON.stringify(allowed[key]))) await createVersion('Antes de editar el proyecto');
      project = { ...project, ...allowed };
      await saveProject();
      return sendJson(res, 200, { project });
    }
    if (req.method === 'POST' && url.pathname === '/api/versions/restore') {
      const body = await readBody(req);
      const saved = versions.find((item) => item.id === body.id);
      if (!saved) return sendJson(res, 404, { error: 'No encontré esa versión guardada.' });
      await createVersion('Antes de restaurar una versión');
      project = JSON.parse(JSON.stringify(saved.project));
      await saveProject();
      const renderStarted = startRender();
      return sendJson(res, 200, { project, renderStarted, renderBusy: renderState.running });
    }
    if (req.method === 'POST' && url.pathname === '/api/director') {
      const body = await readBody(req);
      const prompt = cleanText(body.prompt, 1000);
      if (!prompt) return sendJson(res, 400, { error: 'Describe qué video quieres producir.' });
      let plan;
      try { plan = await askDirector(prompt); } catch (err) { return sendJson(res, 502, { error: `No pude consultar al Director IA: ${err.message}` }); }
      await createVersion('Antes de crear un nuevo storyboard');
      project = { ...project, title: plan.title, subtitle: plan.subtitle, style: plan.style, phaseLabels: plan.scenes.map((scene) => scene.name), storyboard: plan.scenes, directorPrompt: prompt };
      await saveProject();
      chatHistory.push(
        { role: 'user', content: `Director IA: ${prompt}`, at: new Date().toISOString() },
        { role: 'assistant', content: plan.reply, at: new Date().toISOString(), mode: plan.mode },
      );
      await saveChat();
      const renderStarted = startRender();
      return sendJson(res, 200, { project, plan, mode: plan.mode, renderStarted, renderBusy: renderState.running });
    }
    if (req.method === 'POST' && url.pathname === '/api/render') {
      if (renderState.running) return sendJson(res, 409, { error: 'Ya hay un render en proceso.' });
      await saveProject();
      startRender();
      return sendJson(res, 202, { started: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/chat') {
      const body = await readBody(req);
      const message = cleanText(body.message, 1600);
      if (!message) return sendJson(res, 400, { error: 'Escribe una instrucción.' });
      let aiResult;
      let aiMode = 'local';
      try {
        aiResult = await askOpenAI(message);
        if (aiResult) aiMode = 'openai';
        else aiResult = localAssistant(message);
      } catch (err) {
        return sendJson(res, 502, { error: `No pude consultar la IA: ${err.message}` });
      }
      const changes = validateChanges(aiResult.changes);
      if (Object.keys(changes).length) await createVersion('Antes de una edición con el asistente');
      project = { ...project, ...changes };
      await saveProject();
      const userEntry = { role: 'user', content: message, at: new Date().toISOString() };
      const assistantEntry = { role: 'assistant', content: cleanText(aiResult.reply, 1200) || 'He revisado tu instrucción.', at: new Date().toISOString(), mode: aiMode, changes };
      chatHistory.push(userEntry, assistantEntry);
      await saveChat();
      let renderStarted = false;
      if (Object.keys(changes).length) renderStarted = startRender();
      return sendJson(res, 200, { reply: assistantEntry.content, mode: aiMode, project, changes, renderStarted, renderBusy: renderState.running });
    }
    sendJson(res, 404, { error: 'Ruta no encontrada.' });
  } catch (err) {
    sendJson(res, 400, { error: err.message || 'Solicitud no válida.' });
  }
});

server.on('error', (error) => {
  console.error(`No se pudo iniciar el servidor en el puerto ${PORT}: ${error.message}`);
  if (error.code === 'EADDRINUSE') console.error('Ese puerto ya está ocupado. Cierra otra instancia de Animation Studio AI antes de volver a iniciar.');
  process.exitCode = 1;
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\nANIMATION STUDIO AI disponible en http://localhost:${PORT}`);
  console.log(`Asistente IA: ${process.env.OPENAI_API_KEY ? 'conectado' : 'modo local (falta OPENAI_API_KEY)'}`);
  console.log('Mantén esta ventana abierta mientras utilizas el estudio.\n');
});
