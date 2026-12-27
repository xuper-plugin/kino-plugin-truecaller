// Truecaller — pantalla propia (apiVersion 14). Replica del cliente Python del APK 26.48.7.
// kino.fetch usa OkHttp/Conscrypt (igual que el APK) → mismo JA3, sin throttle por fingerprint.
// installationId y clientSecret sellados: Kino sustituye el marcador al salir la petición
// (header "Bearer …" y body JSON del renew). El JS nunca ve el token descifrado.

const UA = "Truecaller/26.48.7 (Android;12)";
const SEARCH = "https://search5-noneu.truecaller.com/v2/search";
const EXCHANGE = "https://account-noneu.truecaller.com/v1/credentials/exchange";
const MAX_RECENT = 8;

// Latinoamérica + EE. UU. (ISO 3166-1 alpha-2). Colombia primero.
const COUNTRIES = [
  { value: "CO", label: "Colombia" },
  { value: "MX", label: "México", labelEn: "Mexico" },
  { value: "AR", label: "Argentina" },
  { value: "US", label: "Estados Unidos", labelEn: "United States" },
  { value: "PE", label: "Perú", labelEn: "Peru" },
  { value: "CL", label: "Chile" },
  { value: "EC", label: "Ecuador" },
  { value: "VE", label: "Venezuela" },
  { value: "GT", label: "Guatemala" },
  { value: "CU", label: "Cuba" },
  { value: "BO", label: "Bolivia" },
  { value: "DO", label: "República Dominicana", labelEn: "Dominican Republic" },
  { value: "HN", label: "Honduras" },
  { value: "PY", label: "Paraguay" },
  { value: "NI", label: "Nicaragua" },
  { value: "SV", label: "El Salvador" },
  { value: "CR", label: "Costa Rica" },
  { value: "PA", label: "Panamá", labelEn: "Panama" },
  { value: "UY", label: "Uruguay" },
  { value: "PR", label: "Puerto Rico" },
  { value: "BR", label: "Brasil", labelEn: "Brazil" },
];
const countryOf = (cc) => COUNTRIES.find((c) => c.value === cc) || { value: cc, label: cc || "?" };

const NUMBER_TYPES = {
  MOBILE: ["Móvil", "Mobile"],
  FIXED_LINE: ["Fijo", "Landline"],
  FIXED_LINE_OR_MOBILE: ["Fijo o móvil", "Landline or mobile"],
  TOLL_FREE: ["Línea gratuita", "Toll-free"],
  VOIP: ["VoIP", "VoIP"],
  PREMIUM_RATE: ["Tarifa premium", "Premium rate"],
  SHARED_COST: ["Costo compartido", "Shared cost"],
};
const BADGES = { verified: ["Verificado", "Verified"], premium: ["Premium", "Premium"], gold: ["Gold", "Gold"], user: ["Usa Truecaller", "Truecaller user"] };

// Kino sustituye el marcador aunque vaya concatenado dentro del string del header.
const bearer = () => ({ "user-agent": UA, "authorization": "Bearer " + kino.secret("installationId"), "accept": "application/json" });

const cleanNumber = (q) => String(q || "").replace(/[\s().-]/g, "");
const digits = (s) => String(s || "").replace(/\D/g, "");
const defaultCc = () => {
  const c = String(kino.config.get("country") || "CO").trim().toUpperCase();
  return COUNTRIES.some((x) => x.value === c) ? c : "CO";
};

function loadRecent() {
  try {
    const v = JSON.parse(kino.storage.get("recent") || "[]");
    return Array.isArray(v) ? v.filter((e) => e && e.q && e.cc).slice(0, MAX_RECENT) : [];
  } catch { return []; }
}
function saveRecent(list) {
  try { kino.storage.set("recent", JSON.stringify(list)); } catch { /* historial opcional: sin espacio no bloquea la búsqueda */ }
}
const withRecent = (list, e) => [e, ...list.filter((x) => !(x.q === e.q && x.cc === e.cc))].slice(0, MAX_RECENT);

function initialsOf(name) {
  const w = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!w.length) return "?";
  return (w[0][0] + (w[1] ? w[1][0] : "")).toUpperCase();
}

// Respuesta cruda de Truecaller → lo que la tarjeta necesita.
function infoOf(d) {
  const phones = Array.isArray(d.phones) ? d.phones.filter((p) => p && p.e164Format) : [];
  const p0 = phones[0] || {};
  const type = NUMBER_TYPES[p0.numberType];
  const rows = phones.map((p) => ({
    title: p.dialingCode && p.nationalFormat ? "+" + p.dialingCode + " " + p.nationalFormat : p.e164Format,
    label: "Teléfono", labelEn: "Phone", copy: p.e164Format,
  }));
  for (const a of d.addresses || []) {
    if (!a) continue;
    const c = countryOf(a.countryCode);
    // "address" trae la dirección ya armada; si solo repite el código de país, se arma con las partes.
    const full = typeof a.address === "string" && a.address.trim() !== (a.countryCode || "") ? a.address.trim() : "";
    const street = full || [a.street, a.area, a.city, a.zipCode].filter(Boolean).join(", ");
    const tz = a.timeZone ? " · UTC" + a.timeZone : "";
    if (street) {
      rows.push({ title: street, label: "Dirección · " + c.label + tz, labelEn: "Address · " + (c.labelEn || c.label) + tz, copy: street });
    } else if (a.countryCode) {
      rows.push({ title: c.label, titleEn: c.labelEn || c.label, label: "Ubicación" + tz, labelEn: "Location" + tz });
    }
  }
  for (const e of d.internetAddresses || []) if (e && e.id && (e.service === "email" || e.id.includes("@"))) rows.push({ title: e.id, label: "Correo", labelEn: "Email", copy: e.id });
  if (d.jobTitle || d.companyName) rows.push({ title: [d.jobTitle, d.companyName].filter(Boolean).join(" · "), label: "Trabajo", labelEn: "Work" });

  const si = d.spamInfo || {};
  const reports = (si.spamStats && si.spamStats.numReports) || 0;
  let spam = null;
  if (d.isFraud) spam = { es: "Posible fraude: ten cuidado con este número.", en: "Possible fraud: be careful with this number." };
  else if (si.spamScore > 0 || si.spamType || reports > 0) {
    spam = reports
      ? { es: "Reportado como spam por " + reports + " personas.", en: "Reported as spam by " + reports + " people." }
      : { es: "Reportado como spam.", en: "Reported as spam." };
  }
  const name = typeof d.name === "string" && d.name.trim() ? d.name.trim() : null;
  return {
    name,
    initials: initialsOf(name),
    image: typeof d.image === "string" && d.image.startsWith("https://") ? d.image : null,
    subtitle: [type && type[0], p0.carrier].filter(Boolean).join(" · "),
    subtitleEn: [type && type[1], p0.carrier].filter(Boolean).join(" · "),
    badges: [...new Set(d.badges || [])].map((b) => BADGES[b]).filter(Boolean),
    aka: [...new Set((d.electedTags || []).map((t) => t && t.value).filter((v) => v && v !== name))].slice(0, 8),
    spam,
    e164: p0.e164Format || null,
    rows,
  };
}

// ---------- vistas ----------

function header() {
  return { type: "row", key: "head", gap: 8, align: "center", children: [
    { type: "col", key: "ttl", weight: 1, gap: 4, children: [
      { type: "text", key: "h", style: "h4", text: "¿Quién llama?", textEn: "Who's calling?" },
      { type: "text", key: "hs", style: "caption", color: "muted", text: "Identifica cualquier número con Truecaller", textEn: "Identify any number with Truecaller" },
    ] },
    { type: "button", key: "cfgBtn", variant: "icon", icon: "settings", label: "Ajustes", labelEn: "Settings", tooltip: "Ajustes", tooltipEn: "Settings", onTap: { ui: [{ open: "cfgSheet" }] } },
  ] };
}

function searchForm(s) {
  return { type: "form", key: "searchForm", onSubmit: "search", children: [
    { type: "col", key: "fCol", gap: 12, children: [
      { type: "dropdown", key: "cc", label: "País", labelEn: "Country", value: s.country || defaultCc(), options: COUNTRIES },
      { type: "textInput", key: "q", kind: "number", label: "Número de teléfono", labelEn: "Phone number", hint: "Ej. 315 464 5234", hintEn: "e.g. 315 464 5234",
        required: true, minLength: 6, maxLength: 20, errorText: "Escribe un número válido", errorTextEn: "Enter a valid number" },
      { type: "button", key: "goBtn", variant: "primary", icon: "search", label: "Buscar", labelEn: "Search", submit: true },
    ] },
  ] };
}

function detailTile(row, k) {
  const tile = { type: "listTile", key: "t" + k, dense: true, title: row.title, titleEn: row.titleEn || row.title, subtitle: row.label, subtitleEn: row.labelEn };
  if (row.copy) {
    tile.trailing = { type: "icon", name: "copy" };
    tile.onTap = { event: "copy", arg: row.copy };
    tile.tooltip = "Tocar para copiar";
    tile.tooltipEn = "Tap to copy";
  }
  return tile;
}

function resultCard(r, i) {
  const avatar = { type: "avatar", key: "av", radius: 28, backgroundColor: r.spam ? "error" : "primary" };
  if (r.image) avatar.image = r.image;
  if (r.name) avatar.text = r.initials; else avatar.icon = "person";

  const top = [
    { type: "row", key: "hd", gap: 12, align: "center", children: [
      avatar,
      { type: "col", key: "who", weight: 1, gap: 4, children: [
        { type: "text", key: "nm", style: "h4", maxLines: 2, text: r.name || "Sin nombre registrado", textEn: r.name || "No name on record" },
        ...(r.subtitle ? [{ type: "text", key: "sub", style: "caption", color: "muted", text: r.subtitle, textEn: r.subtitleEn }] : []),
      ] },
    ] },
  ];
  if (r.badges.length) top.push({ type: "row", key: "bd", gap: 8, wrap: true, children: r.badges.map((b, k) => ({ type: "badge", key: "b" + k, text: b[0], textEn: b[1] })) });
  if (r.spam) top.push({ type: "banner", key: "spam", role: "error", text: r.spam.es, textEn: r.spam.en });

  const bottom = [];
  if (r.aka.length) bottom.push({ type: "col", key: "aka", gap: 8, children: [
    { type: "text", key: "akaT", style: "caption", color: "muted", text: "TAMBIÉN GUARDADO COMO", textEn: "ALSO SAVED AS" },
    { type: "row", key: "akaR", gap: 8, wrap: true, children: r.aka.map((v, k) => ({ type: "badge", key: "a" + k, text: v })) },
  ] });
  if (r.e164) bottom.push({ type: "row", key: "act", gap: 8, children: [
    { type: "button", key: "wa", variant: "primary", icon: "send", label: "WhatsApp", weight: 1, onTap: { event: "wa", arg: r.e164 } },
    { type: "button", key: "cp", variant: "secondary", icon: "copy", label: "Copiar", labelEn: "Copy", weight: 1, onTap: { event: "copy", arg: r.e164 } },
  ] });

  // Las filas van sin padding lateral propio: el listTile ya trae el suyo y queda alineado con el resto.
  return { type: "card", key: "r" + i, variant: "filled", children: [
    { type: "col", key: "rc", padding: { top: 16, bottom: 16 }, gap: 12, children: [
      { type: "col", key: "rcTop", gap: 12, padding: { left: 16, right: 16 }, children: top },
      { type: "divider", key: "dv" },
      { type: "col", key: "rcRows", children: r.rows.map(detailTile) },
      ...(bottom.length ? [{ type: "col", key: "rcBot", gap: 16, padding: { left: 16, right: 16 }, children: bottom }] : []),
    ] },
  ] };
}

function recentView(recent) {
  return { type: "col", key: "rec", gap: 8, children: [
    { type: "row", key: "recHead", align: "center", children: [
      { type: "text", key: "recT", style: "caption", color: "muted", weight: 1, text: "BÚSQUEDAS RECIENTES", textEn: "RECENT SEARCHES" },
      { type: "button", key: "recClr", variant: "text", label: "Borrar", labelEn: "Clear", confirm: "¿Borrar el historial de búsquedas?", confirmEn: "Clear the search history?", onTap: "clearHistory" },
    ] },
    { type: "card", key: "recCard", variant: "outlined", children: [
      { type: "col", key: "recCol", children: recent.map((e, i) => ({
        type: "listTile", key: "rc" + i, dense: true,
        title: e.name || e.q,
        subtitle: (e.name ? e.q + " · " : "") + countryOf(e.cc).label,
        leading: { type: "avatar", text: e.name ? initialsOf(e.name) : "#", radius: 18, backgroundColor: "surfaceVariant" },
        trailing: { type: "icon", name: "arrow_forward" },
        onTap: { event: "search", arg: e.cc + "|" + e.q },
      })) },
    ] },
  ] };
}

function errorView(s) {
  const e = s.error;
  if (e.kind === "auth") return { type: "col", key: "err", gap: 12, children: [
    { type: "errorState", key: "errS", icon: "lock", title: "El token venció", titleEn: "The token expired", text: "Renuévalo para seguir buscando: se extiende 72 h.", textEn: "Renew it to keep searching: it lasts 72 more hours." },
    { type: "button", key: "errB", variant: "primary", icon: "refresh", label: "Renovar y reintentar", labelEn: "Renew and retry", onTap: "renew" },
  ] };
  if (e.kind === "rate") return { type: "banner", key: "err", role: "warning", text: "Demasiadas búsquedas seguidas. Espera un par de minutos.", textEn: "Too many searches in a row. Wait a couple of minutes." };
  if (e.kind === "net") return { type: "col", key: "err", gap: 12, children: [
    { type: "errorState", key: "errS", icon: "error", title: "Sin conexión", titleEn: "No connection", text: "No se pudo contactar a Truecaller.", textEn: "Couldn't reach Truecaller." },
    { type: "button", key: "errB", variant: "secondary", icon: "refresh", label: "Reintentar", labelEn: "Retry", onTap: { event: "search", arg: (s.lastCc || defaultCc()) + "|" + (s.lastQ || "") } },
  ] };
  return { type: "banner", key: "err", role: "error", text: "Truecaller respondió HTTP " + e.status + ".", textEn: "Truecaller answered HTTP " + e.status + "." };
}

function content(s) {
  if (s.error) return errorView(s);
  const results = Array.isArray(s.results) ? s.results : [];
  if (results.length) return { type: "col", key: "res", gap: 12, children: results.map(resultCard) };
  const recent = Array.isArray(s.recent) ? s.recent : [];
  const parts = [];
  if (s.noResult) {
    parts.push({ type: "emptyState", key: "none", icon: "search", title: "Sin resultados", titleEn: "No results",
      text: "Truecaller no tiene datos de " + s.lastQ + " en " + countryOf(s.lastCc).label + ".", textEn: "Truecaller has no data for " + s.lastQ + "." });
  } else if (!recent.length) {
    parts.push({ type: "emptyState", key: "hello", icon: "search", title: "Busca un número", titleEn: "Look up a number",
      text: "Elige el país, escribe el número y pulsa Buscar. Tus búsquedas quedarán aquí.", textEn: "Pick the country, type the number and press Search. Your searches will show up here." });
  }
  if (recent.length) parts.push(recentView(recent));
  return { type: "col", key: "idle", gap: 16, children: parts };
}

function settingsSheet(s) {
  const n = Array.isArray(s.recent) ? s.recent.length : 0;
  return { type: "popup", key: "cfgSheet", kind: "sheet", title: "Ajustes", titleEn: "Settings", children: [
    { type: "col", key: "cfgCol", gap: 16, padding: { left: 16, right: 16, bottom: 24 }, children: [
      { type: "dropdown", key: "defCc", label: "País por defecto", labelEn: "Default country", value: s.defCc || defaultCc(), options: COUNTRIES, onChange: "setCountry" },
      { type: "card", key: "cfgCard", variant: "outlined", children: [
        { type: "col", key: "cfgTiles", children: [
          { type: "listTile", key: "tok", title: "Renovar token", titleEn: "Renew token", subtitle: "Sellado en el plugin; renovarlo lo extiende 72 h", subtitleEn: "Sealed in the plugin; renewing extends it 72h",
            leading: { type: "icon", name: "lock" }, trailing: { type: "icon", name: "refresh" }, onTap: "renew" },
          { type: "divider", key: "cfgDv" },
          { type: "listTile", key: "hist", title: "Borrar historial", titleEn: "Clear history",
            subtitle: n === 1 ? "1 búsqueda guardada en este dispositivo" : n + " búsquedas guardadas en este dispositivo",
            subtitleEn: n + " searches saved on this device",
            leading: { type: "icon", name: "schedule" }, trailing: { type: "icon", name: "delete" }, onTap: "clearHistory" },
        ] },
      ] },
      { type: "text", key: "cfgNote", style: "caption", color: "muted", text: "El historial solo se guarda en este dispositivo.", textEn: "History is only kept on this device." },
    ] },
  ] };
}

export async function screen(ctx) {
  const s = (ctx && ctx.state) || {};
  const r = ctx && ctx.route;
  const home = !r || r.name == null || r.name === "main";
  const tree = { type: "col", children: [
    { type: "scroll", key: "main", weight: 1, children: [
      { type: "col", key: "mainCol", gap: 16, padding: 16, children: [header(), searchForm(s), content(s)] },
    ] },
    settingsSheet(s),
  ] };
  return home ? tgDecorate(tree, ctx) : tree;
}

// ---------- eventos ----------

async function doSearch(s, q, cc) {
  if (digits(q).length < 6) return { toast: { text: "Ese número es muy corto", textEn: "That number is too short", role: "warning" } };
  // inputs: el campo muestra lo buscado (también al tocar un reciente).
  const base = { lastQ: q, lastCc: cc, country: cc, error: null, noResult: false, results: [], inputs: { ...(s.inputs || {}), q, cc } };
  let r;
  try {
    r = await kino.fetch(SEARCH + "?q=" + encodeURIComponent(q) + "&countryCode=" + encodeURIComponent(cc) + "&type=4&encoding=json", { headers: bearer() });
  } catch {
    return { state: { ...base, error: { kind: "net" } } };
  }
  if (r.status === 429) return { state: { ...base, error: { kind: "rate" } } };
  if (r.status === 401 || r.status === 403) return { state: { ...base, error: { kind: "auth" } } };
  if (!r.ok) return { state: { ...base, error: { kind: "http", status: r.status } } };

  let data = [];
  try { data = r.json().data || []; } catch { data = []; }
  const results = data.map(infoOf);
  const recent = withRecent(Array.isArray(s.recent) ? s.recent : loadRecent(), { q, cc, name: results[0] ? results[0].name : null });
  saveRecent(recent);
  return { state: { ...base, results, noResult: results.length === 0, recent } };
}

export async function screenEvent(ev) {
  const { name, value, arg, state } = ev;
  const s = state || {};
  switch (name) {
    case "open":
      return tgOpen({ state: { country: s.country || defaultCc(), defCc: defaultCc(), recent: loadRecent() } }, ev, { id: "truecaller", allowWelcome: tgPlainHome(ev) });

    case "tgJoin": return tgHandle(ev);

    case "search": {
      // Del formulario llega value {q, cc}; de un reciente o "Reintentar", arg "CC|número".
      let q = "", cc = "";
      if (value && typeof value === "object" && "q" in value) { q = value.q; cc = value.cc; }
      else if (typeof arg === "string" && arg.includes("|")) [cc, q] = arg.split("|");
      return doSearch(s, cleanNumber(q), String(cc || defaultCc()).toUpperCase());
    }

    case "copy": {
      const text = String(arg || "").slice(0, 200);
      if (!text) return null;
      // Kino muestra su propio aviso «Copiado: <label>».
      const label = text.includes("@") ? "Correo" : /^\+?[\d\s]+$/.test(text) ? "Número" : "Dirección";
      return { go: { copy: { text, label } } };
    }

    case "wa": {
      const n = digits(arg);
      if (n.length < 8) return null;
      return { go: { url: { href: "https://wa.me/" + n, title: "WhatsApp" } } };
    }

    case "setCountry": {
      const c = String(typeof value === "string" ? value : "CO").toUpperCase();
      return { config: { country: c }, state: { defCc: c, country: c, inputs: { ...(s.inputs || {}), cc: c, defCc: c } }, toast: { text: "País por defecto: " + countryOf(c).label, textEn: "Default country: " + (countryOf(c).labelEn || countryOf(c).label), role: "success", ms: 2000 } };
    }

    case "clearHistory":
      try { kino.storage.remove("recent"); } catch { /* nada que borrar */ }
      return { state: { recent: [] }, toast: { text: "Historial borrado", textEn: "History cleared", role: "success", ms: 2000 } };

    case "renew": {
      // El exchange extiende la validez del token sellado ~72 h (no lo rota). Kino sustituye el marcador en el body JSON.
      let r;
      try {
        r = await kino.fetch(EXCHANGE, {
          method: "POST",
          headers: { "user-agent": UA, "clientsecret": kino.secret("clientSecret") },
          body: { json: { installationId: kino.secret("installationId") } },
        });
      } catch {
        return { toast: { text: "No se pudo renovar: sin conexión", textEn: "Couldn't renew: no connection", role: "error" } };
      }
      let ok = false, hours = 72;
      try { const d = r.json(); ok = r.ok && d.state === "accepted"; if (d.ttl) hours = Math.round(d.ttl / 3600); } catch { ok = false; }
      if (!ok) return { toast: { text: "No se pudo renovar (HTTP " + r.status + ")", textEn: "Renewal failed (HTTP " + r.status + ")", role: "error" } };
      const toast = { text: "Token renovado (+" + hours + " h)", textEn: "Token renewed (+" + hours + "h)", role: "success", ms: 2500 };
      // Si veníamos de un token vencido, repite la búsqueda que falló.
      if (s.error && s.error.kind === "auth" && s.lastQ) return { ...(await doSearch(s, s.lastQ, s.lastCc || defaultCc())), toast };
      return { toast };
    }

    default:
      return null;
  }
}

// ---------- Telegram (telegram.js 1.2.0 inlined, in an IIFE so its helper names cannot clash) ----------
const { tgOpen, tgPlainHome, tgDecorate, tgHandle } = (() => {
// telegram 1.2.0 — the Telegram welcome and floating button of the xuper-plugin plugins (owner request 2026-12-19; spec:
// C:\dev\xuper-plugin\_standard\TELEGRAM-WELCOME.md; golden copy: C:\dev\xuper-plugin\_standard\src\std\telegram.js).
// Self-contained (no imports): std plugins get it inside src/std; any other plugin copies this file as it is.
//
// Everything is behind the owner's remote switch (CONFIG_URL, key `telegram`), read from the answer to the reserved `open`
// event and kept 15 minutes in kino.storage; a failed read uses the last one kept, and with none ever read nothing shows.
// - Welcome, once per device and welcomeVersion: drawn IN PLACE of the home (1.2.0; the 1.1.0 pop-up opened through `ui` never
//   showed on a phone: Kino drops it when std's background tab tick supersedes the render it waits for). TV: the picture (a QR
//   to scan) and Close; phone: the picture (a tap or "Unirme" opens the group) and Close. Marked seen on Close or Join.
// - The floating button on the home: opens the group through Kino's own link sheet (a QR on a TV).
// screen() stays pure: both come from `state.tg`, which the `open` answer sets (tgOpen) and `tgJoin` updates (tgHandle).

const CONFIG_URL = "https://raw.githubusercontent.com/xuper-plugin/kino-assets/main/config.json";
// Shape defaults only: nothing is ever drawn without a valid config, which gives the real url and pictures.
const TG_URL = "https://t.me/Kinoapptv";
const IMG_TV = "https://raw.githubusercontent.com/xuper-plugin/kino-assets/main/telegram/welcome-tv.jpg";
const IMG_PHONE = "https://raw.githubusercontent.com/xuper-plugin/kino-assets/main/telegram/welcome-phone.jpg";
/** kino.storage key of the welcome shown on this device: JSON `{ at, v }` (v: the config's welcomeVersion then). */
const TG_KEY = "tgSeen"; // 1.2.0: not "tgWelcome", which 1.1.0 marked at open even when Kino dropped the pop-up
/** kino.storage key of the last config read: JSON `{ at, cfg }` (cfg null: read but switched off or not valid). */
const CFG_KEY = "tgConfig";
const CFG_TTL_MS = 5 * 60 * 1000; // a change to the switch reaches people within ~10 min (GitHub raw ~5 + this)
const CFG_TIMEOUT_MS = 8000; // mobile data on a first connection can take a few seconds
const CFG_RETRY_MS = 60 * 1000; // after a failed read, try again a minute later (not 15: one bad moment must not hide it for long)

// `k` defaults to the runtime's global `kino`; std passes its own (tests give a fake one).
const tgHost = (k) => k || globalThis.kino;
const isHttps = (s) => typeof s === "string" && s.length <= 2048 && /^https:\/\/[^\s/]+\.[^\s/]+\/\S*$/.test(s);
const isTgUrl = (s) => isHttps(s) && (s.startsWith("https://t.me/") || s.startsWith("https://telegram.me/"));

/**
 * The config's `telegram` object, checked strictly: the normalized config, or null (= off) when anything is not valid.
 * Booleans are true only when `true`; url must be a t.me / telegram.me https link, the pictures https; welcomeVersion an
 * integer >= 1; exclude (optional) a list of plugin ids.
 */
function tgParse(t) {
  if (!t || typeof t !== "object" || Array.isArray(t)) return null;
  if (!isTgUrl(t.url) || !isHttps(t.imageTv) || !isHttps(t.imagePhone)) return null;
  if (!Number.isInteger(t.welcomeVersion) || t.welcomeVersion < 1) return null;
  const exclude = t.exclude === undefined ? [] : t.exclude;
  if (!Array.isArray(exclude) || !exclude.every((x) => typeof x === "string")) return null;
  return { enabled: t.enabled === true, welcome: t.welcome === true, button: t.button === true, welcomeVersion: t.welcomeVersion,
    url: t.url, imageTv: t.imageTv, imagePhone: t.imagePhone, exclude };
}

const readCache = (k) => {
  try { const o = JSON.parse(tgHost(k).storage.get(CFG_KEY) || "null"); return o && typeof o === "object" && Number.isFinite(o.at) ? o : null; } catch (_) { return null; }
};

/**
 * The switch: the kept copy within 15 minutes, else a fresh read; a failed read gives the last copy kept whatever its age
 * (none ever = null, off) and is not tried again for 15 minutes.
 */
async function tgLoad(k) {
  const now = Date.now();
  const kept = readCache(k);
  if (kept && kept.cfg && now - kept.at >= 0 && now - kept.at < CFG_TTL_MS) return tgParse(kept.cfg);
  // A read failed a moment ago: the last good copy (none: off) without waiting on the network again.
  if (kept && Number.isFinite(kept.failAt) && now - kept.failAt >= 0 && now - kept.failAt < CFG_RETRY_MS) return kept.cfg ? tgParse(kept.cfg) : null;
  try {
    const r = await tgHost(k).fetch(CONFIG_URL, { timeoutMs: CFG_TIMEOUT_MS });
    if (!r || !r.ok) throw new Error("config " + (r && r.status));
    let o = null;
    try { o = JSON.parse(await r.text()); } catch (_) { o = null; } // read but broken: off (kept, so it is not asked every opening)
    const cfg = tgParse(o && o.telegram);
    try { tgHost(k).storage.set(CFG_KEY, JSON.stringify({ at: now, cfg })); } catch (_) { /* full storage: asked again next time */ }
    return cfg;
  } catch (_) {
    // The last good copy (none: off), its age kept, so the next opening after CFG_RETRY_MS asks again.
    const cfg = kept && kept.cfg ? tgParse(kept.cfg) : null;
    try { tgHost(k).storage.set(CFG_KEY, JSON.stringify({ at: kept && kept.cfg ? kept.at : 0, cfg, failAt: now })); } catch (_) { /* full storage */ }
    return cfg;
  }
}

/** Whether this device has not seen the welcome of this config's welcomeVersion. A storage that fails reads as seen. */
function tgShouldWelcome(cfg, k) {
  if (!cfg) return false;
  try {
    const o = JSON.parse(tgHost(k).storage.get(TG_KEY) || "null");
    const v = o && Number.isInteger(o.v) ? o.v : o ? 0 : -1;
    return v < cfg.welcomeVersion;
  } catch (_) { return false; }
}

/** Notes the welcome as seen (on its Close or Join: tgHandle). */
function tgMarkWelcomed(v, k) {
  try { tgHost(k).storage.set(TG_KEY, JSON.stringify({ at: Date.now(), v })); } catch (_) { /* full storage: it may show once more */ }
}

/** The opening is the plain home: route "main" (or none) with no deep link's args. */
function tgPlainHome(ev) {
  const r = ev && ev.route;
  return !r || ((r.name == null || r.name === "main") && !(r.args && typeof r.args === "object" && Object.keys(r.args).length));
}

/**
 * The `open` answer with the switch applied: `state.tg` = { fab, welcome, url, img } (or null: nothing shows). `welcome` is
 * true when the welcome is due and `allowWelcome` (the plain home, no gate or paywall on show); it is marked seen only when
 * the person closes or joins (tgHandle), so the home is drawn as the welcome until then. `id`: this plugin's manifest id (the
 * config's `exclude`); without one nothing shows. Never throws.
 */
async function tgOpen(answer, ev, { id, allowWelcome = true, kino: k } = {}) {
  const base = answer && typeof answer === "object" ? answer : {};
  let tg = null;
  try {
    const cfg = typeof id === "string" && id ? await tgLoad(k) : null; // no id: nothing to show, nothing to read
    if (cfg && cfg.enabled && !cfg.exclude.includes(id)) {
      const welcome = !!allowWelcome && cfg.welcome && tgShouldWelcome(cfg, k);
      const tv = !!ev && ev.device === "tv";
      tg = { fab: cfg.button, welcome, url: cfg.url, img: tv ? cfg.imageTv : cfg.imagePhone };
    }
  } catch (_) { tg = null; }
  return { ...base, state: { ...(base.state || {}), tg } };
}

/** `state.tg` when it is one the `open` answer made (urls checked again), else null. */
const tgOf = (ctx) => {
  const t = ctx && ctx.state && ctx.state.tg;
  return t && typeof t === "object" && isTgUrl(t.url) && isHttps(t.img) ? t : null;
};
// Kino's own «Abrir un enlace» sheet shows this under «Texto del plugin:» (at most 60 characters): say where the person goes.
const LINK_TITLE = { es: "Vas a salir al grupo de Telegram oficial de Kino", en: "You will go to Kino's official Telegram group" };
const goUrl = (url, lang) => ({ go: { url: { href: url, title: lang === "en" ? LINK_TITLE.en : LINK_TITLE.es } } });
const JOIN = { event: "tgJoin", arg: "join" };
const CLOSE = { event: "tgJoin", arg: "close" };

/**
 * The welcome's body, drawn in place of the home while `state.tg.welcome` (no pop-up: Kino drops a pending `ui` open when a
 * background tick supersedes the render it waits for). TV: the 16:9 picture (its QR is scanned with the phone) and Close,
 * focused. Phone: the 3:4 picture (a tap joins), Join and Close. Centered and scrollable.
 */
function tgWelcomeView(ctx) {
  const tv = !!ctx && ctx.device === "tv";
  const t = tgOf(ctx);
  const image = { type: "Image", key: "tgWelcomeImage", url: t ? t.img : tv ? IMG_TV : IMG_PHONE, aspect: tv ? "16:9" : "3:4", fit: "contain",
    alt: "Únete a Kino en Telegram", altEn: "Join Kino on Telegram" };
  const picture = tv ? { ...image, maxWidth: 560 } : { type: "Card", key: "tgWelcomeCard", flush: true, maxWidth: 400, onTap: JOIN, children: [image] };
  // Joining is optional: Close is a full button as visible as Join (owner, 2026-12-19), plus the usual X in the top right corner.
  // "Continuar", not "Cerrar": it goes on into the plugin, so nobody reads it as closing the plugin (owner, 2026-12-19).
  const close = { type: tv ? "ElevatedButton" : "Button", ...(tv ? {} : { variant: "secondary" }), key: "tgClose", icon: "arrow_forward",
    labelText: "Continuar", labelTextEn: "Continue", onPressed: CLOSE, ...(tv ? { autofocus: true } : {}) };
  const corner = { type: "IconButton", key: "tgCloseX", icon: "close", labelText: "Cerrar", labelTextEn: "Close", onPressed: CLOSE,
    positioned: { top: 8, right: 8 } };
  const framed = { type: "Stack", key: "tgWelcomeFrame", children: [picture, corner] };
  const buttons = tv ? [close] : [{ type: "ElevatedButton", key: "tgJoinButton", icon: "send", labelText: "Unirme", labelTextEn: "Join", onPressed: JOIN }, close];
  return { type: "SingleChildScrollView", key: "tgWelcome", flex: 1, children: [{ type: "Column", key: "tgWelcomeColumn", fill: true,
    padding: { compact: 16, expanded: 24 }, gap: 16, crossAxisAlignment: "center", children: [
      framed, { type: "Row", key: "tgWelcomeButtons", gap: 12, mainAxisAlignment: "center", children: buttons }] }] };
}

/** The floating "Telegram" button of the home: Kino's own link sheet (a QR on a TV), no plugin call. */
function tgFab(ctx) {
  const t = tgOf(ctx);
  return { type: "FloatingActionButton", key: "tgFab", icon: "send", labelText: "Telegram", labelTextEn: "Telegram", onPressed: goUrl(t ? t.url : TG_URL, ctx && ctx.lang) };
}

/**
 * The answer to `tgJoin`: arg "close" (the welcome's Close) marks the welcome seen and draws the home again; anything else (the
 * welcome's picture or Join, or none) opens the link, marking a showing welcome seen. Null for any other event, or without a
 * `state.tg`. `k`: as tgOpen's (the welcomeVersion comes from the config kept by tgLoad).
 */
function tgHandle(event, k) {
  const name = event && (event.name != null ? event.name : event.event);
  if (name !== "tgJoin") return null;
  const t = tgOf(event);
  if (!t) return null;
  const closing = event.arg === "close";
  if (!closing && !t.welcome) return goUrl(t.url, event.lang);
  const kept = readCache(k);
  const cfg = kept && tgParse(kept.cfg);
  if (cfg) tgMarkWelcomed(cfg.welcomeVersion, k);
  const state = { state: { tg: { ...t, welcome: false } } };
  return closing ? state : { ...goUrl(t.url, event.lang), ...state };
}

/**
 * A home tree with what `state.tg` allows. While the welcome is due: the welcome in place of the home, on a Scaffold that keeps
 * the home's `appBar` (a Scaffold's) and `every` (the background loading goes on); no FAB. Else the floating button (unless the
 * tree has one: Kino draws one per screen): a Scaffold gets it in its slot, any other root with children as a child, a root with
 * neither is wrapped in a Scaffold. Without a `state.tg` the tree comes back as it was. Never mutates the tree.
 */
function tgDecorate(tree, ctx) {
  const t = tgOf(ctx);
  if (!t || (!t.fab && !t.welcome) || !tree || typeof tree !== "object") return tree;
  if (!t.welcome && ctx && ctx.device === "tv") return tree; // no floating button on a TV (owner, 2026-12-26)
  if (t.welcome) {
    // Back is left to Kino (it closes the screen; the welcome shows again on the next opening).
    return { type: "Scaffold", ...(tree.type === "Scaffold" && tree.appBar ? { appBar: tree.appBar } : {}),
      ...(tree.every ? { every: tree.every } : {}), body: tgWelcomeView(ctx) };
  }
  if (tree.type !== "Scaffold") {
    if (Array.isArray(tree.children)) {
      return tree.children.some((n) => n && n.type === "FloatingActionButton") ? tree : { ...tree, children: [...tree.children, tgFab(ctx)] };
    }
    return tgDecorate({ type: "Scaffold", body: tree }, ctx);
  }
  return tree.floatingActionButton ? tree : { ...tree, floatingActionButton: tgFab(ctx) };
}
return { tgOpen, tgPlainHome, tgDecorate, tgHandle };
})();
