const $ = (id) => document.getElementById(id);
const state = { project: null, polling: false, toastTimer: null, lastPreview: null, lastRenderError: null };

async function api(url, options = {}) {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Error ${response.status}`);
  return data;
}
function toast(message) {
  const el = $('toast'); el.textContent = message; el.classList.add('show');
  clearTimeout(state.toastTimer); state.toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}
function renderProject(project) {
  state.project = project;
  $('sidebarProjectName').textContent = project.projectName || 'Mi proyecto';
  $('topProjectName').textContent = project.projectName || 'Mi proyecto';
  $('titleInput').value = project.title || '';
  $('subtitleInput').value = project.subtitle || '';
  $('styleInput').value = project.style || 'mixto';
  $('accentInput').value = project.accentColor || '#65d9ff';
  $('accentValue').textContent = (project.accentColor || '#65d9ff').toUpperCase();
  const labels = project.phaseLabels || ['Escena 1','Escena 2','Escena 3','Escena 4'];
  $('sceneTrack').innerHTML = labels.map((label, i) => `<div class="scene-block"><span>${String(i+1).padStart(2,'0')}</span><strong>${escapeHtml(label)}</strong><small>3.75 s</small></div>`).join('');
  const scenes = Array.isArray(project.storyboard) ? project.storyboard : [];
  $('durationLabel').textContent = `00:${String(Math.round(project.durationInFrames / project.fps)).padStart(2,'0')}`;
  if (scenes.length) {
    $('sceneTrack').innerHTML = scenes.map((scene, i) => `<article class="scene-block storyboard-scene"><span>${String(i+1).padStart(2,'0')} · ${scene.durationSeconds}s</span><strong>${escapeHtml(scene.name)}</strong><small>${escapeHtml(scene.camera)}</small><p>${escapeHtml(scene.description)}</p><div class="scene-narration">${escapeHtml(scene.narration)}</div></article>`).join('');
    $('storyboardStatus').textContent = 'Guion gráfico listo · metraje por generar';
  } else {
    $('storyboardStatus').textContent = 'La planificación no genera metraje nuevo todavía.';
  }
  renderStoryboard(scenes);
}
function renderStoryboard(scenes = []) {
  const target = $('storyboardList');
  if (!scenes.length) { target.innerHTML = '<div class="storyboard-empty">Todavía no hay un storyboard. Escribe una idea para comenzar.</div>'; return; }
  target.innerHTML = scenes.map((scene, i) => `<article class="storyboard-item"><div class="storyboard-index">0${i+1}</div><div class="storyboard-copy"><strong>${escapeHtml(scene.name)}</strong><p>${escapeHtml(scene.description)}</p><small>🎙 ${escapeHtml(scene.narration)}</small><small>🎥 ${escapeHtml(scene.camera)}</small></div></article>`).join('');
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function appendMessage(role, content, mode = '') {
  const wrap = document.createElement('div'); wrap.className = `message ${role}`;
  const bubble = document.createElement('div'); bubble.className = 'message-bubble'; bubble.textContent = content;
  const meta = document.createElement('div'); meta.className = 'message-meta';
  meta.textContent = role === 'user' ? 'Tú' : `Asistente${mode === 'local' ? ' · modo local' : mode === 'openai' ? ' · IA conectada' : ''}`;
  wrap.append(bubble, meta); $('chatMessages').append(wrap); $('chatMessages').scrollTop = $('chatMessages').scrollHeight;
}
function showEmptyChat() {
  if (!$('chatMessages').children.length) {
    const div = document.createElement('div'); div.className = 'chat-empty'; div.textContent = 'Cuando envíes una instrucción, la conversación y los cambios aparecerán aquí.'; $('chatMessages').append(div);
  }
}
function clearEmptyChat() { $('chatMessages').querySelector('.chat-empty')?.remove(); }
async function refreshStatus() {
  try {
    const s = await api('/api/status');
    const pill = $('aiStatus');
    pill.classList.toggle('connected', s.aiConfigured);
    pill.innerHTML = `<span class="status-led"></span><span>${s.aiConfigured ? `IA conectada · ${escapeHtml(s.model)}` : 'Modo local · configura IA'}</span>`;
    if (s.previewExists && !state.lastPreview) { refreshPreview(); $('downloadButton').hidden = false; }
    updateRenderProgress(s.render);
    if (s.render.success && !state.lastPreview) refreshPreview();
    if (s.render.error && state.lastRenderError !== s.render.error) {
      state.lastRenderError = s.render.error;
      toast('El renderizado falló. Abre los detalles técnicos para ver la causa.');
    }
    if (!s.render.error) state.lastRenderError = null;
    return s;
  } catch (e) { $('renderStatus').textContent = e.message; }
}
function formatEta(milliseconds) {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return '';
  const seconds = Math.max(1, Math.ceil(milliseconds / 1000));
  if (seconds < 60) return `Tiempo estimado restante: ${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `Tiempo estimado restante: ${minutes} min ${remainingSeconds} s`;
}
function updateRenderProgress(render = {}) {
  const panel = $('renderProgressPanel');
  if (!panel) return;
  const visible = Boolean(render.running || render.success || render.error);
  panel.hidden = !visible;
  panel.classList.toggle('is-complete', Boolean(render.success && !render.running));
  panel.classList.toggle('is-error', Boolean(render.error));

  const percent = Math.max(0, Math.min(100, Math.round(Number(render.progress) || 0)));
  $('renderProgressFill').style.width = `${percent}%`;
  $('renderProgressPercent').textContent = `${percent}%`;
  $('renderProgressBar').setAttribute('aria-valuenow', String(percent));
  $('renderProgressTitle').textContent = render.error ? 'No se pudo completar el video' : (render.stage || (render.success ? 'Video listo' : 'Preparando el proyecto'));
  $('renderProgressDetail').textContent = render.error || render.stageDetail || 'Preparando los recursos del video…';

  const total = Number(render.totalFrames) || 0;
  const rendered = Number(render.renderedFrames) || 0;
  const encoded = Number(render.encodedFrames) || 0;
  const frameText = total
    ? `Fotogramas renderizados: ${Math.min(rendered, total)} / ${total} · codificados: ${Math.min(encoded, total)} / ${total}`
    : 'Calculando los fotogramas del proyecto…';
  const etaText = render.running ? formatEta(Number(render.estimatedTimeMs)) : '';
  const queueText = render.queued ? ' · Hay otra versión en cola' : '';
  $('renderProgressMeta').textContent = [frameText, etaText].filter(Boolean).join(' · ') + queueText;
  $('renderErrorDetails').hidden = !render.error;
  $('renderErrorTechnical').textContent = render.technicalError || render.error || 'No hay detalles técnicos disponibles.';

  $('renderButton').disabled = Boolean(render.running);
  if (render.running) $('renderStatus').textContent = `Renderizando · ${percent}%${render.queued ? ' · cambios en cola' : ''}`;
  else if (render.success) $('renderStatus').textContent = 'Vista previa actualizada · 100%';
  else if (render.error) $('renderStatus').textContent = 'Error al generar el video';
  else $('renderStatus').textContent = 'Listo';
}

function refreshPreview() {
  $('downloadButton').hidden = false;
  const video = $('previewVideo');
  video.src = `/media/preview.mp4?v=${Date.now()}`;
  video.hidden = false; $('previewPlaceholder').hidden = true;
  state.lastPreview = Date.now();
}
async function pollRender() {
  if (state.polling) return;
  state.polling = true;
  try {
    let s;
    do {
      s = await api('/api/status');
      updateRenderProgress(s.render);
      if (s.render.running) await new Promise(r => setTimeout(r, 900));
    } while (s.render.running);
    updateRenderProgress(s.render);
    if (s.render.success) { refreshPreview(); toast('Video actualizado en la vista previa.'); }
    else if (s.render.error) toast(s.render.error);
  } catch (e) { toast(e.message); }
  finally { state.polling = false; }
}
async function applyForm() {
  const changes = { title: $('titleInput').value.trim(), subtitle: $('subtitleInput').value.trim(), style: $('styleInput').value, accentColor: $('accentInput').value };
  try {
    const result = await api('/api/project', { method: 'POST', body: JSON.stringify(changes) });
    renderProject(result.project); $('editMessage').textContent = 'Cambios guardados. Genera la vista previa para verlos.';
    toast('Cambios guardados en el proyecto.');
  } catch (e) { toast(e.message); }
}
async function sendMessage(message) {
  if (!message.trim()) return;
  clearEmptyChat(); appendMessage('user', message);
  $('chatInput').value = ''; $('sendButton').disabled = true;
  const thinking = document.createElement('div'); thinking.className = 'message assistant'; thinking.innerHTML = '<div class="message-bubble">Estoy revisando tu instrucción…</div><div class="message-meta">Asistente</div>'; $('chatMessages').append(thinking); $('chatMessages').scrollTop = $('chatMessages').scrollHeight;
  try {
    const result = await api('/api/chat', { method: 'POST', body: JSON.stringify({ message }) });
    thinking.remove(); appendMessage('assistant', result.reply, result.mode);
    renderProject(result.project);
    if (Object.keys(result.changes || {}).length) {
      $('editMessage').textContent = 'La IA aplicó cambios al proyecto.';
      if (result.renderBusy && !result.renderStarted) toast('Cambios guardados. Se generará una nueva versión al terminar el render actual.');
      if (result.renderStarted || result.renderBusy) pollRender();
    }
  } catch (e) {
    thinking.remove(); appendMessage('assistant', `No pude aplicar el cambio: ${e.message}`);
  } finally { $('sendButton').disabled = false; $('chatInput').focus(); }
}
async function createStoryboard() {
  const prompt = $('directorPrompt').value.trim();
  if (!prompt) { toast('Escribe la idea del video que quieres producir.'); return; }
  $('directorButton').disabled = true; $('directorMessage').textContent = 'El Director IA está desarrollando las escenas…';
  try {
    const result = await api('/api/director', { method: 'POST', body: JSON.stringify({ prompt }) });
    renderProject(result.project);
    $('directorMessage').textContent = result.mode === 'openai' ? 'Storyboard creado con IA conectada.' : 'Storyboard de ejemplo creado en modo local. Configura la API para planes más personalizados.';
    appendMessage('assistant', result.plan.reply, result.mode);
    if (result.renderStarted || result.renderBusy) pollRender();
    toast('Storyboard creado y guardado.');
  } catch (e) { $('directorMessage').textContent = e.message; toast(e.message); }
  finally { $('directorButton').disabled = false; }
}
async function showDiagnostics() {
  $('diagnosticsModal').hidden = false;
  $('diagnosticsOutput').textContent = 'Comprobando dependencias, carpeta de salida y motor gráfico…';
  $('refreshDiagnosticsButton').disabled = true;
  try {
    const report = await api('/api/diagnostics');
    const lines = [
      `ANIMATION STUDIO AI ${report.appVersion}`,
      `Node.js: ${report.node}`,
      `Sistema: ${report.platform}`,
      `Motor gráfico preferido: ${report.preferredGraphics.join(' → ')}`,
      `Carpeta de salida escribible: ${report.outputDirectoryWritable ? 'Sí' : 'No'}`,
      `Vista previa anterior disponible: ${report.previewExists ? 'Sí' : 'No'}`,
      '',
      'DEPENDENCIAS',
      ...Object.entries(report.dependencies).map(([name, status]) => `${name}: ${status}`),
      '',
      'ÚLTIMO RENDER',
      `Estado: ${report.lastRender.stage || 'Listo'}`,
      `Progreso: ${report.lastRender.progress ?? 0}%`,
      `Motor utilizado: ${report.lastRender.renderer || 'Todavía no se ha seleccionado'}`,
      report.lastRender.error ? `Error: ${report.lastRender.error}` : 'Error: ninguno registrado',
      report.lastRender.technicalError ? `\nDetalles:\n${report.lastRender.technicalError}` : '',
    ].filter(Boolean);
    $('diagnosticsOutput').textContent = lines.join('\n');
  } catch (error) {
    $('diagnosticsOutput').textContent = `No se pudo completar el diagnóstico: ${error.message}`;
  } finally {
    $('refreshDiagnosticsButton').disabled = false;
  }
}

async function loadVersions() {
  const list = $('versionsList'); list.innerHTML = '<div class="storyboard-empty">Cargando versiones…</div>';
  $('versionsModal').hidden = false;
  try {
    const versions = await api('/api/versions');
    if (!versions.length) { list.innerHTML = '<div class="storyboard-empty">Aún no hay versiones anteriores. Se crearán automáticamente al editar.</div>'; return; }
    list.innerHTML = versions.map((version) => `<article class="version-item"><div><strong>${escapeHtml(version.label)}</strong><p>${escapeHtml(version.title || version.projectName || 'Proyecto')}</p><small>${new Date(version.createdAt).toLocaleString('es-MX')}</small></div><button class="button button-secondary" data-restore-version="${escapeHtml(version.id)}" type="button">Restaurar</button></article>`).join('');
  } catch (e) { list.innerHTML = `<div class="storyboard-empty">${escapeHtml(e.message)}</div>`; }
}
async function restoreVersion(id) {
  if (!confirm('¿Restaurar esta versión? La versión actual se conservará en el historial.')) return;
  try {
    const result = await api('/api/versions/restore', { method: 'POST', body: JSON.stringify({ id }) });
    renderProject(result.project); $('versionsModal').hidden = true;
    if (result.renderStarted || result.renderBusy) pollRender();
    toast('Versión restaurada.');
  } catch (e) { toast(e.message); }
}
async function init() {
  try {
    const [project, history] = await Promise.all([api('/api/project'), api('/api/history')]);
    renderProject(project);
    history.forEach(item => appendMessage(item.role, item.content, item.mode));
    showEmptyChat();
    await refreshStatus();
    const s = await api('/api/status'); if (s.render.running) pollRender();
  } catch (e) { toast(`No se pudo cargar el estudio: ${e.message}`); }
}
$('chatForm').addEventListener('submit', (e) => { e.preventDefault(); sendMessage($('chatInput').value); });
$('chatInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('chatForm').requestSubmit(); } });
$('saveButton').addEventListener('click', applyForm);
$('applyButton').addEventListener('click', async () => { await applyForm(); });
$('accentInput').addEventListener('input', () => $('accentValue').textContent = $('accentInput').value.toUpperCase());
$('renderButton').addEventListener('click', async () => {
  try { await applyForm(); await api('/api/render', { method: 'POST', body: '{}' }); updateRenderProgress({ running: true, progress: 0, stage: 'Preparando el proyecto', stageDetail: 'Organizando escenas, recursos y composición' }); pollRender(); }
  catch (e) { toast(e.message); }
});
$('suggestions').addEventListener('click', (e) => { const btn = e.target.closest('[data-prompt]'); if (btn) sendMessage(btn.dataset.prompt); });
$('clearChatButton').addEventListener('click', () => { $('chatMessages').innerHTML = ''; showEmptyChat(); toast('La conversación visible se limpió. El historial guardado permanece.'); });
$('projectsNav').addEventListener('click', () => toast('La biblioteca de varios proyectos será parte de la siguiente etapa. El proyecto actual ya se guarda automáticamente.'));
$('directorButton').addEventListener('click', createStoryboard);
$('versionsButton').addEventListener('click', loadVersions);
$('closeVersionsButton').addEventListener('click', () => $('versionsModal').hidden = true);
$('versionsModal').addEventListener('click', (e) => { if (e.target === $('versionsModal')) $('versionsModal').hidden = true; });
$('versionsList').addEventListener('click', (e) => { const btn = e.target.closest('[data-restore-version]'); if (btn) restoreVersion(btn.dataset.restoreVersion); });
$('diagnosticsButton').addEventListener('click', showDiagnostics);
$('closeDiagnosticsButton').addEventListener('click', () => $('diagnosticsModal').hidden = true);
$('refreshDiagnosticsButton').addEventListener('click', showDiagnostics);
$('diagnosticsModal').addEventListener('click', (e) => { if (e.target === $('diagnosticsModal')) $('diagnosticsModal').hidden = true; });
init();
