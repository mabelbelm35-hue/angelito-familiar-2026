/* Angelito Familiar - cliente web.
 * No se incluye ninguna clave secreta de Supabase en este archivo.
 * Las claves privadas de participantes se cifran en el navegador con su contraseña.
 */
const CONFIG = {
  supabaseUrl: "https://xsihhkgftwastivtqtxc.supabase.co",
  publishableKey: "sb_publishable_QyjYD9RW-ox9jrmjxXymQQ_1n4ngkNU",
  functionName: "angelito"
};

const app = document.getElementById("app");
const toast = document.getElementById("toast");
const q = new URLSearchParams(window.location.search);
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[ch]));
}
function baseUrl() {
  return window.location.origin + window.location.pathname;
}
function randomToken(bytes = 32) {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return [...data].map(v => v.toString(16).padStart(2, "0")).join("");
}
function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, "0")).join("");
}
function assertConfigured() {
  if (CONFIG.supabaseUrl.includes("PON_AQUI") || CONFIG.publishableKey.includes("PON_AQUI")) {
    throw new Error("La página todavía no está conectada a Supabase. Sigue primero los pasos de configuración del archivo LEEME.md.");
  }
}
async function api(action, payload = {}) {
  assertConfigured();
  const response = await fetch(`${CONFIG.supabaseUrl}/functions/v1/${CONFIG.functionName}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": CONFIG.publishableKey
    },
    body: JSON.stringify({ action, ...payload })
  });
  let data;
  try { data = await response.json(); } catch { throw new Error("El servidor devolvió una respuesta que no pudimos leer."); }
  if (!response.ok || data.error) throw new Error(data.error || `Error del servidor (${response.status}).`);
  return data;
}
function setLoading(title = "Procesando...", detail = "Un momento, por favor.") {
  app.innerHTML = `<section class="panel center-card"><div class="spinner"></div><h1>${escapeHtml(title)}</h1><p class="section-copy">${escapeHtml(detail)}</p></section>`;
}
function showError(message, title = "No pudimos completar este paso") {
  app.innerHTML = `<section class="panel center-card"><div class="center-mark">!</div><h1>${escapeHtml(title)}</h1><div class="error-card">${escapeHtml(message)}</div><button class="btn ghost" id="go-home">Volver al inicio</button></section>`;
  document.getElementById("go-home")?.addEventListener("click", () => { history.replaceState({}, "", baseUrl()); boot(); });
}
function renderHome() {
  app.innerHTML = `
    <section class="panel hero">
      <div class="eyebrow">✦ Navidad en familia · 2026</div>
      <h1>Un regalo, una sorpresa,<br>un momento para compartir.</h1>
      <p>Organiza el angelito familiar desde cualquier lugar. Añade a todos, define las reglas y deja que el sorteo haga su magia.</p>
      <span class="hero-sparkle">✧ ✦ ✧</span>
    </section>
    <section class="panel content-card">
      <span class="step-tag">✦ Empezar</span>
      <h2 class="section-title" style="margin-top:14px">Crea el angelito de tu familia</h2>
      <p class="section-copy">Primero crea el sorteo. Después podrás añadir nombres, indicar quién no puede tocarle a quién y compartir las invitaciones privadas.</p>
      <form id="create-form">
        <div class="field">
          <label for="event-name">Nombre del sorteo</label>
          <input id="event-name" maxlength="70" value="Angelito Familiar 2026" required>
        </div>
        <button class="btn block" type="submit">Crear nuestro angelito <span>→</span></button>
      </form>
      <div class="privacy-note"><span class="privacy-icon">♧</span><p><strong>Privacidad primero.</strong> No habrá una lista de resultados para la organizadora. Cada participante creará una contraseña propia que cifra su clave privada; solo esa persona podrá descifrar su asignación. Si olvida su contraseña, no podremos recuperarla.</p></div>
    </section>`;
  document.getElementById("create-form").addEventListener("submit", createEvent);
}
async function createEvent(e) {
  e.preventDefault();
  const name = document.getElementById("event-name").value.trim();
  if (!name) return showToast("Escribe un nombre para el sorteo.");
  setLoading("Creando el angelito", "Estamos preparando el espacio privado de tu familia.");
  try {
    const adminKey = randomToken(32);
    const result = await api("create_event", { event_name: name, admin_key: adminKey });
    localStorage.setItem(`angelito.admin.${result.event_id}`, adminKey);
    localStorage.setItem("angelito.last_event", result.event_id);
    history.replaceState({}, "", `${baseUrl()}?admin=${encodeURIComponent(result.event_id)}`);
    await renderAdmin(result.event_id);
    showToast("¡El sorteo está creado!");
  } catch (err) { showError(err.message); }
}
function getAdminKey(eventId) { return localStorage.getItem(`angelito.admin.${eventId}`); }
function renderAdminShell(eventId, eventName, status) {
  const isDrawn = status === "drawn";
  const isDrawing = status === "drawing";
  app.innerHTML = `
    <section class="panel content-card">
      <div class="dashboard-head">
        <div><span class="step-tag">✦ Panel de organización</span><h1>${escapeHtml(eventName)}</h1><p class="section-copy" style="margin:0">Prepara participantes y reglas. Los resultados no se mostrarán en este panel.</p></div>
        <span class="status-pill ${isDrawn ? "done" : ""}">${isDrawn ? "Sorteo realizado" : isDrawing ? "Sorteo en curso" : "En preparación"}</span>
      </div>
      <div class="link-card" style="margin-top:18px">
        <div class="link-card-top"><strong>Tu clave de organización</strong><button id="copy-admin-key" class="btn small secondary">Copiar clave</button></div>
        <div class="helper" style="margin-top:7px">Guárdala fuera de este navegador por si necesitas recuperar el panel desde otro dispositivo. No permite consultar los resultados.</div>
      </div>
      <div class="divider"></div>
      <section>
        <div class="section-head"><h2>01 · Participantes</h2><span class="counter" id="participant-counter">Cargando...</span></div>
        <form id="add-people-form">
          <div class="field"><label for="participant-names">Nombres (uno por línea)</label><textarea id="participant-names" placeholder="María\nJuan\nPedro\nAna" ${status !== "setup" ? "disabled" : ""}></textarea><span class="helper">Usa el nombre por el que tu familia reconoce a cada persona. Evita repetir nombres.</span></div>
          <button class="btn" type="submit" ${status !== "setup" ? "disabled" : ""}>Añadir participantes +</button>
        </form>
        <div id="participant-list" class="participant-list" style="margin-top:15px"><div class="empty-state">Cargando participantes...</div></div>
      </section>
      <div class="divider"></div>
      <section>
        <div class="section-head"><h2>02 · Restricciones</h2><span class="counter">Reglas mutuas</span></div>
        <p class="section-copy">Añade parejas de personas que no deben tocarse entre sí. La regla se aplica en ambas direcciones.</p>
        <form id="rule-form" class="rule-form">
          <div class="field"><label for="rule-a">Esta persona</label><select id="rule-a" required ${status !== "setup" ? "disabled" : ""}><option value="">Seleccionar...</option></select></div>
          <div class="field"><label for="rule-b">No puede tocarle</label><select id="rule-b" required ${status !== "setup" ? "disabled" : ""}><option value="">Seleccionar...</option></select></div>
          <button class="btn" type="submit" ${status !== "setup" ? "disabled" : ""}>Añadir regla</button>
        </form>
        <div id="rule-list" style="margin-top:12px"><div class="empty-state">Todavía no hay restricciones.</div></div>
      </section>
      <div class="divider"></div>
      <section id="draw-section"></section>
      <div class="info-strip">Consejo: envía cada invitación directamente a la persona correspondiente. Cuando la abra, deberá crear una contraseña privada y guardar su enlace personal para volver a consultar el resultado.</div>
    </section>`;
  document.getElementById("add-people-form").addEventListener("submit", e => addPeople(e, eventId));
  document.getElementById("rule-form").addEventListener("submit", e => addRule(e, eventId));
}
async function renderAdmin(eventId) {
  const key = getAdminKey(eventId);
  if (!key) {
    app.innerHTML = `<section class="panel center-card"><div class="center-mark">✦</div><h1>Volver a tu sorteo</h1><p class="section-copy">Introduce la clave privada de organización que guardaste al crear el angelito.</p><form id="recover-form"><div class="field"><label for="admin-key">Clave de organización</label><input id="admin-key" type="password" autocomplete="off" required></div><button class="btn block">Continuar</button></form></section>`;
    document.getElementById("recover-form").addEventListener("submit", async e => {
      e.preventDefault();
      const entered = document.getElementById("admin-key").value.trim();
      try { await api("list_admin", { event_id: eventId, admin_key: entered }); localStorage.setItem(`angelito.admin.${eventId}`, entered); await renderAdmin(eventId); }
      catch (err) { showToast(err.message); }
    });
    return;
  }
  setLoading("Abriendo tu panel", "Consultando participantes y reglas.");
  try {
    const data = await api("list_admin", { event_id: eventId, admin_key: key });
    localStorage.setItem("angelito.last_event", eventId);
    renderAdminShell(eventId, data.event_name, data.status);
    document.getElementById("copy-admin-key")?.addEventListener("click", () => copyText(key, "Clave de organización copiada. Guárdala en un lugar seguro."));
    renderParticipants(eventId, data.participants, data.status);
    renderRules(eventId, data.participants, data.exclusions, data.status);
    renderDrawSection(eventId, data.participants, data.status);
  } catch (err) { showError(err.message, "No se pudo abrir el panel"); }
}
function inviteStoreKey(eventId) { return `angelito.invites.${eventId}`; }
function readInvites(eventId) { try { return JSON.parse(localStorage.getItem(inviteStoreKey(eventId)) || "{}"); } catch { return {}; } }
function writeInvites(eventId, entries) { localStorage.setItem(inviteStoreKey(eventId), JSON.stringify(entries)); }
function participantAccessUrl(id) { return `${baseUrl()}?p=${encodeURIComponent(id)}`; }
function invitationUrl(id, token) { return `${baseUrl()}?join=${encodeURIComponent(id)}&invite=${encodeURIComponent(token)}`; }
function renderParticipants(eventId, people, status) {
  const counter = document.getElementById("participant-counter");
  counter.textContent = `${people.length} participante${people.length === 1 ? "" : "s"}`;
  const list = document.getElementById("participant-list");
  if (!people.length) { list.innerHTML = `<div class="empty-state">Todavía no has añadido a nadie. Puedes introducir varios nombres a la vez.</div>`; return; }
  const invites = readInvites(eventId);
  list.innerHTML = people.map(person => {
    const joined = Boolean(person.joined_at);
    const invite = invites[person.id];
    const url = joined ? participantAccessUrl(person.id) : invite ? invitationUrl(person.id, invite) : "";
    const button = url ? `<button class="btn small secondary copy-person-link" data-url="${escapeHtml(url)}">${joined ? "Copiar enlace personal" : "Copiar invitación"}</button>` : "";
    const editControls = status !== "setup" ? "" : `<div class="inline-actions" style="margin:0"><button class="btn small ghost rename-person" data-id="${person.id}" data-name="${escapeHtml(person.name)}">Editar</button><button class="btn small danger delete-person" data-id="${person.id}" data-name="${escapeHtml(person.name)}">Quitar</button></div>`;
    return `<div class="participant"><div class="person"><div class="avatar">${escapeHtml(person.name.trim().charAt(0).toUpperCase())}</div><div><div class="person-name">${escapeHtml(person.name)}</div><div class="person-status">${joined ? "✓ Inscripción completada" : "Esperando que se inscriba"}</div></div></div><div class="inline-actions" style="margin:0;justify-content:flex-end">${button}${editControls}</div></div>`;
  }).join("");
  list.querySelectorAll(".copy-person-link").forEach(button => button.addEventListener("click", () => copyText(button.dataset.url, "Enlace copiado.")));
  list.querySelectorAll(".rename-person").forEach(button => button.addEventListener("click", async () => {
    const updatedName = window.prompt("Nuevo nombre para este participante:", button.dataset.name);
    if (updatedName === null) return;
    const cleanName = updatedName.trim();
    if (!cleanName) return showToast("El nombre no puede quedar vacío.");
    try { await api("rename_participant", { event_id: eventId, admin_key: getAdminKey(eventId), participant_id: button.dataset.id, new_name: cleanName }); await renderAdmin(eventId); showToast("Nombre actualizado."); }
    catch (err) { showToast(err.message); }
  }));
  list.querySelectorAll(".delete-person").forEach(button => button.addEventListener("click", async () => {
    if (!window.confirm(`¿Quitar a ${button.dataset.name} del sorteo? Su invitación dejará de funcionar.`)) return;
    try { await api("delete_participant", { event_id: eventId, admin_key: getAdminKey(eventId), participant_id: button.dataset.id }); await renderAdmin(eventId); showToast("Participante eliminado."); }
    catch (err) { showToast(err.message); }
  }));
  if (status === "drawn") list.insertAdjacentHTML("beforeend", `<p class="helper">Los enlaces personales siguen funcionando. El enlace de invitación deja de funcionar después de inscribirse.</p>`);
}
async function addPeople(e, eventId) {
  e.preventDefault();
  const input = document.getElementById("participant-names");
  const names = input.value.split(/\r?\n/).map(v => v.trim()).filter(Boolean);
  if (!names.length) return showToast("Escribe al menos un nombre.");
  if (new Set(names.map(n => n.toLocaleLowerCase("es"))).size !== names.length) return showToast("Hay nombres repetidos en la lista.");
  try {
    const result = await api("add_participants", { event_id: eventId, admin_key: getAdminKey(eventId), names });
    const invites = readInvites(eventId);
    result.participants.forEach(p => { invites[p.id] = p.invite_token; });
    writeInvites(eventId, invites);
    input.value = "";
    await renderAdmin(eventId);
    showToast(`${result.participants.length} participante(s) añadido(s).`);
  } catch (err) { showToast(err.message); }
}
async function addRule(e, eventId) {
  e.preventDefault();
  const a = document.getElementById("rule-a").value;
  const b = document.getElementById("rule-b").value;
  if (!a || !b) return showToast("Selecciona a las dos personas.");
  if (a === b) return showToast("Una persona no puede excluirse a sí misma.");
  try { await api("add_exclusion", { event_id: eventId, admin_key: getAdminKey(eventId), person_a: a, person_b: b }); await renderAdmin(eventId); showToast("Restricción añadida."); }
  catch (err) { showToast(err.message); }
}
function renderRules(eventId, people, exclusions, status) {
  const a = document.getElementById("rule-a");
  const b = document.getElementById("rule-b");
  for (const select of [a,b]) {
    const previous = select.value;
    select.innerHTML = `<option value="">Seleccionar...</option>` + people.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join("");
    if (people.some(p => p.id === previous)) select.value = previous;
  }
  const list = document.getElementById("rule-list");
  if (!exclusions.length) { list.innerHTML = `<div class="empty-state">Todavía no hay restricciones. Por ejemplo: madre ↔ hijo.</div>`; return; }
  const names = Object.fromEntries(people.map(p => [p.id,p.name]));
  list.innerHTML = exclusions.map(rule => `<div class="rule-row"><span><b>${escapeHtml(names[rule.person_a] || "Participante")}</b> <span style="color:#a7a99f">↔</span> <b>${escapeHtml(names[rule.person_b] || "Participante")}</b></span>${status === "drawn" ? "" : `<button class="btn small danger remove-rule" data-a="${rule.person_a}" data-b="${rule.person_b}">Quitar</button>`}</div>`).join("");
  list.querySelectorAll(".remove-rule").forEach(button => button.addEventListener("click", async () => {
    try { await api("remove_exclusion", { event_id: eventId, admin_key: getAdminKey(eventId), person_a: button.dataset.a, person_b: button.dataset.b }); await renderAdmin(eventId); showToast("Restricción eliminada."); }
    catch (err) { showToast(err.message); }
  }));
}
function renderDrawSection(eventId, people, status) {
  const section = document.getElementById("draw-section");
  const enrolled = people.filter(p => p.joined_at).length;
  if (status === "drawing") {
    section.innerHTML = `<div class="draw-box"><h2>Sorteo en curso</h2><p>El servidor está procesando las asignaciones privadas. Actualiza el panel en un momento.</p></div>`;
    return;
  }
  if (status === "drawn") {
    section.innerHTML = `<div class="success-box"><div class="success-icon">✧</div><h2>¡El sorteo está hecho!</h2><p>Las asignaciones se guardaron cifradas para cada participante. Este panel no tiene una lista de resultados y no puede mostrártelos.</p></div>`;
    return;
  }
  const ready = people.length >= 2 && enrolled === people.length;
  section.innerHTML = `<div class="draw-box"><h2>03 · Realizar el sorteo</h2><p>El sorteo solo estará disponible cuando haya al menos dos participantes y todos hayan completado su inscripción con su contraseña privada.</p><p class="${ready ? "" : "warning"}">${people.length} participantes añadidos · ${enrolled} de ${people.length} inscritos.</p><button id="draw-button" class="btn block" ${ready ? "" : "disabled"}>Sortear los angelitos ✦</button><span class="helper" style="display:block;margin-top:10px">Esta acción no se puede deshacer. Revisa los nombres y las restricciones antes de continuar.</span></div>`;
  document.getElementById("draw-button").addEventListener("click", async () => {
    const confirmed = window.confirm("¿Confirmas que todos los nombres y restricciones están correctos? El sorteo se realizará una sola vez y no podrás ver los resultados.");
    if (!confirmed) return;
    setLoading("Sorteando...", "Buscando una distribución que respete todas las reglas.");
    try { await api("draw", { event_id: eventId, admin_key: getAdminKey(eventId) }); await renderAdmin(eventId); showToast("¡Sorteo realizado!"); }
    catch (err) { await renderAdmin(eventId); showToast(err.message); }
  });
}
async function copyText(text, success = "Copiado.") {
  try { await navigator.clipboard.writeText(text); showToast(success); }
  catch { window.prompt("Copia este enlace:", text); }
}

async function deriveAesKey(passphrase, salt) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function encryptPrivateJwk(privateJwk, passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const plain = new TextEncoder().encode(JSON.stringify(privateJwk));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
  return { private_key_ciphertext: toBase64(cipher), private_key_salt: toBase64(salt), private_key_iv: toBase64(iv) };
}
async function decryptPrivateJwk(record, passphrase) {
  const salt = new Uint8Array(fromBase64(record.private_key_salt));
  const iv = new Uint8Array(fromBase64(record.private_key_iv));
  const cipher = fromBase64(record.private_key_ciphertext);
  const key = await deriveAesKey(passphrase, salt);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher);
  return JSON.parse(new TextDecoder().decode(plain));
}
async function enrollParticipant(id, invite) {
  setLoading("Preparando tu enlace privado", "Tu clave de acceso se protegerá en este dispositivo.");
  try {
    const meta = await api("get_invitation", { participant_id: id, invite_token: invite });
    app.innerHTML = `
      <section class="panel center-card">
        <div class="center-mark">✦</div><span class="step-tag">Invitación personal</span>
        <h1>¡Hola, ${escapeHtml(meta.name)}!</h1>
        <p class="section-copy">Te han invitado a <strong>${escapeHtml(meta.event_name)}</strong>. Antes del sorteo, crea una contraseña que solo tú conozcas. La necesitarás para descubrir y volver a consultar tu resultado.</p>
        <form id="enroll-form" style="text-align:left">
          <div class="field"><label for="passphrase">Tu contraseña privada</label><input id="passphrase" type="password" minlength="12" autocomplete="new-password" required placeholder="Mínimo 12 caracteres"></div>
          <div class="field"><label for="passphrase-confirm">Repite la contraseña</label><input id="passphrase-confirm" type="password" minlength="12" autocomplete="new-password" required></div>
          <p class="helper">No compartas esta contraseña. No se envía al servidor ni se puede recuperar si la olvidas. Usa al menos 12 caracteres; una frase privada fácil de recordar es ideal.</p>
          <button class="btn block" type="submit">Crear mi acceso privado</button>
        </form>
      </section>`;
    document.getElementById("enroll-form").addEventListener("submit", async e => {
      e.preventDefault();
      const password = document.getElementById("passphrase").value;
      const confirm = document.getElementById("passphrase-confirm").value;
      if (password.length < 12) return showToast("Usa al menos 12 caracteres; una frase privada es mejor.");
      if (password !== confirm) return showToast("Las contraseñas no coinciden.");
      setLoading("Protegiendo tu acceso", "Generando tu clave privada. Nadie más podrá descifrarla sin tu contraseña.");
      try {
        const pair = await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 3072, publicExponent: new Uint8Array([1,0,1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]);
        const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
        const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
        const encrypted = await encryptPrivateJwk(privateJwk, password);
        await api("enroll", { participant_id: id, invite_token: invite, public_key: publicJwk, ...encrypted });
        history.replaceState({}, "", `${baseUrl()}?p=${encodeURIComponent(id)}`);
        renderEnrolled(id);
      } catch (err) { showError(err.message, "No se pudo completar tu inscripción"); }
    });
  } catch (err) { showError(err.message, "Esta invitación no está disponible"); }
}
async function renderEnrolled(id) {
  const url = participantAccessUrl(id);
  app.innerHTML = `<section class="panel center-card"><div class="center-mark">✓</div><span class="step-tag">Acceso creado</span><h1>¡Ya estás dentro!</h1><p class="section-copy">Guarda este enlace personal. Podrás abrirlo varias veces para consultar quién te tocó cuando la organizadora realice el sorteo.</p><div class="link-card"><div class="link-card-top"><strong>Tu enlace privado</strong><button id="copy-my-link" class="btn small secondary">Copiar enlace</button></div><div class="link-url">${escapeHtml(url)}</div></div><p class="warning" style="text-align:left">No olvides tu contraseña. El enlace no es suficiente para descifrar tu resultado.</p><button id="open-my-link" class="btn block">Ir a mi página</button></section>`;
  document.getElementById("copy-my-link").addEventListener("click", () => copyText(url, "Tu enlace quedó copiado. Guárdalo en tus favoritos."));
  document.getElementById("open-my-link").addEventListener("click", () => renderParticipant(id));
}
async function renderParticipant(id) {
  setLoading("Abriendo tu espacio", "Comprobando si el sorteo ya está listo.");
  try {
    const data = await api("get_result", { participant_id: id });
    if (data.status !== "drawn") {
      app.innerHTML = `<section class="panel center-card"><div class="center-mark">✧</div><span class="step-tag">${escapeHtml(data.event_name)}</span><h1>Tu sorpresa está en camino</h1><p class="section-copy">Hola, ${escapeHtml(data.name)}. Ya estás inscrito. Cuando se realice el sorteo, vuelve a abrir este mismo enlace para descubrir quién te tocó.</p><div class="info-strip">No tienes que hacer nada más por ahora. Conserva este enlace y recuerda tu contraseña privada.</div></section>`;
      return;
    }
    app.innerHTML = `
      <section class="panel center-card">
        <div class="center-mark">✦</div><span class="step-tag">${escapeHtml(data.event_name)}</span>
        <h1>Tu angelito está listo</h1>
        <p class="section-copy">Hola, ${escapeHtml(data.name)}. Introduce tu contraseña privada para descubrir quién te tocó.</p>
        <form id="reveal-form" style="text-align:left">
          <div class="field"><label for="result-password">Tu contraseña privada</label><input id="result-password" type="password" autocomplete="current-password" required placeholder="La contraseña que creaste"></div>
          <button class="btn block" type="submit">Descubrir mi angelito ✦</button>
        </form>
        <div id="result-area"></div>
        <div class="info-strip">Puedes volver a esta página tantas veces como quieras. Necesitarás el enlace y la misma contraseña.</div>
      </section>`;
    document.getElementById("reveal-form").addEventListener("submit", async e => {
      e.preventDefault();
      const password = document.getElementById("result-password").value;
      const button = e.currentTarget.querySelector("button");
      button.disabled = true; button.textContent = "Abriendo tu sorpresa...";
      try {
        const privateJwk = await decryptPrivateJwk(data, password);
        const privateKey = await crypto.subtle.importKey("jwk", privateJwk, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]);
        const plain = await crypto.subtle.decrypt({ name: "RSA-OAEP" }, privateKey, fromBase64(data.result_ciphertext));
        const recipient = new TextDecoder().decode(plain);
        document.getElementById("result-area").innerHTML = `<div class="result-ticket"><div class="tiny">Tu angelito es</div><div class="gift-name">${escapeHtml(recipient)}</div><div class="gift-caption">¡Que comience la sorpresa!</div></div><p class="helper">Guarda el secreto... ¡no se lo cuentes a nadie!</p>`;
        document.getElementById("reveal-form").classList.add("hidden");
      } catch {
        button.disabled = false; button.textContent = "Descubrir mi angelito ✦";
        showToast("La contraseña no es correcta. Inténtalo de nuevo.");
      }
    });
  } catch (err) { showError(err.message, "No se pudo abrir tu enlace"); }
}
async function boot() {
  if (q.has("join")) {
    const id = q.get("join"), invite = q.get("invite");
    if (!id || !invite) return showError("Falta información en el enlace de invitación.");
    return enrollParticipant(id, invite);
  }
  if (q.has("p")) {
    const id = q.get("p");
    if (!id) return showError("El enlace personal no es válido.");
    return renderParticipant(id);
  }
  if (q.has("admin")) return renderAdmin(q.get("admin"));
  const last = localStorage.getItem("angelito.last_event");
  if (last && getAdminKey(last)) return renderAdmin(last);
  renderHome();
}
boot();
