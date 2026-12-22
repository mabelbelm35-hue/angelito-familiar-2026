// Supabase Edge Function: Angelito Familiar
// Los resultados nunca se guardan en texto claro. El servidor cifra cada asignación
// con la clave pública del participante; la clave privada solo puede abrirse con
// la contraseña que ese participante eligió en su propio dispositivo.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_WISHLIST_LENGTH = 600;
const SIGNATURE_WINDOW_MS = 10 * 60 * 1000;

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
function getDatabaseKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (legacy) return legacy;
  const secrets = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (secrets) {
    try {
      const parsed = JSON.parse(secrets);
      if (typeof parsed.default === "string") return parsed.default;
    } catch { /* se gestiona debajo */ }
  }
  throw new Error("No se encontró la clave secreta del backend de Supabase.");
}
const DB_KEY = getDatabaseKey();

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function fail(message: string, status = 400) { return json({ error: message }, status); }
async function digest(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map(v => v.toString(16).padStart(2, "0")).join("");
}
function randomHex(bytes = 32): string {
  const arr = crypto.getRandomValues(new Uint8Array(bytes));
  return [...arr].map(v => v.toString(16).padStart(2, "0")).join("");
}
function b64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
function fromB64(text: string): ArrayBuffer {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
function cleanWishlist(value: unknown): string {
  const normalized = String(value ?? "").replace(/\r\n/g, "\n").trim();
  if (normalized.length > MAX_WISHLIST_LENGTH) {
    throw new Error(`La lista de deseos no puede superar los ${MAX_WISHLIST_LENGTH} caracteres.`);
  }
  return normalized;
}
async function verifyWishlistSignature(publicJwk: JsonWebKey, payload: string, signatureB64: string): Promise<boolean> {
  if (!publicJwk || publicJwk.kty !== "RSA" || !publicJwk.n || !publicJwk.e || !signatureB64) return false;
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: "RSA", n: publicJwk.n, e: publicJwk.e },
      { name: "RSA-PSS", hash: "SHA-256" },
      false,
      ["verify"]
    );
    return await crypto.subtle.verify(
      { name: "RSA-PSS", saltLength: 32 },
      key,
      fromB64(signatureB64),
      new TextEncoder().encode(payload)
    );
  } catch {
    return false;
  }
}
async function db(path: string, method = "GET", body?: unknown, prefer?: string) {
  const headers: Record<string, string> = {
    apikey: DB_KEY,
    Authorization: `Bearer ${DB_KEY}`,
    "Content-Type": "application/json",
  };
  if (prefer) headers.Prefer = prefer;
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  let parsed: any = null;
  if (raw) { try { parsed = JSON.parse(raw); } catch { parsed = raw; } }
  if (!response.ok) {
    const message = typeof parsed === "object" && parsed?.message ? parsed.message : `Error de base de datos (${response.status}).`;
    throw new Error(message);
  }
  return parsed;
}
async function getEvent(eventId: string) {
  const rows = await db(`angelito_events?select=id,name,admin_hash,status&id=eq.${encodeURIComponent(eventId)}&limit=1`);
  if (!rows?.length) throw new Error("No encontramos este sorteo. Comprueba el enlace.");
  return rows[0];
}
async function checkAdmin(eventId: string, adminKey: string) {
  if (!eventId || !adminKey) throw new Error("Falta la clave de organización.");
  const event = await getEvent(eventId);
  if ((await digest(adminKey)) !== event.admin_hash) throw new Error("La clave de organización no es correcta.");
  if (event.status !== "setup") throw new Error("Este sorteo ya se realizó y no se puede modificar.");
  return event;
}
async function getParticipant(participantId: string) {
  const rows = await db(`angelito_participants?select=id,event_id,name,wishlist,invite_hash,public_key,private_key_ciphertext,private_key_iv,private_key_salt,result_ciphertext,joined_at&id=eq.${encodeURIComponent(participantId)}&limit=1`);
  if (!rows?.length) throw new Error("No encontramos esta invitación o enlace personal.");
  return rows[0];
}
function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const random = new Uint32Array(1);
    crypto.getRandomValues(random);
    const j = random[0] % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
function findAssignment(people: Array<{id:string}>, exclusionPairs: Set<string>): Map<string, string> | null {
  const ids = people.map(p => p.id);
  const forbidden = (giver: string, recipient: string) => giver === recipient || exclusionPairs.has(`${giver}|${recipient}`) || exclusionPairs.has(`${recipient}|${giver}`);
  const assigned = new Map<string, string>();
  const usedRecipients = new Set<string>();

  function search(): boolean {
    if (assigned.size === ids.length) return true;
    let chosenGiver: string | null = null;
    let chosenOptions: string[] = [];
    for (const giver of ids) {
      if (assigned.has(giver)) continue;
      const options = shuffle(ids.filter(recipient => !usedRecipients.has(recipient) && !forbidden(giver, recipient)));
      if (options.length === 0) return false;
      if (chosenGiver === null || options.length < chosenOptions.length) {
        chosenGiver = giver;
        chosenOptions = options;
        if (options.length === 1) break;
      }
    }
    if (!chosenGiver) return true;
    for (const recipient of chosenOptions) {
      assigned.set(chosenGiver, recipient);
      usedRecipients.add(recipient);
      let feasible = true;
      for (const giver of ids) {
        if (assigned.has(giver)) continue;
        const remaining = ids.some(recipientCandidate => !usedRecipients.has(recipientCandidate) && !forbidden(giver, recipientCandidate));
        if (!remaining) { feasible = false; break; }
      }
      if (feasible && search()) return true;
      assigned.delete(chosenGiver);
      usedRecipients.delete(recipient);
    }
    return false;
  }
  return search() ? assigned : null;
}
async function encryptForParticipant(publicJwk: JsonWebKey, recipientName: string): Promise<string> {
  const key = await crypto.subtle.importKey("jwk", publicJwk, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
  const encrypted = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, key, new TextEncoder().encode(recipientName));
  return b64(encrypted);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail("Método no permitido.", 405);
  try {
    const body = await req.json();
    const action = String(body.action || "");

    if (action === "create_event") {
      const name = String(body.event_name || "").trim().slice(0, 70);
      const adminKey = String(body.admin_key || "");
      if (!name || adminKey.length < 32) return fail("Falta el nombre del sorteo o la clave de organización.");
      const rows = await db("angelito_events", "POST", { name, admin_hash: await digest(adminKey), status: "setup" }, "return=representation");
      return json({ event_id: rows[0].id });
    }

    if (action === "list_admin") {
      const event = await getEvent(String(body.event_id || ""));
      if ((await digest(String(body.admin_key || ""))) !== event.admin_hash) return fail("La clave de organización no es correcta.", 401);
      const [rawParticipants, rules] = await Promise.all([
        db(`angelito_participants?select=id,name,joined_at,wishlist&event_id=eq.${encodeURIComponent(event.id)}&order=created_at.asc`),
        db(`angelito_exclusions?select=person_a,person_b&event_id=eq.${encodeURIComponent(event.id)}&order=created_at.asc`),
      ]);
      const participants = rawParticipants.map((p: any) => ({
        id: p.id,
        name: p.name,
        joined_at: p.joined_at,
        has_wishlist: Boolean(p.wishlist && String(p.wishlist).trim()),
      }));
      return json({ event_name: event.name, status: event.status, participants, exclusions: rules });
    }

    if (action === "add_participants") {
      const eventId = String(body.event_id || "");
      await checkAdmin(eventId, String(body.admin_key || ""));
      const names = Array.isArray(body.names) ? body.names.map((v: unknown) => String(v).trim()).filter(Boolean) : [];
      if (!names.length || names.length > 100) return fail("Añade entre 1 y 100 nombres por solicitud.");
      if (names.some((n: string) => n.length > 70)) return fail("Cada nombre debe tener 70 caracteres o menos.");
      const existing = await db(`angelito_participants?select=name&event_id=eq.${encodeURIComponent(eventId)}`);
      const allNames = [...existing.map((p: any) => String(p.name).toLocaleLowerCase()), ...names.map((n: string) => n.toLocaleLowerCase())];
      if (new Set(allNames).size !== allNames.length) return fail("Hay nombres repetidos. Usa nombres distintos para identificar a cada participante.");
      const rowsToAdd = names.map((name: string) => {
        const token = randomHex(32);
        return { id: crypto.randomUUID(), event_id: eventId, name, invite_hash: token, _invite_token: token };
      });
      const databaseRows = rowsToAdd.map((p: any) => ({ id: p.id, event_id: p.event_id, name: p.name, invite_hash: "" }));
      for (let i = 0; i < rowsToAdd.length; i++) databaseRows[i].invite_hash = await digest(rowsToAdd[i]._invite_token);
      await db("angelito_participants", "POST", databaseRows, "return=minimal");
      return json({ participants: rowsToAdd.map((p: any) => ({ id: p.id, name: p.name, invite_token: p._invite_token })) });
    }

    if (action === "rename_participant") {
      const eventId = String(body.event_id || "");
      await checkAdmin(eventId, String(body.admin_key || ""));
      const participantId = String(body.participant_id || "");
      const newName = String(body.new_name || "").trim().slice(0, 70);
      if (!newName) return fail("El nombre no puede quedar vacío.");
      const person = await getParticipant(participantId);
      if (person.event_id !== eventId) return fail("Este participante no pertenece a tu sorteo.");
      const all = await db(`angelito_participants?select=id,name&event_id=eq.${encodeURIComponent(eventId)}`);
      if (all.some((p: any) => p.id !== participantId && String(p.name).toLocaleLowerCase() === newName.toLocaleLowerCase())) return fail("Ya hay otra persona con ese nombre. Usa un nombre distinto.");
      await db(`angelito_participants?id=eq.${encodeURIComponent(participantId)}`, "PATCH", { name: newName }, "return=minimal");
      return json({ ok: true });
    }

    if (action === "delete_participant") {
      const eventId = String(body.event_id || "");
      await checkAdmin(eventId, String(body.admin_key || ""));
      const participantId = String(body.participant_id || "");
      const person = await getParticipant(participantId);
      if (person.event_id !== eventId) return fail("Este participante no pertenece a tu sorteo.");
      await db(`angelito_participants?id=eq.${encodeURIComponent(participantId)}`, "DELETE");
      return json({ ok: true });
    }

    if (action === "get_invitation") {
      const person = await getParticipant(String(body.participant_id || ""));
      if (!person.invite_hash || (await digest(String(body.invite_token || ""))) !== person.invite_hash) return fail("Esta invitación ya fue utilizada o no es válida.", 403);
      const event = await getEvent(person.event_id);
      return json({ name: person.name, event_name: event.name });
    }

    if (action === "enroll") {
      const person = await getParticipant(String(body.participant_id || ""));
      const tokenHash = await digest(String(body.invite_token || ""));
      if (!person.invite_hash || tokenHash !== person.invite_hash) return fail("Esta invitación ya fue utilizada o no es válida.", 403);
      if (!body.public_key || body.public_key.kty !== "RSA" || !body.public_key.n || !body.public_key.e) return fail("No se pudo crear la clave pública.");
      if (!body.private_key_ciphertext || !body.private_key_iv || !body.private_key_salt) return fail("No se recibieron los datos cifrados de tu clave privada.");
      const wishlist = cleanWishlist(body.wishlist || "");
      const updated = await db(`angelito_participants?id=eq.${encodeURIComponent(person.id)}&invite_hash=eq.${encodeURIComponent(tokenHash)}`, "PATCH", {
        invite_hash: null,
        wishlist,
        public_key: body.public_key,
        private_key_ciphertext: String(body.private_key_ciphertext),
        private_key_iv: String(body.private_key_iv),
        private_key_salt: String(body.private_key_salt),
        joined_at: new Date().toISOString(),
      }, "return=representation");
      if (!updated?.length) return fail("Esta invitación ya fue utilizada. Abre tu enlace personal si ya completaste el registro.", 409);
      return json({ ok: true, wishlist_saved: true });
    }

    if (action === "save_wishlist") {
      const person = await getParticipant(String(body.participant_id || ""));
      if (!person.joined_at || !person.public_key) return fail("Primero debes completar tu inscripción desde tu invitación.", 403);
      const wishlist = cleanWishlist(body.wishlist || "");
      const timestamp = Number(body.timestamp);
      if (!Number.isFinite(timestamp) || Math.abs(Date.now() - timestamp) > SIGNATURE_WINDOW_MS) {
        return fail("La solicitud caducó. Revisa la hora de tu dispositivo y vuelve a intentarlo.", 400);
      }
      const signedPayload = `angelito-wishlist:${person.id}:${timestamp}:${wishlist}`;
      const valid = await verifyWishlistSignature(person.public_key, signedPayload, String(body.signature || ""));
      if (!valid) return fail("No se pudo verificar tu firma privada.", 403);
      await db(`angelito_participants?id=eq.${encodeURIComponent(person.id)}`, "PATCH", { wishlist }, "return=minimal");
      return json({ ok: true, wishlist });
    }

    if (action === "add_exclusion" || action === "remove_exclusion") {
      const eventId = String(body.event_id || "");
      await checkAdmin(eventId, String(body.admin_key || ""));
      const a = String(body.person_a || "");
      const b = String(body.person_b || "");
      if (!a || !b || a === b) return fail("Selecciona dos participantes diferentes.");
      const rows = await db(`angelito_participants?select=id&event_id=eq.${encodeURIComponent(eventId)}&id=in.(${a},${b})`);
      if (rows.length !== 2) return fail("Una de las personas seleccionadas no pertenece a este sorteo.");
      const [personA, personB] = [a,b].sort();
      if (action === "add_exclusion") {
        const existing = await db(`angelito_exclusions?select=id&event_id=eq.${encodeURIComponent(eventId)}&person_a=eq.${encodeURIComponent(personA)}&person_b=eq.${encodeURIComponent(personB)}&limit=1`);
        if (!existing.length) await db("angelito_exclusions", "POST", { event_id: eventId, person_a: personA, person_b: personB }, "return=minimal");
      } else {
        await db(`angelito_exclusions?event_id=eq.${encodeURIComponent(eventId)}&person_a=eq.${encodeURIComponent(personA)}&person_b=eq.${encodeURIComponent(personB)}`, "DELETE");
      }
      return json({ ok: true });
    }

    if (action === "draw") {
      const eventId = String(body.event_id || "");
      await checkAdmin(eventId, String(body.admin_key || ""));
      const claim = await db(`angelito_events?id=eq.${encodeURIComponent(eventId)}&status=eq.setup`, "PATCH", { status: "drawing" }, "return=representation");
      if (!claim?.length) return fail("El sorteo ya se inició o ya fue realizado.", 409);
      try {
        const people = await db(`angelito_participants?select=id,name,public_key,joined_at&event_id=eq.${encodeURIComponent(eventId)}&order=created_at.asc`);
        if (people.length < 2) throw new Error("Necesitas al menos dos participantes.");
        if (people.some((p: any) => !p.joined_at || !p.public_key)) throw new Error("Todavía hay participantes que no han completado su inscripción.");
        const rules = await db(`angelito_exclusions?select=person_a,person_b&event_id=eq.${encodeURIComponent(eventId)}`);
        const forbidden = new Set<string>();
        for (const rule of rules) {
          forbidden.add(`${rule.person_a}|${rule.person_b}`);
          forbidden.add(`${rule.person_b}|${rule.person_a}`);
        }
        const assignment = findAssignment(people, forbidden);
        if (!assignment) throw new Error("No existe una combinación posible con estas restricciones. Quita alguna regla y vuelve a intentarlo.");
        const byId = new Map(people.map((p: any) => [p.id, p]));
        for (const giver of people) {
          const recipientId = assignment.get(giver.id)!;
          const recipient = byId.get(recipientId) as any;
          const ciphertext = await encryptForParticipant(giver.public_key, recipient.name);
          await db(`angelito_participants?id=eq.${encodeURIComponent(giver.id)}`, "PATCH", { result_ciphertext: ciphertext }, "return=minimal");
        }
        await db(`angelito_events?id=eq.${encodeURIComponent(eventId)}`, "PATCH", { status: "drawn", drawn_at: new Date().toISOString() }, "return=minimal");
        return json({ ok: true, message: "Sorteo realizado. Los resultados se guardaron cifrados." });
      } catch (drawError) {
        await db(`angelito_events?id=eq.${encodeURIComponent(eventId)}&status=eq.drawing`, "PATCH", { status: "setup" }, "return=minimal");
        throw drawError;
      }
    }

    if (action === "get_result") {
      const person = await getParticipant(String(body.participant_id || ""));
      if (!person.joined_at || !person.private_key_ciphertext) return fail("Primero debes completar tu inscripción desde la invitación que recibiste.", 403);
      const event = await getEvent(person.event_id);
      if (event.status !== "drawn") {
        return json({
          status: event.status,
          event_name: event.name,
          name: person.name,
          my_wishlist: person.wishlist || "",
          private_key_ciphertext: person.private_key_ciphertext,
          private_key_iv: person.private_key_iv,
          private_key_salt: person.private_key_salt,
        });
      }
      if (!person.result_ciphertext) return fail("Tu resultado todavía no está disponible. Contacta a la persona organizadora.", 404);
      // Se entregan todas las listas del evento juntas para que el servidor no sepa cuál consulta el navegador tras descifrar.
      const peers = await db(`angelito_participants?select=name,wishlist&event_id=eq.${encodeURIComponent(person.event_id)}`);
      const wishlists: Record<string, string> = {};
      for (const peer of peers) wishlists[String(peer.name)] = String(peer.wishlist || "");
      return json({
        status: "drawn",
        event_name: event.name,
        name: person.name,
        my_wishlist: person.wishlist || "",
        wishlists,
        result_ciphertext: person.result_ciphertext,
        private_key_ciphertext: person.private_key_ciphertext,
        private_key_iv: person.private_key_iv,
        private_key_salt: person.private_key_salt,
      });
    }

    return fail("Acción desconocida.", 404);
  } catch (error) {
    // No registrar objetos ni datos de asignaciones para evitar filtrar resultados en logs.
    const message = error instanceof Error ? error.message : "Ha ocurrido un error inesperado.";
    return fail(message, 400);
  }
});
