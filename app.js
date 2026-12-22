/* Angelito Familiar: cliente web.
 * No se incluye ninguna clave secreta de Supabase en este archivo.
 * Las claves privadas se cifran en el navegador con la contraseña de cada participante.
 */
const CONFIG = {
  supabaseUrl: "https://xsihhkgftwastivtqtxc.supabase.co",
  publishableKey: "sb_publishable_QyjYD9RW-ox9jrmjxXymQQ_1n4ngkNU",
  functionName: "angelito"
};

const MAX_WISHLIST_LENGTH = 600;

const app = document.getElementById("app");
const toast = document.getElementById("toast");
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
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
function normalizeWishlist(text) {
  return String(text || "").replace(/\r\n/g, "\n").trim();
}
function draftWishlistKey(participantId) {
  return `angelito.draft_wishlist.${participantId}`;
}
function readDraftWishlist(participantId) {
  try { return localStorage.getItem(draftWishlistKey(participantId)) || ""; } catch { return ""; }
}
function writeDraftWishlist(participantId, value) {
  try {
    if (value) localStorage.setItem(draftWishlistKey(participantId), value);
    else localStorage.removeItem(draftWishlistKey(participantId));
  } catch { /* almacenamiento local opcional */ }
}
function bindCharCounter(textareaId, counterId) {
  const field = document.getElementById(textareaId);
  const counter = document.getElementById(counterId);
  if (!field || !counter) return;
  const update = () => { counter.textContent = `${field.value.length} / ${MAX_WISHLIST_LENGTH}`; };
  field.addEventListener("input", update);
  update();
}
function renderWishlistBody(rawText, personName) {
  const clean = normalizeWishlist(rawText);
  if (!clean) {
    return `<div class="empty-state"><strong>${escapeHtml(personName)} todavía no ha escrito sugerencias.</strong><br>Puedes volver a abrir tu enlace personal más adelante por si añade ideas de regalo.</div>`;
  }
  const lines = clean.split(/\n+/).map(line => line.replace(/^[-*•]\s*/, "").trim()).filter(Boolean);
  if (lines.length >= 2) {
    return `<ul class="wishlist-items">${lines.map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
  }
  return `<p class="wishlist-paragraph">${escapeHtml(clean)}</p>`;
}
function setFeedback(el, type, message) {
  if (!el) return;
  el.className = `status-feedback ${type}`;
  el.textContent = message;
  el.classList.remove("hidden");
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
  app.innerHTML = `<section class="panel center-card"><div class="spinner" aria-hidden="true"></div><h1>${escapeHtml(title)}</h1><p class="section-copy">${escapeHtml(detail)}</p></section>`;
}
function showError(message, title = "No pudimos completar este paso") {
  app.innerHTML = `<section class="panel center-card"><div class="center-mark" aria-hidden="true">!</div><h1>${escapeHtml(title)}</h1><div class="error-card">${escapeHtml(message)}</div><button class="btn ghost" id="go-home" type="button">Volver al inicio</button></section>`;
  document.getElementById("go-home")?.addEventListener("click", () => { history.replaceState({}, "", baseUrl()); boot(); });
}

function renderHome() {
  app.innerHTML = `
    <section class="panel hero">
      <div class="eyebrow">Intercambio navideño · 2026</div>
      <h1>Un regalo pensado para quien te toque.</h1>
      <p>Organiza el angelito familiar con invitaciones individuales, reglas de exclusión y una lista de deseos para que cada persona reciba algo que de verdad le ilusione.</p>
    </section>
    <section class="panel content-card">
      <span class="overline">Nuevo sorteo</span>
      <h2 class="section-title">Crea el angelito de tu familia</h2>
      <p class="section-copy">Configura el nombre del sorteo para empezar. Después podrás cargar a los participantes, definir quién no puede tocarle a quién y compartir cada invitación.</p>
      <form id="create-form">
        <div class="field">
          <label for="event-name">Nombre del sorteo</label>
          <input id="event-name" maxlength="70" value="Angelito Familiar 2026" required>
        </div>
        <button class="btn block" type="submit">Crear nuestro sorteo</button>
      </form>
      <div class="privacy-note"><p><strong>Privacidad garantizada.</strong> No existe una lista de asignaciones para quien organiza. Cada participante crea su propia contraseña para cifrar su clave privada en el navegador; solo esa persona puede descifrar quién le tocó y ver su lista de deseos.</p></div>
    </section>`;
  document.getElementById("create-form").addEventListener("submit", createEvent);
}

async function createEvent(e) {
  e.preventDefault();
  const name = document.getElementById("event-name").value.trim();
  if (!name) return showToast("Escribe un nombre para el sorteo.");
  setLoading("Creando el sorteo", "Estamos preparando el espacio privado de tu familia.");
  try {
    const adminKey = randomToken(32);
    const result = await api("create_event", { event_name: name, admin_key: adminKey });
    localStorage.setItem(`angelito.admin.${result.event_id}`, adminKey);
    localStorage.setItem("angelito.last_event", result.event_id);
    history.replaceState({}, "", `${baseUrl()}?admin=${encodeURIComponent(result.event_id)}`);
    await renderAdmin(result.event_id);
    showToast("El sorteo quedó creado.");
  } catch (err) { showError(err.message); }
}

function getAdminKey(eventId) { return localStorage.getItem(`angelito.admin.${eventId}`); }

function renderAdminShell(eventId, eventName, status) {
  const isDrawn = status === "drawn";
  const isDrawing = status === "drawing";
  app.innerHTML = `
    <section class="panel content-card">
      <div class="dashboard-head">
        <div>
          <span class="overline">Panel de organización</span>
          <h1>${escapeHtml(eventName)}</h1>
          <p class="section-copy" style="margin:0">Gestiona participantes y exclusiones. Las asignaciones del sorteo permanecen cifradas y no aparecen aquí.</p>
        </div>
        <span class="status-pill ${isDrawn ? "done" : ""}">${isDrawn ? "Sorteo realizado" : isDrawing ? "Sorteo en curso" : "En preparación"}</span>
      </div>
      <div class="link-card" style="margin-top:18px">
        <div class="link-card-top">
          <strong>Tu clave de organización</strong>
          <button id="copy-admin-key" class="btn small secondary" type="button">Copiar clave</button>
        </div>
        <p class="helper">Guárdala fuera de este navegador por si necesitas abrir este panel en otro dispositivo. No permite ver quién le tocó a cada persona.</p>
      </div>
      <div class="divider"></div>
      <section>
        <div class="section-head"><h2>01 · Participantes</h2><span class="counter" id="participant-counter">Cargando...</span></div>
        <form id="add-people-form">
          <div class="field">
            <label for="participant-names">Nombres (uno por línea)</label>
            <textarea id="participant-names" placeholder="Ej.:\nMaría\nJuan\nPedro\nAna" ${status !== "setup" ? "disabled" : ""}></textarea>
            <p class="helper">Escribe el nombre por el que tu familia identifica a cada persona, sin repetir nombres.</p>
          </div>
          <button class="btn" type="submit" ${status !== "setup" ? "disabled" : ""}>Añadir participantes</button>
        </form>
        <div id="participant-list" class="participant-list" style="margin-top:16px"><div class="empty-state">Consultando la lista de participantes...</div></div>
      </section>
      <div class="divider"></div>
      <section>
        <div class="section-head"><h2>02 · Restricciones</h2><span class="counter">Reglas mutuas</span></div>
        <p class="section-copy">Indica qué parejas no pueden regalarse entre sí. Cada restricción se aplica en ambos sentidos.</p>
        <form id="rule-form" class="rule-form">
          <div class="field"><label for="rule-a">Esta persona</label><select id="rule-a" required ${status !== "setup" ? "disabled" : ""}><option value="">Seleccionar...</option></select></div>
          <div class="field"><label for="rule-b">No puede tocarle a</label><select id="rule-b" required ${status !== "setup" ? "disabled" : ""}><option value="">Seleccionar...</option></select></div>
          <button class="btn" type="submit" ${status !== "setup" ? "disabled" : ""}>Añadir restricción</button>
        </form>
        <div id="rule-list" style="margin-top:12px"><div class="empty-state">Todavía no has configurado restricciones.</div></div>
      </section>
      <div class="divider"></div>
      <section id="draw-section"></section>
      <div class="info-strip">Envía cada invitación de forma individual. Al abrirla, cada familiar elegirá su contraseña, podrá anotar su lista de deseos y guardará su enlace personal para consultar el resultado.</div>
    </section>`;
  document.getElementById("add-people-form").addEventListener("submit", e => addPeople(e, eventId));
  document.getElementById("rule-form").addEventListener("submit", e => addRule(e, eventId));
}

async function renderAdmin(eventId) {
  const key = getAdminKey(eventId);
  if (!key) {
    app.innerHTML = `
      <section class="panel center-card">
        <div class="center-mark" aria-hidden="true">AF</div>
        <h1>Recuperar panel de organización</h1>
        <p class="section-copy">Introduce la clave de organización que guardaste cuando creaste este sorteo.</p>
        <form id="recover-form" style="text-align:left">
          <div class="field"><label for="admin-key">Clave de organización</label><input id="admin-key" type="password" autocomplete="off" required></div>
          <button class="btn block" type="submit">Abrir el panel</button>
        </form>
      </section>`;
    document.getElementById("recover-form").addEventListener("submit", async e => {
      e.preventDefault();
      const entered = document.getElementById("admin-key").value.trim();
      try {
        await api("list_admin", { event_id: eventId, admin_key: entered });
        localStorage.setItem(`angelito.admin.${eventId}`, entered);
        await renderAdmin(eventId);
      } catch (err) { showToast(err.message); }
    });
    return;
  }
  setLoading("Abriendo el panel", "Consultando participantes y restricciones.");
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

function formatParticipantStatus(person) {
  if (!person.joined_at) return "Pendiente de inscribirse";
  if (typeof person.has_wishlist === "boolean") {
    return person.has_wishlist
      ? "Inscripción completada · Lista de deseos lista"
      : "Inscripción completada · Sin lista de deseos aún";
  }
  return "Inscripción completada";
}

function renderParticipants(eventId, people, status) {
  const counter = document.getElementById("participant-counter");
  counter.textContent = `${people.length} participante${people.length === 1 ? "" : "s"}`;
  const list = document.getElementById("participant-list");
  if (!people.length) {
    list.innerHTML = `<div class="empty-state">Todavía no hay participantes. Escribe los nombres arriba, uno por línea, y pulsa «Añadir participantes».</div>`;
    return;
  }
  const invites = readInvites(eventId);
  list.innerHTML = people.map(person => {
    const joined = Boolean(person.joined_at);
    const invite = invites[person.id];
    const url = joined ? participantAccessUrl(person.id) : invite ? invitationUrl(person.id, invite) : "";
    const button = url ? `<button class="btn small secondary copy-person-link" type="button" data-url="${escapeHtml(url)}">${joined ? "Copiar enlace personal" : "Copiar invitación"}</button>` : "";
    const editControls = status !== "setup" ? "" : `<button class="btn small ghost rename-person" type="button" data-id="${person.id}" data-name="${escapeHtml(person.name)}">Renombrar</button><button class="btn small danger delete-person" type="button" data-id="${person.id}" data-name="${escapeHtml(person.name)}">Quitar</button>`;
    return `<div class="participant"><div class="person"><div class="avatar" aria-hidden="true">${escapeHtml(person.name.trim().charAt(0).toUpperCase())}</div><div><div class="person-name">${escapeHtml(person.name)}</div><div class="person-status">${escapeHtml(formatParticipantStatus(person))}</div></div></div><div class="inline-actions participant-actions">${button}${editControls}</div></div>`;
  }).join("");
  list.querySelectorAll(".copy-person-link").forEach(button => button.addEventListener("click", () => copyText(button.dataset.url, "Enlace copiado al portapapeles.")));
  list.querySelectorAll(".rename-person").forEach(button => button.addEventListener("click", async () => {
    const updatedName = window.prompt("Nuevo nombre para este participante:", button.dataset.name);
    if (updatedName === null) return;
    const cleanName = updatedName.trim();
    if (!cleanName) return showToast("El nombre no puede quedar vacío.");
    try {
      await api("rename_participant", { event_id: eventId, admin_key: getAdminKey(eventId), participant_id: button.dataset.id, new_name: cleanName });
      await renderAdmin(eventId);
      showToast("Nombre actualizado.");
    } catch (err) { showToast(err.message); }
  }));
  list.querySelectorAll(".delete-person").forEach(button => button.addEventListener("click", async () => {
    if (!window.confirm(`¿Quitar a ${button.dataset.name} del sorteo? Su invitación dejará de funcionar.`)) return;
    try {
      await api("delete_participant", { event_id: eventId, admin_key: getAdminKey(eventId), participant_id: button.dataset.id });
      await renderAdmin(eventId);
      showToast("Participante eliminado.");
    } catch (err) { showToast(err.message); }
  }));
  if (status === "drawn") {
    list.insertAdjacentHTML("beforeend", `<p class="helper">Los enlaces personales siguen activos para consultar el resultado y actualizar la propia lista de deseos.</p>`);
  }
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
  if (a === b) return showToast("Selecciona dos personas distintas.");
  try {
    await api("add_exclusion", { event_id: eventId, admin_key: getAdminKey(eventId), person_a: a, person_b: b });
    await renderAdmin(eventId);
    showToast("Restricción guardada.");
  } catch (err) { showToast(err.message); }
}

function renderRules(eventId, people, exclusions, status) {
  const a = document.getElementById("rule-a");
  const b = document.getElementById("rule-b");
  for (const select of [a, b]) {
    const previous = select.value;
    select.innerHTML = `<option value="">Seleccionar...</option>` + people.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join("");
    if (people.some(p => p.id === previous)) select.value = previous;
  }
  const list = document.getElementById("rule-list");
  if (!exclusions.length) {
    list.innerHTML = `<div class="empty-state">Sin restricciones mutuas. Si hay parejas o familiares que no deban tocarse entre sí, selecciónalos arriba.</div>`;
    return;
  }
  const names = Object.fromEntries(people.map(p => [p.id, p.name]));
  list.innerHTML = exclusions.map(rule => `<div class="rule-row"><span><b>${escapeHtml(names[rule.person_a] || "Participante")}</b> y <b>${escapeHtml(names[rule.person_b] || "Participante")}</b> no se regalan entre sí</span>${status === "drawn" ? "" : `<button class="btn small danger remove-rule" type="button" data-a="${rule.person_a}" data-b="${rule.person_b}">Quitar</button>`}</div>`).join("");
  list.querySelectorAll(".remove-rule").forEach(button => button.addEventListener("click", async () => {
    try {
      await api("remove_exclusion", { event_id: eventId, admin_key: getAdminKey(eventId), person_a: button.dataset.a, person_b: button.dataset.b });
      await renderAdmin(eventId);
      showToast("Restricción eliminada.");
    } catch (err) { showToast(err.message); }
  }));
}

function renderDrawSection(eventId, people, status) {
  const section = document.getElementById("draw-section");
  const enrolled = people.filter(p => p.joined_at).length;
  if (status === "drawing") {
    section.innerHTML = `<div class="draw-box"><h2>Sorteo en curso</h2><p>El servidor está calculando y cifrando las asignaciones. Recarga el panel en unos segundos.</p></div>`;
    return;
  }
  if (status === "drawn") {
    section.innerHTML = `<div class="success-box"><h2>El sorteo ya fue realizado</h2><p>Cada asignación quedó cifrada con la clave pública de su participante. Nadie puede consultar la lista completa desde este panel.</p></div>`;
    return;
  }
  const ready = people.length >= 2 && enrolled === people.length;
  section.innerHTML = `
    <div class="draw-box">
      <h2>03 · Realizar el sorteo</h2>
      <p>El botón se habilita cuando haya al menos dos participantes y todos hayan creado su contraseña privada desde su invitación.</p>
      <p class="${ready ? "" : "warning"}">${people.length} participantes añadidos · ${enrolled} de ${people.length} inscritos.</p>
      <button id="draw-button" class="btn block" type="button" ${ready ? "" : "disabled"}>Realizar el sorteo</button>
      <p class="helper">Esta acción se ejecuta una sola vez. Revisa nombres y restricciones antes de confirmar.</p>
    </div>`;
  document.getElementById("draw-button").addEventListener("click", async () => {
    const confirmed = window.confirm("¿Confirmas que todos los nombres y restricciones están correctos? El sorteo se realiza una sola vez y los resultados serán privados.");
    if (!confirmed) return;
    setLoading("Realizando el sorteo", "Buscando una asignación válida que cumpla todas las restricciones.");
    try {
      await api("draw", { event_id: eventId, admin_key: getAdminKey(eventId) });
      await renderAdmin(eventId);
      showToast("Sorteo realizado.");
    } catch (err) {
      await renderAdmin(eventId);
      showToast(err.message);
    }
  });
}

async function copyText(text, success = "Copiado.") {
  try { await navigator.clipboard.writeText(text); showToast(success); }
  catch { window.prompt("Copia este texto:", text); }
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
async function signWishlistPayload(privateJwk, participantId, timestamp, wishlist) {
  // Se retiran alg y key_ops del JWK RSA-OAEP para firmar con el mismo par RSA mediante RSA-PSS.
  const { alg: _alg, key_ops: _ops, ...cleanJwk } = privateJwk;
  const signKey = await crypto.subtle.importKey("jwk", cleanJwk, { name: "RSA-PSS", hash: "SHA-256" }, false, ["sign"]);
  const message = `angelito-wishlist:${participantId}:${timestamp}:${wishlist}`;
  const signature = await crypto.subtle.sign({ name: "RSA-PSS", saltLength: 32 }, signKey, new TextEncoder().encode(message));
  return toBase64(signature);
}
async function saveWishlistWithKey({ participantId, privateJwk, rawWishlist, feedbackEl, buttonEl, idleLabel }) {
  const wishlist = normalizeWishlist(rawWishlist);
  if (wishlist.length > MAX_WISHLIST_LENGTH) {
    setFeedback(feedbackEl, "err", `La lista de deseos no puede superar los ${MAX_WISHLIST_LENGTH} caracteres.`);
    return null;
  }
  buttonEl.disabled = true;
  buttonEl.textContent = "Guardando lista...";
  setFeedback(feedbackEl, "pending", "Guardando tus sugerencias de regalo...");
  try {
    const timestamp = Date.now();
    const signature = await signWishlistPayload(privateJwk, participantId, timestamp, wishlist);
    await api("save_wishlist", { participant_id: participantId, wishlist, timestamp, signature });
    writeDraftWishlist(participantId, "");
    const message = wishlist
      ? "Tu lista de deseos quedó guardada. Le aparecerá a la persona a la que le toques."
      : "Dejaste tu lista de deseos vacía. Puedes añadir ideas cuando quieras.";
    setFeedback(feedbackEl, "ok", message);
    showToast("Lista de deseos actualizada.");
    return wishlist;
  } catch (err) {
    writeDraftWishlist(participantId, wishlist);
    if (String(err.message || "").includes("Acción desconocida")) {
      setFeedback(feedbackEl, "err", "Guardamos tu borrador en este navegador, pero falta actualizar la función angelito en Supabase para que los demás puedan verla.");
    } else {
      setFeedback(feedbackEl, "err", err.message || "No se pudo guardar tu lista de deseos.");
    }
    return null;
  } finally {
    buttonEl.disabled = false;
    buttonEl.textContent = idleLabel;
  }
}

async function enrollParticipant(id, invite) {
  setLoading("Verificando tu invitación", "Preparando tu acceso privado en este dispositivo.");
  try {
    const meta = await api("get_invitation", { participant_id: id, invite_token: invite });
    app.innerHTML = `
      <section class="panel center-card">
        <div class="center-mark" aria-hidden="true">${escapeHtml(meta.name.trim().charAt(0).toUpperCase())}</div>
        <span class="overline">Invitación personal</span>
        <h1>Hola, ${escapeHtml(meta.name)}</h1>
        <p class="section-copy">Te invitaron a <strong>${escapeHtml(meta.event_name)}</strong>. Crea una contraseña que solo tú conozcas y, si quieres, deja de una vez tus ideas de regalo.</p>
        <form id="enroll-form" style="text-align:left">
          <div class="field">
            <label for="passphrase">Tu contraseña privada</label>
            <input id="passphrase" type="password" minlength="6" autocomplete="new-password" required placeholder="Mínimo 6 caracteres">
          </div>
          <div class="field">
            <label for="passphrase-confirm">Repite la contraseña</label>
            <input id="passphrase-confirm" type="password" minlength="6" autocomplete="new-password" required placeholder="Escribe la misma contraseña">
          </div>
          <div class="field">
            <div class="field-head">
              <label for="enroll-wishlist">Tu lista de deseos (opcional)</label>
              <span class="char-counter" id="enroll-wishlist-count">0 / ${MAX_WISHLIST_LENGTH}</span>
            </div>
            <textarea id="enroll-wishlist" maxlength="${MAX_WISHLIST_LENGTH}" placeholder="Ej.:\nUn libro de novela histórica\nCafé molido tueste medio\nUna taza térmica o calcetines talla M"></textarea>
            <p class="helper">Anota gustos, tallas o cosas que te harían ilusión. Le aparecerán a quien le toque regalarte, y podrás editarlas más adelante desde tu enlace personal.</p>
          </div>
          <p class="helper" style="margin-bottom:16px">No compartas tu contraseña. No se envía al servidor ni se puede recuperar si la olvidas.</p>
          <button class="btn block" type="submit">Crear mi acceso privado</button>
        </form>
      </section>`;
    bindCharCounter("enroll-wishlist", "enroll-wishlist-count");
    document.getElementById("enroll-form").addEventListener("submit", async e => {
      e.preventDefault();
      const password = document.getElementById("passphrase").value;
      const confirm = document.getElementById("passphrase-confirm").value;
      const wishlist = normalizeWishlist(document.getElementById("enroll-wishlist").value);
      if (password.length < 6) return showToast("Usa al menos 6 caracteres para tu contraseña.");
      if (password !== confirm) return showToast("Las contraseñas no coinciden.");
      if (wishlist.length > MAX_WISHLIST_LENGTH) return showToast(`La lista de deseos no puede superar los ${MAX_WISHLIST_LENGTH} caracteres.`);
      setLoading("Protegiendo tu acceso", "Generando tu clave cifrada y guardando tus preferencias.");
      try {
        const pair = await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]);
        const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
        const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
        const encrypted = await encryptPrivateJwk(privateJwk, password);
        const enrollRes = await api("enroll", { participant_id: id, invite_token: invite, public_key: publicJwk, wishlist, ...encrypted });
        if (wishlist && !enrollRes.wishlist_saved) writeDraftWishlist(id, wishlist);
        history.replaceState({}, "", `${baseUrl()}?p=${encodeURIComponent(id)}`);
        renderEnrolled(id, Boolean(wishlist && enrollRes.wishlist_saved));
      } catch (err) { showError(err.message, "No se pudo completar tu inscripción"); }
    });
  } catch (err) { showError(err.message, "Esta invitación no está disponible"); }
}

function renderEnrolled(id, hadSavedWishlist = false) {
  const url = participantAccessUrl(id);
  const wishlistNote = hadSavedWishlist
    ? "Tu lista de deseos ya quedó registrada. Podrás cambiarla cuando quieras desde tu enlace personal."
    : "Desde tu enlace personal también podrás añadir o actualizar tu lista de deseos en cualquier momento.";
  app.innerHTML = `
    <section class="panel center-card">
      <div class="center-mark" aria-hidden="true">OK</div>
      <span class="overline">Inscripción completada</span>
      <h1>Tu acceso privado está listo</h1>
      <p class="section-copy">Guarda este enlace personal. Te servirá para descubrir quién te tocó cuando se haga el sorteo y para editar tu lista de deseos.</p>
      <div class="link-card">
        <div class="link-card-top">
          <strong>Tu enlace personal</strong>
          <button id="copy-my-link" class="btn small secondary" type="button">Copiar enlace</button>
        </div>
        <div class="link-url">${escapeHtml(url)}</div>
      </div>
      <p class="helper" style="text-align:left;margin-top:12px">${escapeHtml(wishlistNote)}</p>
      <p class="warning" style="text-align:left">Recuerda tu contraseña privada: el enlace por sí solo no puede descifrar tu resultado ni modificar tu lista.</p>
      <button id="open-my-link" class="btn block" type="button">Abrir mi página personal</button>
    </section>`;
  document.getElementById("copy-my-link").addEventListener("click", () => copyText(url, "Tu enlace personal quedó copiado."));
  document.getElementById("open-my-link").addEventListener("click", () => renderParticipant(id));
}

async function renderParticipant(id) {
  setLoading("Abriendo tu espacio personal", "Comprobando el estado del sorteo y tu lista de deseos.");
  try {
    const data = await api("get_result", { participant_id: id });
    const initialMyWishlist = typeof data.my_wishlist === "string" && data.my_wishlist
      ? data.my_wishlist
      : readDraftWishlist(id);

    if (data.status !== "drawn") {
      const canEditOnServer = Boolean(data.private_key_ciphertext);
      app.innerHTML = `
        <section class="panel center-card">
          <div class="center-mark" aria-hidden="true">${escapeHtml(data.name.trim().charAt(0).toUpperCase())}</div>
          <span class="overline">${escapeHtml(data.event_name)}</span>
          <h1>Esperando el sorteo</h1>
          <p class="section-copy">Hola, ${escapeHtml(data.name)}. Tu inscripción está lista. Cuando se realice el sorteo, vuelve a abrir este mismo enlace para ver quién te tocó.</p>

          <div class="wishlist-card">
            <div class="wishlist-head">
              <h2>Tu lista de deseos</h2>
              <span class="counter" id="pre-wishlist-badge">${initialMyWishlist ? "Con sugerencias" : "Opcional"}</span>
            </div>
            <p class="helper" style="margin-top:0">Escribe ideas de regalo, tallas o preferencias para ayudar a la persona a la que le toques.</p>
            ${canEditOnServer ? `
              <form id="pre-wishlist-form">
                <div class="field">
                  <div class="field-head">
                    <label for="pre-wishlist">Qué te gustaría recibir</label>
                    <span class="char-counter" id="pre-wishlist-count">0 / ${MAX_WISHLIST_LENGTH}</span>
                  </div>
                  <textarea id="pre-wishlist" maxlength="${MAX_WISHLIST_LENGTH}" placeholder="Ej.:\nUn libro de cuentos\nUna planta pequeña de interior\nChocolate amargo o té en hojas">${escapeHtml(initialMyWishlist)}</textarea>
                </div>
                <div class="field">
                  <label for="pre-wishlist-password">Confirma tu contraseña privada para guardar</label>
                  <input id="pre-wishlist-password" type="password" autocomplete="current-password" required placeholder="La contraseña que creaste al inscribirte">
                </div>
                <button class="btn block" id="pre-wishlist-btn" type="submit">Guardar mi lista de deseos</button>
              </form>
              <div id="pre-wishlist-feedback" class="hidden" role="status" aria-live="polite"></div>
            ` : `
              <div class="info-strip" style="margin-top:12px">La edición de listas de deseos estará disponible aquí en cuanto se aplique la actualización de la función en Supabase.</div>
            `}
          </div>

          <div class="info-strip">Conserva este enlace en tus favoritos y recuerda tu contraseña privada.</div>
        </section>`;

      if (canEditOnServer) {
        bindCharCounter("pre-wishlist", "pre-wishlist-count");
        document.getElementById("pre-wishlist-form").addEventListener("submit", async e => {
          e.preventDefault();
          const feedbackEl = document.getElementById("pre-wishlist-feedback");
          const buttonEl = document.getElementById("pre-wishlist-btn");
          const password = document.getElementById("pre-wishlist-password").value;
          const rawWishlist = document.getElementById("pre-wishlist").value;
          let privateJwk;
          try {
            privateJwk = await decryptPrivateJwk(data, password);
          } catch {
            setFeedback(feedbackEl, "err", "La contraseña no es correcta. Compruébala e inténtalo de nuevo.");
            return;
          }
          const saved = await saveWishlistWithKey({
            participantId: id,
            privateJwk,
            rawWishlist,
            feedbackEl,
            buttonEl,
            idleLabel: "Guardar mi lista de deseos"
          });
          if (saved !== null) {
            document.getElementById("pre-wishlist-badge").textContent = saved ? "Guardada" : "Sin sugerencias";
            document.getElementById("pre-wishlist-password").value = "";
          }
        });
      }
      return;
    }

    app.innerHTML = `
      <section class="panel center-card">
        <div class="center-mark" aria-hidden="true">${escapeHtml(data.name.trim().charAt(0).toUpperCase())}</div>
        <span class="overline">${escapeHtml(data.event_name)}</span>
        <h1>Tu asignación está lista</h1>
        <p class="section-copy" id="reveal-intro">Hola, ${escapeHtml(data.name)}. Introduce tu contraseña privada para descifrar quién te tocó, ver su lista de deseos y gestionar la tuya.</p>
        <form id="reveal-form" style="text-align:left">
          <div class="field">
            <label for="result-password">Tu contraseña privada</label>
            <input id="result-password" type="password" autocomplete="current-password" required placeholder="La contraseña que creaste al inscribirte">
          </div>
          <button class="btn block" type="submit">Descubrir quién me tocó</button>
        </form>
        <div id="reveal-feedback" class="hidden" role="alert"></div>
        <div id="result-area"></div>
        <div class="info-strip">Puedes volver a abrir este enlace cuantas veces quieras para revisar la lista de deseos de tu angelito o actualizar la tuya.</div>
      </section>`;

    document.getElementById("reveal-form").addEventListener("submit", async e => {
      e.preventDefault();
      const password = document.getElementById("result-password").value;
      const button = e.currentTarget.querySelector("button");
      const revealFeedback = document.getElementById("reveal-feedback");
      revealFeedback.classList.add("hidden");
      button.disabled = true;
      button.textContent = "Descifrando tu asignación...";
      try {
        const privateJwk = await decryptPrivateJwk(data, password);
        const privateKey = await crypto.subtle.importKey("jwk", privateJwk, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]);
        const plain = await crypto.subtle.decrypt({ name: "RSA-OAEP" }, privateKey, fromBase64(data.result_ciphertext));
        const recipient = new TextDecoder().decode(plain);

        const hasWishlistsMap = data.wishlists && typeof data.wishlists === "object";
        const recipientWishlistHtml = hasWishlistsMap
          ? renderWishlistBody(data.wishlists[recipient] || "", recipient)
          : `<div class="empty-state">Las listas de deseos aparecerán aquí cuando se active la actualización en Supabase.</div>`;

        document.getElementById("result-area").innerHTML = `
          <div class="result-ticket">
            <div class="tiny">Te tocó regalarle a</div>
            <div class="gift-name">${escapeHtml(recipient)}</div>
            <div class="gift-caption">Guarda el secreto hasta el día del intercambio.</div>
          </div>

          <section class="wishlist-card recipient-wishlist" aria-labelledby="recipient-wishlist-title">
            <div class="wishlist-head">
              <h2 id="recipient-wishlist-title">Lista de deseos de ${escapeHtml(recipient)}</h2>
            </div>
            ${recipientWishlistHtml}
          </section>

          <section class="wishlist-card" aria-labelledby="my-wishlist-title">
            <div class="wishlist-head">
              <h2 id="my-wishlist-title">Tu propia lista de deseos</h2>
              <span class="counter" id="post-wishlist-badge">${initialMyWishlist ? "Guardada" : "Sin sugerencias aún"}</span>
            </div>
            <p class="helper" style="margin-top:0">Lo que anotes aquí le aparecerá a la persona a la que le tocaste cuando consulte su enlace.</p>
            <form id="post-wishlist-form">
              <div class="field">
                <div class="field-head">
                  <label for="post-wishlist">Tus ideas de regalo</label>
                  <span class="char-counter" id="post-wishlist-count">0 / ${MAX_WISHLIST_LENGTH}</span>
                </div>
                <textarea id="post-wishlist" maxlength="${MAX_WISHLIST_LENGTH}" placeholder="Ej.:\nUn libro de cocina\nUna bufanda o camiseta talla M\nDulces artesanales o café">${escapeHtml(initialMyWishlist)}</textarea>
              </div>
              <button class="btn secondary block" id="post-wishlist-btn" type="submit">Guardar mi lista de deseos</button>
            </form>
            <div id="post-wishlist-feedback" class="hidden" role="status" aria-live="polite"></div>
          </section>`;

        document.getElementById("reveal-form").classList.add("hidden");
        document.getElementById("reveal-intro").textContent = `Hola, ${data.name}. Aquí tienes a la persona que te tocó y su lista de deseos.`;
        bindCharCounter("post-wishlist", "post-wishlist-count");

        document.getElementById("post-wishlist-form").addEventListener("submit", async submitEvent => {
          submitEvent.preventDefault();
          const feedbackEl = document.getElementById("post-wishlist-feedback");
          const buttonEl = document.getElementById("post-wishlist-btn");
          const rawWishlist = document.getElementById("post-wishlist").value;
          const saved = await saveWishlistWithKey({
            participantId: id,
            privateJwk,
            rawWishlist,
            feedbackEl,
            buttonEl,
            idleLabel: "Guardar mi lista de deseos"
          });
          if (saved !== null) {
            document.getElementById("post-wishlist-badge").textContent = saved ? "Guardada" : "Sin sugerencias aún";
          }
        });
      } catch {
        button.disabled = false;
        button.textContent = "Descubrir quién me tocó";
        setFeedback(revealFeedback, "err", "La contraseña no es correcta. Inténtalo de nuevo.");
      }
    });
  } catch (err) { showError(err.message, "No se pudo abrir tu enlace"); }
}

async function boot() {
  const q = new URLSearchParams(window.location.search);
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
