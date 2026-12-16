// Truecaller — pantalla propia (apiVersion 14). Replica del cliente Python del APK 26.48.7.
// kino.fetch usa OkHttp/Conscrypt (igual que el APK) → mismo JA3, sin throttle por fingerprint.
// La búsqueda va con el Bearer installationId; «Renovar» usa el clientSecret sellado (credentials/exchange).

const UA = "Truecaller/26.48.7 (Android;12)";

const bearer = () => ({ "user-agent": UA, "authorization": "Bearer " + kino.config.get("installationId"), "accept": "application/json" });

function linesOf(d) {
  const lines = [];
  const phones = (d.phones || []).map((p) => [p.e164Format, p.numberType, p.carrier].filter(Boolean).join(" ")).filter(Boolean);
  const loc = (d.addresses || []).map((a) => [a.street, a.city, a.countryCode].filter(Boolean).join(" ")).filter(Boolean);
  const mails = (d.internetAddresses || []).map((e) => e.id).filter(Boolean);
  if (phones.length) lines.push({ label: "Tel", labelEn: "Phone", text: phones.join(" · ") });
  if (loc.length) lines.push({ label: "Ubicación", labelEn: "Location", text: loc.join(" | ") });
  if (mails.length) lines.push({ label: "Email", labelEn: "Email", text: mails.join(" ") });
  return { name: d.name || "(sin nombre)", tags: Array.isArray(d.tags) ? d.tags.slice(0, 8) : [], lines };
}

function resultCard(r, i) {
  const children = [{ type: "text", style: "h4", text: r.name }];
  for (const l of r.lines) {
    children.push({ type: "row", gap: 6, align: "start", children: [
      { type: "text", style: "caption", color: "muted", text: l.label + ":", textEn: l.labelEn + ":" },
      { type: "text", style: "p", weight: 1, text: l.text },
    ] });
  }
  if (r.tags.length) children.push({ type: "row", gap: 6, wrap: true, children: r.tags.map((t, k) => ({ type: "badge", key: "tg" + k, text: String(t) })) });
  return { type: "card", key: "r" + i, variant: "outlined", radius: "medium", children: [{ type: "col", gap: 6, padding: 12, children }] };
}

function body(state) {
  if (state.loading) return { type: "row", key: "loading", padding: 16, children: [{ type: "progress", label: "Buscando…", labelEn: "Searching…", weight: 1 }] };
  if (state.status) return { type: "banner", key: "status", role: state.statusRole || "error", text: state.status, textEn: state.statusEn || state.status };
  const results = Array.isArray(state.results) ? state.results : [];
  if (results.length) return { type: "scroll", key: "results", weight: 1, children: [{ type: "col", gap: 10, padding: { left: 16, right: 16, bottom: 16 }, children: results.map(resultCard) }] };
  return { type: "col", key: "empty", padding: 24, align: "center", children: [
    { type: "text", style: "p", color: "muted", align: "center", text: "Escribe un número y pulsa Buscar.", textEn: "Type a number and press Search." },
  ] };
}

export async function screen({ state }) {
  return {
    type: "col",
    children: [
      { type: "form", key: "searchForm", onSubmit: "search", children: [
        { type: "row", gap: 8, align: "end", padding: { left: 16, right: 16, top: 16 }, children: [
          { type: "textInput", key: "q", label: "Número", labelEn: "Number", hint: "3154645234", weight: 1, required: true, maxLength: 24 },
          { type: "textInput", key: "cc", label: "País", labelEn: "Country", value: state.country || "CO", maxLength: 2 },
          { type: "button", label: "Buscar", labelEn: "Search", icon: "search", submit: true },
        ] },
      ] },
      { type: "divider", key: "line" },
      body(state),
      { type: "divider", key: "line2" },
      { type: "row", key: "foot", gap: 8, align: "center", padding: { left: 16, right: 16, bottom: 12 }, children: [
        { type: "text", style: "caption", color: "muted", weight: 1, text: "El token se rota: renuévalo si da 401.", textEn: "The token rotates: renew it on a 401." },
        { type: "button", variant: "text", icon: "refresh", label: "Renovar ID", labelEn: "Renew ID", onTap: "renew" },
      ] },
    ],
  };
}

export async function screenEvent({ name, value }) {
  switch (name) {
    case "open":
      return { state: { country: (kino.config.get("country") || "CO") } };

    case "search": {
      const q = String((value && value.q) || "").trim();
      const cc = String((value && value.cc) || kino.config.get("country") || "CO").trim().toUpperCase();
      if (!q) return { toast: { text: "Escribe un número", textEn: "Type a number", role: "warning" } };
      if (!kino.config.get("installationId")) {
        return { state: { results: [], status: "Falta el Installation ID. Ponlo en los ajustes del plugin.", statusEn: "Missing Installation ID. Set it in the plugin settings.", statusRole: "warning" } };
      }
      const url = "https://search5-noneu.truecaller.com/v2/search?q=" + encodeURIComponent(q) + "&countryCode=" + encodeURIComponent(cc) + "&type=4&encoding=json";
      let r;
      try {
        r = await kino.fetch(url, { headers: bearer() });
      } catch (e) {
        return { state: { results: [], status: "No se pudo conectar", statusEn: "Could not connect", statusRole: "error" } };
      }
      if (r.status === 429) return { state: { results: [], status: "Límite alcanzado: espera unos minutos.", statusEn: "Rate limit: wait a few minutes.", statusRole: "warning" } };
      if (r.status === 401) return { state: { results: [], status: "Installation ID inválido o expirado. Pulsa «Renovar ID».", statusEn: "Installation ID invalid or expired. Press “Renew ID”.", statusRole: "error" } };
      if (!r.ok) return { state: { results: [], status: "Truecaller respondió HTTP " + r.status, statusEn: "Truecaller returned HTTP " + r.status, statusRole: "error" } };

      let data = [];
      try { data = (r.json().data) || []; } catch { data = []; }
      const results = data.map(linesOf);
      return { state: { country: cc, results, status: results.length ? null : "Sin resultados para " + q, statusEn: results.length ? null : "No results for " + q, statusRole: "info" } };
    }

    case "renew": {
      if (!kino.config.get("installationId")) return { toast: { text: "Primero pon un Installation ID", textEn: "Set an Installation ID first", role: "warning" } };
      let r;
      try {
        r = await kino.fetch("https://account-noneu.truecaller.com/v1/credentials/exchange", {
          method: "POST",
          headers: { "user-agent": UA, "clientsecret": kino.secret("clientSecret"), "content-type": "application/json; charset=UTF-8" },
          body: JSON.stringify({ installationId: kino.config.get("installationId") }),
        });
      } catch {
        return { toast: { text: "No se pudo renovar", textEn: "Could not renew", role: "error" } };
      }
      let newId = null;
      try { newId = r.ok ? (r.json().installationId || null) : null; } catch { newId = null; }
      if (!newId) return { toast: { text: "El servidor no devolvió un ID (HTTP " + r.status + ")", textEn: "Server returned no ID (HTTP " + r.status + ")", role: "error" } };
      return { config: { installationId: newId }, toast: { text: "Installation ID renovado", textEn: "Installation ID renewed", role: "success", ms: 2500 } };
    }

    default:
      return null;
  }
}
