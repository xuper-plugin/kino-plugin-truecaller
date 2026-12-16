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

export async function screen({ state }) {
  const s = state || {};
  return { type: "col", children: [
    { type: "scroll", key: "main", weight: 1, children: [
      { type: "col", key: "mainCol", gap: 16, padding: 16, children: [header(), searchForm(s), content(s)] },
    ] },
    settingsSheet(s),
  ] };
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

export async function screenEvent({ name, value, arg, state }) {
  const s = state || {};
  switch (name) {
    case "open":
      return { state: { country: s.country || defaultCc(), defCc: defaultCc(), recent: loadRecent() } };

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
