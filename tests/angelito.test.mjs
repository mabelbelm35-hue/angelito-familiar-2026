import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function createFakeElement(tagName, doc) {
  const listeners = new Map();
  const classSet = new Set();
  let html = "";
  let text = "";
  const children = [];
  const el = {
    tagName: tagName.toUpperCase(),
    id: "",
    value: "",
    disabled: false,
    dataset: {},
    style: {},
    classList: {
      add: (...names) => names.forEach(n => classSet.add(n)),
      remove: (...names) => names.forEach(n => classSet.delete(n)),
      contains: n => classSet.has(n),
    },
    set className(val) {
      classSet.clear();
      String(val || "").split(/\s+/).filter(Boolean).forEach(n => classSet.add(n));
    },
    get className() {
      return [...classSet].join(" ");
    },
    set textContent(val) {
      text = String(val ?? "");
      html = text;
    },
    get textContent() {
      return text || html.replace(/<[^>]+>/g, "");
    },
    set innerHTML(val) {
      html = String(val ?? "");
      text = "";
      doc._reindex(el, html);
    },
    get innerHTML() {
      return html;
    },
    insertAdjacentHTML(_pos, fragment) {
      el.innerHTML = html + String(fragment ?? "");
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    async dispatch(type, extra = {}) {
      const fns = listeners.get(type) || [];
      for (const fn of fns) {
        await fn({
          preventDefault() {},
          currentTarget: el,
          target: el,
          ...extra,
        });
      }
    },
    querySelector(selector) {
      return doc._queryIn(el, selector)[0] || null;
    },
    querySelectorAll(selector) {
      return doc._queryIn(el, selector);
    },
    _children: children,
  };
  return el;
}

function createMiniDom() {
  const byId = new Map();
  const ownerControls = new WeakMap();

  const doc = {
    getElementById(id) {
      return byId.get(id) || null;
    },
    _reindex(container, html) {
      const controls = [];
      const leafRegex = /<(form|button|input|textarea|select)\b([^>]*)>([\s\S]*?)<\/\1>|<(input)\b([^>]*)\/?>/gi;
      let match;
      while ((match = leafRegex.exec(html)) !== null) {
        const tag = (match[1] || match[4]).toLowerCase();
        const attrs = match[2] || match[5] || "";
        const inner = match[3] || "";
        const child = createFakeElement(tag, doc);
        const idMatch = attrs.match(/\bid="([^"]+)"/);
        if (idMatch) {
          child.id = idMatch[1];
          byId.set(child.id, child);
        }
        const classMatch = attrs.match(/\bclass="([^"]+)"/);
        if (classMatch) child.className = classMatch[1];
        const valMatch = attrs.match(/\bvalue="([^"]*)"/);
        if (valMatch) child.value = valMatch[1];
        if (/\bdisabled\b/.test(attrs)) child.disabled = true;
        for (const dataAttr of attrs.matchAll(/\bdata-([a-z0-9-]+)="([^"]*)"/gi)) {
          const camel = dataAttr[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          child.dataset[camel] = dataAttr[2];
        }
        if (tag === "textarea") {
          child.value = inner
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, "\"")
            .replace(/&#39;/g, "'")
            .replace(/&amp;/g, "&");
        } else {
          child.innerHTML = inner;
        }
        controls.push(child);
      }
      for (const idTag of html.matchAll(/<([a-z0-9]+)\b([^>]*\bid="([^"]+)"[^>]*)>/gi)) {
        const tag = idTag[1].toLowerCase();
        const attrs = idTag[2];
        const id = idTag[3];
        if (["form", "button", "input", "textarea", "select"].includes(tag)) continue;
        const box = createFakeElement(tag, doc);
        box.id = id;
        const classMatch = attrs.match(/\bclass="([^"]+)"/);
        if (classMatch) box.className = classMatch[1];
        byId.set(id, box);
        controls.push(box);
      }
      ownerControls.set(container, controls);
    },
    _queryIn(container, selector) {
      const list = ownerControls.get(container) || [];
      const found = [];
      for (const item of list) {
        if (selector.startsWith(".")) {
          if (item.classList.contains(selector.slice(1))) found.push(item);
        } else if (selector.startsWith("#")) {
          if (item.id === selector.slice(1)) found.push(item);
        } else if (item.tagName.toLowerCase() === selector.toLowerCase()) {
          found.push(item);
        }
        found.push(...doc._queryIn(item, selector));
      }
      return found;
    },
  };

  const app = createFakeElement("main", doc);
  app.id = "app";
  byId.set("app", app);
  const toast = createFakeElement("div", doc);
  toast.id = "toast";
  byId.set("toast", toast);
  return { doc, app, toast };
}

function createInMemoryBackend() {
  const events = new Map();
  const participants = new Map();
  const exclusions = [];

  async function sha256(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
  }
  function toB64(buf) {
    return Buffer.from(buf).toString("base64");
  }
  function fromB64(str) {
    const b = Buffer.from(str, "base64");
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  }

  return async function handleEdgeAction(body) {
    const action = body.action;
    if (action === "create_event") {
      const id = crypto.randomUUID();
      events.set(id, { id, name: body.event_name, admin_hash: await sha256(body.admin_key), status: "setup" });
      return { event_id: id };
    }
    if (action === "list_admin") {
      const ev = events.get(body.event_id);
      assert.ok(ev);
      if ((await sha256(body.admin_key)) !== ev.admin_hash) return { error: "La clave de organización no es correcta." };
      const people = [...participants.values()]
        .filter(p => p.event_id === ev.id)
        .map(p => ({ id: p.id, name: p.name, joined_at: p.joined_at, has_wishlist: Boolean(p.wishlist) }));
      const rules = exclusions.filter(r => r.event_id === ev.id);
      return { event_name: ev.name, status: ev.status, participants: people, exclusions: rules };
    }
    if (action === "add_participants") {
      const out = [];
      for (const name of body.names) {
        const id = crypto.randomUUID();
        const token = crypto.randomUUID().replace(/-/g, "");
        participants.set(id, {
          id,
          event_id: body.event_id,
          name,
          wishlist: "",
          invite_hash: await sha256(token),
          public_key: null,
          private_key_ciphertext: null,
          private_key_iv: null,
          private_key_salt: null,
          result_ciphertext: null,
          joined_at: null,
        });
        out.push({ id, name, invite_token: token });
      }
      return { participants: out };
    }
    if (action === "add_exclusion") {
      exclusions.push({ event_id: body.event_id, person_a: body.person_a, person_b: body.person_b });
      return { ok: true };
    }
    if (action === "get_invitation") {
      const p = participants.get(body.participant_id);
      if (!p || !p.invite_hash || (await sha256(body.invite_token)) !== p.invite_hash) {
        return { error: "Esta invitación ya fue utilizada o no es válida." };
      }
      return { name: p.name, event_name: events.get(p.event_id).name };
    }
    if (action === "enroll") {
      const p = participants.get(body.participant_id);
      if (!p || !p.invite_hash || (await sha256(body.invite_token)) !== p.invite_hash) {
        return { error: "Invitación inválida." };
      }
      const wl = String(body.wishlist || "").trim();
      if (wl.length > 600) return { error: "La lista de deseos no puede superar los 600 caracteres." };
      Object.assign(p, {
        invite_hash: null,
        wishlist: wl,
        public_key: body.public_key,
        private_key_ciphertext: body.private_key_ciphertext,
        private_key_iv: body.private_key_iv,
        private_key_salt: body.private_key_salt,
        joined_at: new Date().toISOString(),
      });
      return { ok: true, wishlist_saved: true };
    }
    if (action === "save_wishlist") {
      const p = participants.get(body.participant_id);
      if (!p || !p.joined_at || !p.public_key) return { error: "No inscrito." };
      const wl = String(body.wishlist || "").trim();
      if (wl.length > 600) return { error: "La lista de deseos no puede superar los 600 caracteres." };
      const ts = Number(body.timestamp);
      if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 600000) return { error: "Solicitud caducada." };
      const verifyKey = await crypto.subtle.importKey(
        "jwk",
        { kty: "RSA", n: p.public_key.n, e: p.public_key.e },
        { name: "RSA-PSS", hash: "SHA-256" },
        false,
        ["verify"]
      );
      const msg = `angelito-wishlist:${p.id}:${ts}:${wl}`;
      const ok = await crypto.subtle.verify(
        { name: "RSA-PSS", saltLength: 32 },
        verifyKey,
        fromB64(body.signature),
        new TextEncoder().encode(msg)
      );
      if (!ok) return { error: "No se pudo verificar tu firma privada." };
      p.wishlist = wl;
      return { ok: true, wishlist: wl };
    }
    if (action === "draw") {
      const ev = events.get(body.event_id);
      const people = [...participants.values()].filter(p => p.event_id === ev.id);
      for (let i = 0; i < people.length; i++) {
        const giver = people[i];
        const recipient = people[(i + 1) % people.length];
        const pub = await crypto.subtle.importKey("jwk", giver.public_key, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
        const enc = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pub, new TextEncoder().encode(recipient.name));
        giver.result_ciphertext = toB64(enc);
      }
      ev.status = "drawn";
      return { ok: true };
    }
    if (action === "get_result") {
      const p = participants.get(body.participant_id);
      const ev = events.get(p.event_id);
      if (ev.status !== "drawn") {
        return {
          status: ev.status,
          event_name: ev.name,
          name: p.name,
          my_wishlist: p.wishlist,
          private_key_ciphertext: p.private_key_ciphertext,
          private_key_iv: p.private_key_iv,
          private_key_salt: p.private_key_salt,
        };
      }
      const wishlists = {};
      for (const peer of participants.values()) {
        if (peer.event_id === p.event_id) wishlists[peer.name] = peer.wishlist;
      }
      return {
        status: "drawn",
        event_name: ev.name,
        name: p.name,
        my_wishlist: p.wishlist,
        wishlists,
        result_ciphertext: p.result_ciphertext,
        private_key_ciphertext: p.private_key_ciphertext,
        private_key_iv: p.private_key_iv,
        private_key_salt: p.private_key_salt,
      };
    }
    return { error: "Acción desconocida." };
  };
}

function mountClient(search, backend, storageMap = new Map()) {
  const { doc, app, toast } = createMiniDom();
  const appSource = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const context = vm.createContext({
    console,
    crypto: globalThis.crypto,
    TextEncoder,
    TextDecoder,
    URLSearchParams,
    btoa: s => Buffer.from(s, "binary").toString("base64"),
    atob: s => Buffer.from(s, "base64").toString("binary"),
    setTimeout,
    clearTimeout,
    document: doc,
    window: {
      location: { origin: "https://ejemplo.local", pathname: "/angelito/", search },
      confirm: () => true,
      prompt: (_m, def) => def,
    },
    history: {
      replaceState(_s, _t, url) {
        const idx = String(url).indexOf("?");
        context.window.location.search = idx >= 0 ? String(url).slice(idx) : "";
      },
    },
    navigator: {
      clipboard: { async writeText() {} },
    },
    localStorage: {
      getItem: k => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: k => storageMap.delete(k),
    },
    fetch: async (_url, opts) => {
      const payload = JSON.parse(opts.body);
      const res = await backend(payload);
      return {
        ok: !res.error,
        status: res.error ? 400 : 200,
        async json() { return res; },
      };
    },
  });
  vm.runInContext(appSource, context);
  return { doc, app, toast, storageMap, context };
}

async function flushAsync() {
  await new Promise(r => setTimeout(r, 40));
}

test("flujo completo: creación, inscripción con deseos, edición previa, sorteo, lectura de deseos asignados y edición posterior", async () => {
  const backend = createInMemoryBackend();
  const adminStorage = new Map();

  // 1. Crear sorteo y añadir participantes desde el panel organizador.
  const adminView = mountClient("", backend, adminStorage);
  await flushAsync();
  assert.match(adminView.app.innerHTML, /Crea el angelito de tu familia/);

  adminView.doc.getElementById("event-name").value = "Navidad Familia Pérez";
  await adminView.doc.getElementById("create-form").dispatch("submit");
  await flushAsync();

  const eventId = adminStorage.get("angelito.last_event");
  assert.ok(eventId, "Debe guardar el identificador del sorteo creado");

  adminView.doc.getElementById("participant-names").value = "María\nJuan";
  await adminView.doc.getElementById("add-people-form").dispatch("submit");
  await flushAsync();

  const invites = JSON.parse(adminStorage.get(`angelito.invites.${eventId}`));
  const ids = Object.keys(invites);
  assert.equal(ids.length, 2);
  const [mariaId, juanId] = ids;

  // 2. María se inscribe dejando su lista de deseos inicial.
  const mariaEnroll = mountClient(`?join=${mariaId}&invite=${invites[mariaId]}`, backend, new Map());
  await flushAsync();
  mariaEnroll.doc.getElementById("passphrase").value = "clave-maria";
  mariaEnroll.doc.getElementById("passphrase-confirm").value = "clave-maria";
  mariaEnroll.doc.getElementById("enroll-wishlist").value = "Libro de historia\nTaza de cerámica";
  await mariaEnroll.doc.getElementById("enroll-form").dispatch("submit");
  await flushAsync();
  assert.match(mariaEnroll.app.innerHTML, /Tu acceso privado está listo/);

  // 3. Juan se inscribe sin lista de deseos y la añade antes del sorteo desde su enlace personal.
  const juanEnroll = mountClient(`?join=${juanId}&invite=${invites[juanId]}`, backend, new Map());
  await flushAsync();
  juanEnroll.doc.getElementById("passphrase").value = "clave-juan";
  juanEnroll.doc.getElementById("passphrase-confirm").value = "clave-juan";
  await juanEnroll.doc.getElementById("enroll-form").dispatch("submit");
  await flushAsync();

  const juanPreDraw = mountClient(`?p=${juanId}`, backend, new Map());
  await flushAsync();
  assert.match(juanPreDraw.app.innerHTML, /Esperando el sorteo/);

  // Contraseña errónea no debe permitir modificar su lista.
  juanPreDraw.doc.getElementById("pre-wishlist").value = "Intento fallido";
  juanPreDraw.doc.getElementById("pre-wishlist-password").value = "incorrecta";
  await juanPreDraw.doc.getElementById("pre-wishlist-form").dispatch("submit");
  await flushAsync();
  assert.match(juanPreDraw.doc.getElementById("pre-wishlist-feedback").textContent, /La contraseña no es correcta/);

  // Contraseña válida firma con RSA-PSS y guarda la lista en el servidor.
  juanPreDraw.doc.getElementById("pre-wishlist").value = "Café en grano tueste medio";
  juanPreDraw.doc.getElementById("pre-wishlist-password").value = "clave-juan";
  await juanPreDraw.doc.getElementById("pre-wishlist-form").dispatch("submit");
  await flushAsync();
  assert.match(juanPreDraw.doc.getElementById("pre-wishlist-feedback").textContent, /quedó guardada/);

  // 4. El panel organizador muestra estado de lista de deseos sin exponer asignaciones, y realiza el sorteo.
  const adminReady = mountClient(`?admin=${eventId}`, backend, adminStorage);
  await flushAsync();
  assert.match(adminReady.doc.getElementById("participant-list").innerHTML, /Lista de deseos lista/);
  await adminReady.doc.getElementById("draw-button").dispatch("click");
  await flushAsync();
  assert.match(adminReady.doc.getElementById("draw-section").innerHTML, /El sorteo ya fue realizado/);

  // 5. Juan abre su enlace tras el sorteo, descifra que le tocó María y ve los dos deseos de María.
  const juanPostDraw = mountClient(`?p=${juanId}`, backend, new Map());
  await flushAsync();
  juanPostDraw.doc.getElementById("result-password").value = "clave-juan";
  await juanPostDraw.doc.getElementById("reveal-form").dispatch("submit");
  await flushAsync();
  const resultHtml = juanPostDraw.doc.getElementById("result-area").innerHTML;
  assert.match(resultHtml, /María/);
  assert.match(resultHtml, /Libro de historia/);
  assert.match(resultHtml, /Taza de cerámica/);

  // 6. Juan actualiza su propia lista después del sorteo sin volver a escribir contraseña.
  juanPostDraw.doc.getElementById("post-wishlist").value = "Café en grano\nAudífonos con cable";
  await juanPostDraw.doc.getElementById("post-wishlist-form").dispatch("submit");
  await flushAsync();
  assert.match(juanPostDraw.doc.getElementById("post-wishlist-feedback").textContent, /quedó guardada/);

  // 7. María abre su enlace tras el sorteo y ve de inmediato la lista recién actualizada de Juan.
  const mariaPostDraw = mountClient(`?p=${mariaId}`, backend, new Map());
  await flushAsync();
  mariaPostDraw.doc.getElementById("result-password").value = "clave-maria";
  await mariaPostDraw.doc.getElementById("reveal-form").dispatch("submit");
  await flushAsync();
  const mariaResultHtml = mariaPostDraw.doc.getElementById("result-area").innerHTML;
  assert.match(mariaResultHtml, /Juan/);
  assert.match(mariaResultHtml, /Audífonos con cable/);
});

test("integración directa con supabase/functions/angelito/index.ts y recorrido de todos los controles interactivos", async () => {
  const tables = {
    angelito_events: [],
    angelito_participants: [],
    angelito_exclusions: [],
  };

  function matchFilters(row, params) {
    for (const [key, expr] of params.entries()) {
      if (key === "select" || key === "order" || key === "limit") continue;
      if (expr.startsWith("eq.")) {
        if (String(row[key] ?? "") !== expr.slice(3)) return false;
      } else if (expr.startsWith("in.(") && expr.endsWith(")")) {
        const allowed = expr.slice(4, -1).split(",");
        if (!allowed.includes(String(row[key]))) return false;
      }
    }
    return true;
  }

  const realFetch = globalThis.fetch;
  let denoHandler = null;
  globalThis.Deno = {
    env: {
      get(name) {
        if (name === "SUPABASE_URL") return "https://mock.supabase.local";
        if (name === "SUPABASE_SECRET_KEY") return "clave_secreta_prueba";
        return undefined;
      },
    },
    serve(fn) {
      denoHandler = fn;
    },
  };

  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(String(url));
    const table = parsed.pathname.replace("/rest/v1/", "");
    const rows = tables[table];
    const method = init.method || "GET";
    const prefer = init.headers?.Prefer || "";
    const payload = init.body ? JSON.parse(init.body) : undefined;

    if (method === "GET") {
      const matched = rows.filter(r => matchFilters(r, parsed.searchParams));
      const lim = parsed.searchParams.get("limit");
      const out = lim ? matched.slice(0, Number(lim)) : matched;
      return new Response(JSON.stringify(out), { status: 200 });
    }
    if (method === "POST") {
      const items = Array.isArray(payload) ? payload : [payload];
      const inserted = items.map(item => {
        const record = {
          id: item.id || crypto.randomUUID(),
          created_at: new Date().toISOString(),
          wishlist: "",
          ...item,
        };
        rows.push(record);
        return record;
      });
      return new Response(prefer.includes("representation") ? JSON.stringify(inserted) : "", { status: 201 });
    }
    if (method === "PATCH") {
      const matched = rows.filter(r => matchFilters(r, parsed.searchParams));
      matched.forEach(r => Object.assign(r, payload));
      return new Response(prefer.includes("representation") ? JSON.stringify(matched) : "", { status: 200 });
    }
    if (method === "DELETE") {
      tables[table] = rows.filter(r => !matchFilters(r, parsed.searchParams));
      return new Response(null, { status: 204 });
    }
    return new Response("{}", { status: 500 });
  };

  try {
    await import(pathToFileURL(path.join(ROOT, "supabase/functions/angelito/index.ts")).href);
    assert.equal(typeof denoHandler, "function", "La Edge Function debe registrar su manejador en Deno.serve");

    const edgeAdapter = async body => {
      const resp = await denoHandler(new Request("https://mock.supabase.local/functions/v1/angelito", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }));
      return await resp.json();
    };

    const consoleErrors = [];
    const origError = console.error;
    console.error = (...args) => consoleErrors.push(args);

    try {
      const adminStore = new Map();
      const home = mountClient("", edgeAdapter, adminStore);
      await flushAsync();

      // Crear evento, copiar clave, añadir 3 personas, renombrar, quitar 1, añadir y quitar restricción.
      await home.doc.getElementById("create-form").dispatch("submit");
      await flushAsync();
      const eventId = adminStore.get("angelito.last_event");
      await home.doc.getElementById("copy-admin-key").dispatch("click");
      assert.match(home.toast.textContent, /Clave de organización copiada/);

      home.doc.getElementById("participant-names").value = "Ana\nLuis\nTemporal";
      await home.doc.getElementById("add-people-form").dispatch("submit");
      await flushAsync();

      const deleteButtons = home.doc.getElementById("participant-list").querySelectorAll(".delete-person");
      assert.equal(deleteButtons.length, 3);
      await deleteButtons[2].dispatch("click");
      await flushAsync();

      const renameButtons = home.doc.getElementById("participant-list").querySelectorAll(".rename-person");
      assert.equal(renameButtons.length, 2);
      await renameButtons[0].dispatch("click");
      await flushAsync();

      const copyButtons = home.doc.getElementById("participant-list").querySelectorAll(".copy-person-link");
      assert.equal(copyButtons.length, 2);
      await copyButtons[0].dispatch("click");
      assert.match(home.toast.textContent, /Enlace copiado/);

      const invites = JSON.parse(adminStore.get(`angelito.invites.${eventId}`));
      const remainingIds = Object.keys(invites).filter(pid => tables.angelito_participants.some(r => r.id === pid));
      const [anaId, luisId] = remainingIds;

      home.doc.getElementById("rule-a").value = anaId;
      home.doc.getElementById("rule-b").value = luisId;
      await home.doc.getElementById("rule-form").dispatch("submit");
      await flushAsync();
      const removeRuleBtns = home.doc.getElementById("rule-list").querySelectorAll(".remove-rule");
      assert.equal(removeRuleBtns.length, 1);
      await removeRuleBtns[0].dispatch("click");
      await flushAsync();

      // Recuperar panel desde dispositivo sin clave en localStorage.
      const recovered = mountClient(`?admin=${eventId}`, edgeAdapter, new Map());
      await flushAsync();
      recovered.doc.getElementById("admin-key").value = adminStore.get(`angelito.admin.${eventId}`);
      await recovered.doc.getElementById("recover-form").dispatch("submit");
      await flushAsync();
      assert.match(recovered.doc.getElementById("participant-counter").textContent, /2 participantes/);

      // Inscribir a Ana con lista y usar copy-my-link + open-my-link; inscribir a Luis sin lista (estado vacío).
      const anaJoin = mountClient(`?join=${anaId}&invite=${invites[anaId]}`, edgeAdapter, new Map());
      await flushAsync();
      anaJoin.doc.getElementById("passphrase").value = "secreto1";
      anaJoin.doc.getElementById("passphrase-confirm").value = "secreto1";
      anaJoin.doc.getElementById("enroll-wishlist").value = "Planta pequeña";
      await anaJoin.doc.getElementById("enroll-form").dispatch("submit");
      await flushAsync();
      await anaJoin.doc.getElementById("copy-my-link").dispatch("click");
      assert.match(anaJoin.toast.textContent, /enlace personal quedó copiado/);
      await anaJoin.doc.getElementById("open-my-link").dispatch("click");
      await flushAsync();
      assert.match(anaJoin.app.innerHTML, /Esperando el sorteo/);

      const luisJoin = mountClient(`?join=${luisId}&invite=${invites[luisId]}`, edgeAdapter, new Map());
      await flushAsync();
      luisJoin.doc.getElementById("passphrase").value = "secreto2";
      luisJoin.doc.getElementById("passphrase-confirm").value = "secreto2";
      await luisJoin.doc.getElementById("enroll-form").dispatch("submit");
      await flushAsync();

      // Realizar sorteo real con index.ts y comprobar estado vacío cuando Luis no dejó deseos.
      const adminBeforeDraw = mountClient(`?admin=${eventId}`, edgeAdapter, adminStore);
      await flushAsync();
      await adminBeforeDraw.doc.getElementById("draw-button").dispatch("click");
      await flushAsync();

      const anaResult = mountClient(`?p=${anaId}`, edgeAdapter, new Map());
      await flushAsync();
      anaResult.doc.getElementById("result-password").value = "secreto1";
      await anaResult.doc.getElementById("reveal-form").dispatch("submit");
      await flushAsync();
      assert.match(anaResult.doc.getElementById("result-area").innerHTML, /Luis todavía no ha escrito sugerencias/);

      // Enlace inválido y botón Volver al inicio.
      const badLink = mountClient("?join=solo_id", edgeAdapter, new Map());
      await flushAsync();
      await badLink.doc.getElementById("go-home").dispatch("click");
      await flushAsync();
      assert.match(badLink.app.innerHTML, /Crea el angelito de tu familia/);

      assert.equal(consoleErrors.length, 0, "No debe registrarse ningún error en consola");
    } finally {
      console.error = origError;
    }
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.Deno;
  }
});

test("higiene de texto e interfaz: sin rayas tipográficas (em dash), sin emojis y con controles accesibles", () => {
  const files = [
    "index.html",
    "styles.css",
    "app.js",
    "LEEME.md",
    "README.md",
    "supabase/functions/angelito/index.ts",
    "supabase/migrations/202612210001_angelito.sql",
    "supabase/migrations/202612220001_lista_deseos.sql",
  ];
  const emojiRegex = /\p{Extended_Pictographic}/u;
  for (const rel of files) {
    const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.ok(!content.includes("\u2014"), `El archivo ${rel} no debe contener raya tipográfica (em dash)`);
    assert.ok(!emojiRegex.test(content), `El archivo ${rel} no debe contener emojis`);
  }
  const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
  assert.match(css, /:focus-visible/, "Debe declarar foco visible para teclado");
  assert.ok(!/outline:\s*(none|0)/.test(css), "No debe eliminar el contorno de foco con outline: none");
});
