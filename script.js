"use strict";

/* ONDA — apartado personal con Spotify (Authorization Code + PKCE).
   Sin client secret: el Client ID es público y va en config.js.
   El token vive solo en sessionStorage (se borra al cerrar la pestaña). */

const CLIENT_ID = String(window.ONDA_SPOTIFY_CLIENT_ID || "").trim();
const REDIRECT_URI = location.origin + location.pathname;
const SCOPES = "user-top-read playlist-modify-public playlist-modify-private ugc-image-upload";
const AUTH_URL = "https://accounts.spotify.com/authorize";
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const API_BASE = "https://api.spotify.com/v1";
const AUTOMATIC_API_BASE = String(window.ONDA_AUTOMATIC_API_BASE || "").trim().replace(/\/+$/, "");

const KEYS = {
  verifier: "onda-pkce-verifier",
  state: "onda-pkce-state",
  token: "onda-token",
  tokenExpiry: "onda-token-expiry",
  createdPlaylist: "onda-created-playlist",
  tokenScope: "onda-token-scope",
  customClientId: "onda-custom-client-id",
  loginClientId: "onda-login-client-id"
};

const els = {
  notice: document.getElementById("personalNotice"),
  disconnected: document.getElementById("disconnectedView"),
  connected: document.getElementById("connectedView"),
  connectBtn: document.getElementById("connectBtn"),
  customClientId: document.getElementById("customClientId"),
  customConnectBtn: document.getElementById("customConnectBtn"),
  personalStats: document.getElementById("personalStats"),
  headerConnectBtn: document.getElementById("headerConnectBtn"),
  logoutBtn: document.getElementById("logoutBtn"),
  profilePhoto: document.getElementById("profilePhoto"),
  profileName: document.getElementById("profileName"),
  genresWrap: document.getElementById("genresWrap"),
  genres: document.getElementById("genres"),
  topTracks: document.getElementById("topTracks"),
  tracksEmpty: document.getElementById("tracksEmpty"),
  topArtists: document.getElementById("topArtists"),
  artistsEmpty: document.getElementById("artistsEmpty"),
  monthlyCopy: document.getElementById("monthlyCopy"),
  createPlaylistBtn: document.getElementById("createPlaylistBtn"),
  playlistConfirm: document.getElementById("playlistConfirm"),
  playlistConfirmText: document.getElementById("playlistConfirmText"),
  confirmCreateBtn: document.getElementById("confirmCreateBtn"),
  cancelCreateBtn: document.getElementById("cancelCreateBtn"),
  playlistStatus: document.getElementById("playlistStatus"),
  copyRedirectBtn: document.getElementById("copyRedirectBtn"),
  copyRedirectStatus: document.getElementById("copyRedirectStatus"),
  monthBanner: document.getElementById("monthBanner"),
  monthBannerText: document.getElementById("monthBannerText"),
  monthBannerBtn: document.getElementById("monthBannerBtn"),
  personalMovement: document.getElementById("personalMovement"),
  snapshotMovement: document.getElementById("snapshotMovement"),
  deleteHistoryBtn: document.getElementById("deleteHistoryBtn"),
  monthlyTitle: document.getElementById("monthlyTitle"),
  coverWrap: document.getElementById("coverWrap"),
  coverPreview: document.getElementById("coverPreview"),
  coverDownload: document.getElementById("coverDownload"),
  coverScopeNote: document.getElementById("coverScopeNote"),
  automaticConsent: document.getElementById("automaticConsent"),
  automaticOptInBtn: document.getElementById("automaticOptInBtn"),
  automaticOptOutBtn: document.getElementById("automaticOptOutBtn"),
  automaticStatus: document.getElementById("automaticStatus")
};

let currentRange = "short_term";
let currentUserId = "";
let creatingPlaylist = false;
let pendingCreateAgain = false;
let shortTracks = [];
let shortArtists = [];
let coverState = null; // { objectUrl, base64, filename }
// Refresh token solo en memoria, solo tras el login, solo para enviarlo en el
// opt-in automático con consentimiento explícito. Nunca se guarda ni se loguea.
let pendingRefreshToken = "";

const LOCAL_KEYS = {
  snapshots: "onda-monthly-snapshots",
  playlistRecords: "onda-playlist-records"
};

function readLocal(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function writeLocal(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sin almacenamiento: la página sigue funcionando */ }
}
function ownerKey() {
  // Huella local de la cuenta (no el id ni el correo) para no mezclar historiales en un mismo navegador.
  let hash = 5381;
  const raw = String(currentUserId || "anon");
  for (let i = 0; i < raw.length; i++) hash = ((hash << 5) + hash + raw.charCodeAt(i)) >>> 0;
  return "u" + hash.toString(36);
}

/* ---------- utilidades seguras ---------- */

function safeSpotifyUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:") return "";
    if (url.hostname !== "open.spotify.com") return "";
    return url.href;
  } catch {
    return "";
  }
}

function safeImageUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:") return "";
    if (url.hostname === "i.scdn.co" || url.hostname.endsWith(".scdn.co")) return url.href;
    return "";
  } catch {
    return "";
  }
}

function pickImage(images, preferredWidth) {
  if (!Array.isArray(images) || !images.length) return "";
  const sorted = images
    .filter((img) => img && safeImageUrl(img.url))
    .sort((a, b) => Math.abs((a.width || 0) - preferredWidth) - Math.abs((b.width || 0) - preferredWidth));
  return sorted.length ? safeImageUrl(sorted[0].url) : "";
}

function showNotice(message, isError) {
  els.notice.textContent = message;
  els.notice.classList.toggle("is-error", Boolean(isError));
  els.notice.hidden = !message;
}

function monthLabel(date) {
  const label = new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric" }).format(date || new Date());
  return label.charAt(0).toUpperCase() + label.slice(1);
}

const MONTH_NAMES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
function monthNameYear(date) {
  return MONTH_NAMES[date.getMonth()] + " " + date.getFullYear();
}
function monthKeyOf(date) {
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
}
/* En los primeros 10 días del mes, la playlist es la del mes que acaba de terminar
   (Spotify entrega el top de ~4 semanas: ahí es cuando mejor representa ese mes).
   El resto del mes, la playlist es la del mes en curso. */
function targetPlaylistDate(now) {
  const date = now || new Date();
  if (date.getDate() <= 10) return new Date(date.getFullYear(), date.getMonth() - 1, 1);
  return new Date(date.getFullYear(), date.getMonth(), 1);
}
function monthlyPlaylistName() {
  return "ONDA · Lo más escuchado de " + monthNameYear(targetPlaylistDate());
}

/* ---------- PKCE ---------- */

function randomString(length) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const byte of bytes) out += chars[byte % chars.length];
  return out;
}

function base64Url(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function codeChallenge(verifier) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(digest);
}

function validClientId(value) {
  return /^[A-Za-z0-9]{20,40}$/.test(String(value || "").trim());
}

async function startLogin(clientId) {
  const useClientId = String(clientId || CLIENT_ID || "").trim();
  if (!validClientId(useClientId)) {
    showNotice("La conexión con Spotify todavía se está configurando. Vuelve en un rato 🎧", true);
    document.getElementById("personal").scrollIntoView({ behavior: "smooth" });
    return;
  }
  sessionStorage.setItem(KEYS.loginClientId, useClientId);
  const verifier = randomString(96);
  const state = randomString(32);
  sessionStorage.setItem(KEYS.verifier, verifier);
  sessionStorage.setItem(KEYS.state, state);
  const params = new URLSearchParams({
    client_id: useClientId,
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    state,
    code_challenge_method: "S256",
    code_challenge: await codeChallenge(verifier)
  });
  location.assign(AUTH_URL + "?" + params.toString());
}

function getToken() {
  const token = sessionStorage.getItem(KEYS.token) || "";
  const expiry = Number(sessionStorage.getItem(KEYS.tokenExpiry) || 0);
  if (!token || (expiry && Date.now() > expiry)) return "";
  return token;
}

function saveToken(token, expiresInSeconds, scope) {
  if (typeof scope === "string") sessionStorage.setItem(KEYS.tokenScope, scope);
  sessionStorage.setItem(KEYS.token, token);
  const ttl = Number(expiresInSeconds) > 0 ? Number(expiresInSeconds) : 3600;
  sessionStorage.setItem(KEYS.tokenExpiry, String(Date.now() + (ttl - 60) * 1000));
}

function clearSession() {
  for (const key of Object.values(KEYS)) sessionStorage.removeItem(key);
  currentUserId = "";
  pendingRefreshToken = "";
}

async function exchangeCode(code) {
  const verifier = sessionStorage.getItem(KEYS.verifier) || "";
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT_URI,
    client_id: sessionStorage.getItem(KEYS.loginClientId) || CLIENT_ID,
    code_verifier: verifier
  });
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString()
  });
  const data = await response.json().catch(() => ({}));
  sessionStorage.removeItem(KEYS.verifier);
  sessionStorage.removeItem(KEYS.state);
  if (!response.ok || !data.access_token) {
    throw new Error("token_exchange_failed");
  }
  saveToken(data.access_token, data.expires_in, data.scope);
  pendingRefreshToken = typeof data.refresh_token === "string" ? data.refresh_token : "";
}

/* ---------- API de Spotify ---------- */

class SpotifyError extends Error {
  constructor(status) {
    super("spotify_" + status);
    this.status = status;
  }
}

async function api(path, options) {
  const token = getToken();
  if (!token) throw new SpotifyError(401);
  const response = await fetch(API_BASE + path, {
    method: (options && options.method) || "GET",
    headers: {
      Authorization: "Bearer " + token,
      ...(options && options.body ? { "Content-Type": "application/json" } : {})
    },
    body: options && options.body ? JSON.stringify(options.body) : undefined
  });
  if (!response.ok) throw new SpotifyError(response.status);
  if (response.status === 204) return {};
  return response.json().catch(() => ({}));
}

function friendlyError(error) {
  const status = error && error.status;
  if (status === 403) {
    return "Tu cuenta aún no está autorizada en la app de ONDA (Spotify la limita a 5 cuentas). Entra con tu propia app gratuita en la ruta «Soy nuevo» de abajo, o pídele a SoyMr que te agregue 🙏";
  }
  if (status === 401) {
    return "Tu sesión de Spotify venció. Conecta tu cuenta otra vez para seguir.";
  }
  if (status === 429) {
    return "Spotify nos pidió bajarle un poco el ritmo. Espera un minuto y vuelve a intentar.";
  }
  return "Algo salió mal hablando con Spotify. Revisa tu conexión e inténtalo de nuevo.";
}

/* ---------- pintado (siempre con textContent, nunca HTML de la API) ---------- */

function spotifyLink(url, label) {
  const safe = safeSpotifyUrl(url);
  if (!safe) return null;
  const link = document.createElement("a");
  link.className = "text-link";
  link.href = safe;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = label;
  return link;
}

function renderTracks(tracks) {
  els.topTracks.replaceChildren();
  els.tracksEmpty.hidden = tracks.length > 0;
  tracks.forEach((track, index) => {
    const item = document.createElement("li");
    item.className = "track";

    const rank = document.createElement("span");
    rank.className = "track-rank";
    rank.textContent = String(index + 1);
    item.append(rank);

    const cover = pickImage(track.album && track.album.images, 160);
    if (cover) {
      const img = document.createElement("img");
      img.src = cover;
      img.alt = "";
      img.loading = "lazy";
      img.width = 56;
      img.height = 56;
      item.append(img);
    } else {
      const fallback = document.createElement("span");
      fallback.className = "track-cover-fallback";
      fallback.textContent = "🎵";
      item.append(fallback);
    }

    const copy = document.createElement("div");
    copy.className = "track-copy";
    const name = document.createElement("p");
    name.className = "track-name";
    name.textContent = track.name || "Canción sin título";
    const artists = document.createElement("p");
    artists.className = "track-artists";
    artists.textContent = Array.isArray(track.artists)
      ? track.artists.map((artist) => artist && artist.name).filter(Boolean).join(", ")
      : "";
    copy.append(name, artists);
    item.append(copy);

    const link = spotifyLink(track.external_urls && track.external_urls.spotify, "Escuchar ↗");
    if (link) item.append(link);
    els.topTracks.append(item);
  });
}

function renderArtists(artists) {
  els.topArtists.replaceChildren();
  els.artistsEmpty.hidden = artists.length > 0;
  artists.forEach((artist, index) => {
    const item = document.createElement("li");
    item.className = "artist";

    const photo = pickImage(artist.images, 200);
    if (photo) {
      const img = document.createElement("img");
      img.src = photo;
      img.alt = "";
      img.loading = "lazy";
      img.width = 96;
      img.height = 96;
      item.append(img);
    } else {
      const fallback = document.createElement("span");
      fallback.className = "artist-fallback";
      fallback.textContent = "⭐";
      item.append(fallback);
    }

    const name = document.createElement("p");
    name.className = "artist-name";
    name.textContent = artist.name || "Artista";
    const rank = document.createElement("p");
    rank.className = "artist-rank";
    rank.textContent = "#" + (index + 1) + " en tu top";
    item.append(name, rank);

    const link = spotifyLink(artist.external_urls && artist.external_urls.spotify, "Ver en Spotify ↗");
    if (link) item.append(link);
    els.topArtists.append(item);
  });
}

function genreCounts(artists) {
  const counts = new Map();
  for (const artist of artists) {
    if (!Array.isArray(artist.genres)) continue;
    for (const genre of artist.genres) {
      const clean = String(genre || "").trim();
      if (clean) counts.set(clean, (counts.get(clean) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

function renderGenres(artists) {
  const top = genreCounts(artists).slice(0, 8);
  els.genres.replaceChildren();
  els.genresWrap.hidden = top.length === 0;
  for (const [genre] of top) {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.textContent = genre;
    els.genres.append(chip);
  }
}

function formatDuration(ms) {
  const totalSeconds = Math.round(Number(ms || 0) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return minutes + ":" + seconds;
}

function personalStats(tracks, artists) {
  const durations = tracks.map((t) => Number(t && t.duration_ms)).filter((n) => n > 0);
  const explicitKnown = tracks.filter((t) => t && typeof t.explicit === "boolean");
  const genres = genreCounts(artists);
  return {
    topArtist: artists.length ? (artists[0].name || "—") : "—",
    topTrack: tracks.length ? (tracks[0].name || "—") : "—",
    topGenre: genres.length ? genres[0][0] : "—",
    avgDuration: durations.length ? formatDuration(durations.reduce((a, b) => a + b, 0) / durations.length) : "—",
    explicitPct: explicitKnown.length
      ? Math.round((explicitKnown.filter((t) => t.explicit).length / explicitKnown.length) * 100) + "%"
      : "—",
    counts: tracks.length + " canciones · " + artists.length + " artistas"
  };
}

function renderPersonalStats(tracks, artists) {
  if (!els.personalStats) return;
  const stats = personalStats(tracks, artists);
  const cards = [
    ["⭐ Tu artista #1", stats.topArtist],
    ["🔥 Tu canción #1", stats.topTrack],
    ["🎧 Género dominante", stats.topGenre],
    ["⏱️ Duración promedio de tu top", stats.avgDuration],
    ["🅴 Canciones explícitas en tu top", stats.explicitPct],
    ["📚 En tu top", stats.counts]
  ];
  els.personalStats.replaceChildren();
  for (const [label, value] of cards) {
    const card = document.createElement("article");
    card.className = "stat-card";
    const v = document.createElement("p");
    v.className = "stat-value";
    v.textContent = value;
    const l = document.createElement("p");
    l.className = "stat-label";
    l.textContent = label;
    card.append(v, l);
    els.personalStats.append(card);
  }
}

/* ---------- carga del apartado personal ---------- */

function setConnectedUi(connected) {
  els.disconnected.hidden = connected;
  els.connected.hidden = !connected;
  els.headerConnectBtn.textContent = connected ? "Mi top 🎧" : "Conectar Spotify";
}

async function loadTop() {
  const [tracksData, artistsData] = await Promise.all([
    api("/me/top/tracks?time_range=" + currentRange + "&limit=20"),
    api("/me/top/artists?time_range=" + currentRange + "&limit=20")
  ]);
  const tracks = Array.isArray(tracksData.items) ? tracksData.items : [];
  const artists = Array.isArray(artistsData.items) ? artistsData.items : [];
  if (currentRange === "short_term") {
    shortTracks = tracks;
    shortArtists = artists;
  }
  renderTracks(tracks);
  renderArtists(artists);
  renderGenres(artists);
  renderPersonalStats(tracks, artists);
}

async function loadPersonal() {
  const me = await api("/me");
  currentUserId = String(me.id || "");
  els.profileName.textContent = me.display_name || "Tu cuenta de Spotify";
  const photo = pickImage(me.images, 160);
  if (photo) {
    els.profilePhoto.src = photo;
    els.profilePhoto.hidden = false;
  } else {
    els.profilePhoto.hidden = true;
    els.profilePhoto.removeAttribute("src");
  }
  setConnectedUi(true);
  updateMonthlyUi();
  await loadTop();
  showCreatedPlaylistIfAny();
  updateMonthBanner();
  await loadMovement();
  generateCoverPreview().catch(() => { /* la portada es un extra: si falla, la playlist sigue */ });
  initAutomatic().catch(() => { /* el estado automático es un extra */ });
}

async function initPersonal() {
  const params = new URLSearchParams(location.search);
  const code = params.get("code");
  const state = params.get("state");
  const authError = params.get("error");

  if (code || authError) {
    history.replaceState({}, "", location.pathname + location.hash);
  }

  if (authError) {
    showNotice("No se conectó tu Spotify. Cuando quieras, inténtalo de nuevo.", true);
    return;
  }

  try {
    if (code) {
      if (!state || state !== sessionStorage.getItem(KEYS.state)) {
        clearSession();
        showNotice("La conexión con Spotify no se pudo verificar. Inténtalo de nuevo.", true);
        return;
      }
      await exchangeCode(code);
      showNotice("¡Listo! Tu Spotify quedó conectado 🎧", false);
    }
    if (getToken()) {
      await loadPersonal();
    }
  } catch (error) {
    if (error && error.status === 401) clearSession();
    setConnectedUi(false);
    showNotice(friendlyError(error), true);
  }
}


/* ---------- tu movimiento + foto mensual local ---------- */

function deltaChip(currentPos, previousPos, newLabel) {
  const chip = document.createElement("span");
  if (!previousPos) {
    chip.className = "delta delta-new";
    chip.textContent = newLabel || "NUEVO";
    return chip;
  }
  const diff = previousPos - currentPos;
  if (diff > 0) { chip.className = "delta delta-up"; chip.textContent = "▲ subió " + diff; }
  else if (diff < 0) { chip.className = "delta delta-down"; chip.textContent = "▼ bajó " + Math.abs(diff); }
  else { chip.className = "delta delta-same"; chip.textContent = "= igual"; }
  return chip;
}

function movementRows(current, previous, previousLabel, newLabel) {
  const list = document.createElement("ol");
  list.className = "move-list move-list-compact";
  const prevIndex = new Map();
  previous.forEach((item, i) => { if (item && item.id) prevIndex.set(item.id, i + 1); });
  current.slice(0, 10).forEach((item, i) => {
    const row = document.createElement("li");
    row.className = "move-row";
    const pos = document.createElement("span");
    pos.className = "rank-pos";
    pos.textContent = String(i + 1);
    const name = document.createElement("span");
    name.className = "move-name";
    name.textContent = item.name || "—";
    row.append(pos, name);
    const prevPos = item.id ? prevIndex.get(item.id) : undefined;
    if (prevPos) {
      const note = document.createElement("small");
      note.className = "move-prev";
      note.textContent = previousLabel + ": #" + prevPos;
      row.append(note);
    }
    row.append(deltaChip(i + 1, prevPos, newLabel));
    list.append(row);
  });
  return list;
}

function movementHeading(text) {
  const h = document.createElement("h4");
  h.className = "movement-heading";
  h.textContent = text;
  return h;
}
function movementNote(text) {
  const p = document.createElement("p");
  p.className = "movement-note";
  p.textContent = text;
  return p;
}

function slimTop(items, isTrack) {
  return (Array.isArray(items) ? items : []).slice(0, 10)
    .filter((item) => item && item.id && item.name)
    .map((item) => isTrack
      ? { id: item.id, name: item.name, artist: (item.artists && item.artists[0] && item.artists[0].name) || "" }
      : { id: item.id, name: item.name });
}

async function loadMovement() {
  // 4 semanas vs 6 meses
  try {
    if (!shortArtists.length) {
      const [t, a] = await Promise.all([
        api("/me/top/tracks?time_range=short_term&limit=20"),
        api("/me/top/artists?time_range=short_term&limit=20")
      ]);
      shortTracks = Array.isArray(t.items) ? t.items : [];
      shortArtists = Array.isArray(a.items) ? a.items : [];
    }
    const medium = await api("/me/top/artists?time_range=medium_term&limit=20");
    const mediumArtists = Array.isArray(medium.items) ? medium.items : [];
    els.personalMovement.replaceChildren();
    if (!shortArtists.length) {
      els.personalMovement.append(movementNote("Todavía no hay suficientes escuchas para ver tu movimiento. Escucha un poco más y vuelve 🎧"));
    } else {
      els.personalMovement.append(
        movementHeading("Tus artistas: últimas 4 semanas vs 6 meses"),
        movementRows(slimTop(shortArtists), slimTop(mediumArtists), "en 6 meses", "NUEVO EN TU TOP")
      );
      const shortIds = new Set(shortArtists.slice(0, 10).map((a) => a.id));
      const dropped = mediumArtists.slice(0, 10).filter((a) => !shortIds.has(a.id)).map((a) => a.name).filter(Boolean);
      if (dropped.length) {
        els.personalMovement.append(movementNote("📉 Salieron de tu top reciente: " + dropped.join(" · ")));
      }
    }
  } catch {
    els.personalMovement.replaceChildren(movementNote("No pudimos cargar tu movimiento ahorita. Tu top sigue aquí abajo 👇"));
  }

  // Foto mensual local y comparación contra el mes guardado anterior
  const all = readLocal(LOCAL_KEYS.snapshots, {});
  const mine = (all && typeof all === "object" && all[ownerKey()]) || {};
  const thisMonth = monthKeyOf(new Date());
  const previousMonths = Object.keys(mine).filter((key) => key < thisMonth).sort();
  const previousKey = previousMonths.length ? previousMonths[previousMonths.length - 1] : "";
  const previous = previousKey ? mine[previousKey] : null;

  els.snapshotMovement.replaceChildren();
  if (previous && Array.isArray(previous.artists) && previous.artists.length && shortArtists.length) {
    const prevDate = new Date(Number(previousKey.slice(0, 4)), Number(previousKey.slice(5, 7)) - 1, 1);
    els.snapshotMovement.append(
      movementHeading("Contra tu foto guardada de " + monthNameYear(prevDate)),
      movementRows(slimTop(shortArtists), previous.artists, "ese mes", "NUEVO")
    );
  } else {
    els.snapshotMovement.append(movementNote(
      "📸 Guardamos tu foto de este mes en este dispositivo. El próximo mes que entres, aquí verás quién subió y quién bajó contra esta foto."
    ));
  }
  if (shortArtists.length || shortTracks.length) {
    mine[thisMonth] = {
      month: thisMonth,
      artists: slimTop(shortArtists),
      tracks: slimTop(shortTracks, true),
      savedAt: new Date().toISOString()
    };
    all[ownerKey()] = mine;
    writeLocal(LOCAL_KEYS.snapshots, all);
  }
}

/* ---------- portada generada (canvas 1000×1000, JPEG <256 KB) ---------- */

function fitFont(ctx, text, maxWidth, baseSize, weight) {
  let size = baseSize;
  while (size > 28) {
    ctx.font = weight + " " + size + "px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 6;
  }
  return size;
}

function drawCover(artistName, trackName, monthText) {
  const canvas = document.createElement("canvas");
  canvas.width = 1000;
  canvas.height = 1000;
  const ctx = canvas.getContext("2d");
  const grad = ctx.createLinearGradient(0, 0, 1000, 1000);
  grad.addColorStop(0, "#0b0f0c");
  grad.addColorStop(0.55, "#0f3d22");
  grad.addColorStop(1, "#3b1454");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1000, 1000);
  // Ondas
  const waveColors = ["rgba(30,215,96,.55)", "rgba(126,231,135,.4)", "rgba(168,85,247,.45)", "rgba(236,72,153,.35)"];
  waveColors.forEach((color, i) => {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 10 - i;
    const baseY = 640 + i * 70;
    for (let x = 0; x <= 1000; x += 8) {
      const y = baseY + Math.sin((x / 1000) * Math.PI * 3 + i * 1.3) * 46;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  });
  ctx.textAlign = "left";
  ctx.fillStyle = "#1ed760";
  ctx.font = "900 92px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText("ONDA", 72, 150);
  ctx.fillStyle = "#f4f7f4";
  fitFont(ctx, monthText, 856, 64, "800");
  ctx.fillText(monthText, 72, 238);
  ctx.fillStyle = "rgba(244,247,244,.75)";
  ctx.font = "700 34px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText("LO MÁS ESCUCHADO DE", 72, 330);
  ctx.fillStyle = "#ffffff";
  fitFont(ctx, artistName, 856, 104, "900");
  ctx.fillText(artistName, 72, 448);
  ctx.fillStyle = "rgba(244,247,244,.85)";
  const trackLabel = "🔥 " + trackName;
  fitFont(ctx, trackLabel, 856, 52, "700");
  ctx.fillText(trackLabel, 72, 536);
  ctx.fillStyle = "rgba(244,247,244,.65)";
  ctx.font = "600 32px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText("onda.soymr.fun", 72, 936);
  return canvas;
}

function canvasToJpeg(canvas, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

async function blobToBase64(blob) {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 32768;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function generateCoverPreview() {
  const artistName = (shortArtists[0] && shortArtists[0].name) ||
    (shortTracks[0] && shortTracks[0].artists && shortTracks[0].artists[0] && shortTracks[0].artists[0].name) || "";
  const trackName = (shortTracks[0] && shortTracks[0].name) || "";
  if (!artistName || !trackName) {
    els.coverWrap.hidden = true;
    coverState = null;
    return null;
  }
  const target = targetPlaylistDate();
  const canvas = drawCover(artistName, trackName, monthNameYear(target));
  let blob = null;
  for (const quality of [0.9, 0.82, 0.74, 0.66, 0.58]) {
    blob = await canvasToJpeg(canvas, quality);
    // Spotify: payload base64 máximo 256 KB → el JPEG debe quedar debajo de ~190 KB.
    if (blob && blob.size < 190 * 1024) break;
  }
  if (!blob) return null;
  const base64 = await blobToBase64(blob);
  if (coverState && coverState.objectUrl) URL.revokeObjectURL(coverState.objectUrl);
  const objectUrl = URL.createObjectURL(blob);
  coverState = { objectUrl, base64, filename: "onda-" + monthKeyOf(target) + ".jpg" };
  els.coverPreview.src = objectUrl;
  els.coverDownload.href = objectUrl;
  els.coverDownload.download = coverState.filename;
  els.coverWrap.hidden = false;
  const scope = sessionStorage.getItem(KEYS.tokenScope) || "";
  els.coverScopeNote.hidden = scope.includes("ugc-image-upload");
  return coverState;
}

async function uploadCover(playlistId) {
  const cover = coverState || (await generateCoverPreview());
  if (!cover) throw new Error("cover_unavailable");
  const token = getToken();
  if (!token) throw new SpotifyError(401);
  const response = await fetch(API_BASE + "/playlists/" + encodeURIComponent(playlistId) + "/images", {
    method: "PUT",
    headers: { Authorization: "Bearer " + token, "Content-Type": "image/jpeg" },
    body: cover.base64
  });
  if (!response.ok) throw new SpotifyError(response.status);
}

/* ---------- playlist mensual ---------- */

function selectedVisibility() {
  const checked = document.querySelector('input[name="playlistVisibility"]:checked');
  return checked && checked.value === "private" ? "private" : "public";
}

function createdPlaylistRecord() {
  const records = readLocal(LOCAL_KEYS.playlistRecords, {});
  const record = records && records[ownerKey() + ":" + monthKeyOf(targetPlaylistDate())];
  return record && record.name ? record : null;
}

function saveCreatedPlaylistRecord(name, url) {
  const records = readLocal(LOCAL_KEYS.playlistRecords, {});
  records[ownerKey() + ":" + monthKeyOf(targetPlaylistDate())] = {
    name, url, createdAt: new Date().toISOString()
  };
  writeLocal(LOCAL_KEYS.playlistRecords, records);
}

function updateMonthlyUi() {
  const target = targetPlaylistDate();
  const label = monthNameYear(target);
  els.monthlyTitle.textContent = "Lo más escuchado de " + label;
  els.monthlyCopy.textContent =
    "Creamos «" + monthlyPlaylistName() + "» en tu cuenta con tus canciones más escuchadas de las últimas ~4 semanas, y le subimos la portada generada.";
  els.createPlaylistBtn.textContent = createdPlaylistRecord()
    ? "Crear otra playlist de " + label
    : "Crear mi playlist de " + label;
}

function updateMonthBanner() {
  const now = new Date();
  const isNewMonthWindow = now.getDate() <= 10;
  if (!isNewMonthWindow || createdPlaylistRecord()) {
    els.monthBanner.hidden = true;
    return;
  }
  const target = targetPlaylistDate(now);
  const currentMonth = MONTH_NAMES[now.getMonth()];
  els.monthBannerText.textContent =
    "📅 Ya es " + currentMonth + ": tu playlist de " + monthNameYear(target) + " está lista para crear.";
  els.monthBannerBtn.textContent = "Crear la de " + MONTH_NAMES[target.getMonth()];
  els.monthBanner.hidden = false;
}

function showPlaylistStatus(message, playlistUrl) {
  els.playlistStatus.replaceChildren();
  els.playlistStatus.append(document.createTextNode(message));
  const link = spotifyLink(playlistUrl, " Abrir mi playlist ↗");
  if (link) els.playlistStatus.append(link);
}

function showCreatedPlaylistIfAny() {
  const record = createdPlaylistRecord();
  updateMonthlyUi();
  if (!record) return;
  showPlaylistStatus(
    "Ya creaste tu playlist de " + monthNameYear(targetPlaylistDate()) + " («" + record.name + "»). Si quieres, puedes crear otra.",
    record.url
  );
}

function askCreateConfirmation() {
  if (creatingPlaylist) return;
  const record = createdPlaylistRecord();
  pendingCreateAgain = Boolean(record);
  const visibility = selectedVisibility() === "public" ? "pública 🌎" : "privada 🔒";
  els.playlistConfirmText.textContent =
    (record ? "Ya tienes creada la playlist de " + monthNameYear(targetPlaylistDate()) + ". " : "") +
    "¿Creamos «" + monthlyPlaylistName() + "» como playlist " + visibility +
    " en tu cuenta de Spotify, con tus canciones más escuchadas de las últimas ~4 semanas y su portada generada?";
  els.playlistConfirm.hidden = false;
  els.confirmCreateBtn.focus();
}

async function createMonthlyPlaylist() {
  if (creatingPlaylist) return;
  creatingPlaylist = true;
  els.confirmCreateBtn.disabled = true;
  els.createPlaylistBtn.disabled = true;
  showPlaylistStatus("Creando tu playlist… 🎵", "");
  try {
    const top = await api("/me/top/tracks?time_range=short_term&limit=30");
    const topTracks = Array.isArray(top.items) ? top.items : [];
    const uris = topTracks
      .map((track) => track && track.uri)
      .filter((uri) => typeof uri === "string" && uri.startsWith("spotify:track:"));
    if (!uris.length) {
      showPlaylistStatus("Todavía no hay suficientes escuchas para armar tu playlist. Escucha un poco más y vuelve 🎧", "");
      return;
    }
    shortTracks = topTracks;
    await generateCoverPreview().catch(() => null);

    const name = monthlyPlaylistName();
    const playlist = await api("/me/playlists", {
      method: "POST",
      body: {
        name,
        public: selectedVisibility() === "public",
        description: "Mi top de " + monthNameYear(targetPlaylistDate()) + ", creado en onda.soymr.fun"
      }
    });
    if (!playlist.id) throw new Error("playlist_create_failed");
    const url = safeSpotifyUrl(playlist.external_urls && playlist.external_urls.spotify);

    // Endpoint vigente desde febrero 2026: /items. Fallback a /tracks solo si el
    // primero responde 404/403 sin haber agregado nada (nunca se duplica).
    try {
      await api("/playlists/" + encodeURIComponent(playlist.id) + "/items", {
        method: "POST",
        body: { uris }
      });
    } catch (addError) {
      if (addError && (addError.status === 404 || addError.status === 403)) {
        try {
          await api("/playlists/" + encodeURIComponent(playlist.id) + "/tracks", {
            method: "POST",
            body: { uris }
          });
        } catch {
          showPlaylistStatus("La playlist «" + name + "» se creó, pero Spotify no dejó agregar las canciones. Quedó vacía en tu cuenta; inténtalo de nuevo en un rato.", url);
          return;
        }
      } else {
        showPlaylistStatus("La playlist «" + name + "» se creó, pero no pudimos agregar las canciones. Quedó vacía en tu cuenta; inténtalo de nuevo en un rato.", url);
        return;
      }
    }

    saveCreatedPlaylistRecord(name, url);
    updateMonthlyUi();
    updateMonthBanner();

    let coverMessage = "";
    try {
      await uploadCover(playlist.id);
      coverMessage = " Con su portada generada 🎨";
    } catch {
      coverMessage = " La portada no se pudo subir (puede ser que tu sesión sea de antes de este permiso: reconecta tu Spotify), pero la playlist quedó creada. Descarga la portada de arriba y súbela a mano si quieres.";
    }
    showPlaylistStatus("✅ ¡Playlist creada! «" + name + "» ya está en tu Spotify con " + uris.length + " canciones." + coverMessage, url);
  } catch (error) {
    if (error && error.status === 401) {
      clearSession();
      setConnectedUi(false);
    }
    showPlaylistStatus(friendlyError(error), "");
  } finally {
    creatingPlaylist = false;
    els.confirmCreateBtn.disabled = false;
    els.createPlaylistBtn.disabled = false;
    els.playlistConfirm.hidden = true;
  }
}


/* ---------- playlist automática (backend Cloudflare, contrato /v1/automatic) ---------- */

function setAutomaticStatus(message, playlistUrl) {
  els.automaticStatus.replaceChildren();
  els.automaticStatus.append(document.createTextNode(message));
  const link = spotifyLink(playlistUrl, " Abrir la última playlist ↗");
  if (link) els.automaticStatus.append(link);
}

function renderAutomaticState(state) {
  if (!AUTOMATIC_API_BASE) {
    els.automaticOptInBtn.disabled = true;
    els.automaticOptInBtn.textContent = "Automática: activándose";
    els.automaticOptOutBtn.hidden = true;
    setAutomaticStatus("El motor automático se está activando. Mientras tanto, el aviso de inicio de mes te deja la playlist a un toque.", "");
    return;
  }
  const enabled = Boolean(state && state.enabled);
  els.automaticOptOutBtn.hidden = !enabled;
  els.automaticOptInBtn.disabled = enabled || !els.automaticConsent.checked;
  els.automaticOptInBtn.textContent = enabled ? "Automática activa ✅" : "Activar automática";
  if (enabled) {
    const last = state.lastPlaylist && state.lastPlaylist.month
      ? " Última creada: " + state.lastPlaylist.month + "."
      : "";
    const next = state.nextRun ? " Próxima: " + state.nextRun + "." : "";
    setAutomaticStatus("Tu playlist se crea sola a inicio de mes." + last + next,
      state.lastPlaylist && state.lastPlaylist.url);
  } else if (!pendingRefreshToken) {
    setAutomaticStatus("Para activarla, cierra sesión y vuelve a conectar tu Spotify: la autorización que se guarda cifrada solo se entrega en ese momento.", "");
  } else {
    setAutomaticStatus("Marca la casilla y toca «Activar automática».", "");
  }
}

async function automaticApi(path, method, body) {
  const token = getToken();
  if (!token) throw new SpotifyError(401);
  const response = await fetch(AUTOMATIC_API_BASE + path, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!response.ok) throw new SpotifyError(response.status);
  return response.json().catch(() => ({}));
}

async function initAutomatic() {
  if (!AUTOMATIC_API_BASE) {
    renderAutomaticState(null);
    return;
  }
  try {
    renderAutomaticState(await automaticApi("/v1/automatic/status", "GET"));
  } catch {
    renderAutomaticState(null);
    setAutomaticStatus("No pudimos consultar el estado de la automática ahorita.", "");
  }
}

async function automaticOptIn() {
  if (!AUTOMATIC_API_BASE || !els.automaticConsent.checked) return;
  if (!pendingRefreshToken) {
    setAutomaticStatus("Para activarla, cierra sesión y vuelve a conectar tu Spotify: la autorización que se guarda cifrada solo se entrega en ese momento.", "");
    return;
  }
  els.automaticOptInBtn.disabled = true;
  setAutomaticStatus("Activando tu automática…", "");
  try {
    await automaticApi("/v1/automatic/opt-in", "POST", {
      refreshToken: pendingRefreshToken,
      clientId: sessionStorage.getItem(KEYS.loginClientId) || CLIENT_ID,
      visibility: selectedVisibility()
    });
    pendingRefreshToken = "";
    await initAutomatic();
  } catch (error) {
    els.automaticOptInBtn.disabled = false;
    setAutomaticStatus("No se pudo activar la automática. " + friendlyError(error), "");
  }
}

async function automaticOptOut() {
  els.automaticOptOutBtn.disabled = true;
  setAutomaticStatus("Desactivando y borrando tus datos del servidor…", "");
  try {
    await automaticApi("/v1/automatic/opt-out", "DELETE");
    els.automaticConsent.checked = false;
    renderAutomaticState({ enabled: false });
    setAutomaticStatus("Automática desactivada y tus datos borrados del servidor. El aviso de inicio de mes sigue aquí para crearla a un toque.", "");
  } catch (error) {
    setAutomaticStatus("No se pudo desactivar. " + friendlyError(error), "");
  } finally {
    els.automaticOptOutBtn.disabled = false;
  }
}

/* ---------- eventos ---------- */

document.querySelectorAll("[data-chart-tab]").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll("[data-chart-tab]").forEach((other) => {
      const active = other === tab;
      other.classList.toggle("is-active", active);
      other.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll("[data-chart-panel]").forEach((panel) => {
      const active = panel.dataset.chartPanel === tab.dataset.chartTab;
      panel.classList.toggle("is-active", active);
      panel.hidden = !active;
    });
  });
});

document.querySelectorAll("[data-year-tab]").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll("[data-year-tab]").forEach((other) => {
      const active = other === tab;
      other.classList.toggle("is-active", active);
      other.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll("[data-year-panel]").forEach((panel) => {
      const active = panel.dataset.yearPanel === tab.dataset.yearTab;
      panel.classList.toggle("is-active", active);
      panel.hidden = !active;
    });
  });
});

if (els.copyRedirectBtn) {
  els.copyRedirectBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText("https://onda.soymr.fun/");
      els.copyRedirectStatus.textContent = "✅ Copiada. Pégala tal cual en Redirect URIs.";
    } catch {
      els.copyRedirectStatus.textContent = "Cópiala a mano: https://onda.soymr.fun/ (con la diagonal final).";
    }
  });
}
if (els.monthBannerBtn) {
  els.monthBannerBtn.addEventListener("click", () => {
    document.getElementById("monthlyCard").scrollIntoView({ behavior: "smooth" });
    askCreateConfirmation();
  });
}
if (els.deleteHistoryBtn) {
  els.deleteHistoryBtn.addEventListener("click", () => {
    const all = readLocal(LOCAL_KEYS.snapshots, {});
    delete all[ownerKey()];
    writeLocal(LOCAL_KEYS.snapshots, all);
    els.snapshotMovement.replaceChildren(movementNote("🗑️ Historial local borrado de este dispositivo. La próxima vez que entres empezamos una foto nueva."));
  });
}

document.querySelectorAll("[data-range]").forEach((tab) => {
  tab.addEventListener("click", async () => {
    if (tab.dataset.range === currentRange) return;
    currentRange = tab.dataset.range;
    document.querySelectorAll("[data-range]").forEach((other) => {
      const active = other === tab;
      other.classList.toggle("is-active", active);
      other.setAttribute("aria-selected", String(active));
    });
    try {
      await loadTop();
    } catch (error) {
      if (error && error.status === 401) {
        clearSession();
        setConnectedUi(false);
      }
      showNotice(friendlyError(error), true);
    }
  });
});

els.connectBtn.addEventListener("click", () => { startLogin(); });
if (els.customConnectBtn) {
  const savedCustom = sessionStorage.getItem(KEYS.customClientId) || "";
  if (savedCustom && els.customClientId) els.customClientId.value = savedCustom;
  els.customConnectBtn.addEventListener("click", () => {
    const custom = String(els.customClientId.value || "").trim();
    if (!validClientId(custom)) {
      showNotice("Ese Client ID no se ve válido: debe ser alfanumérico, de 20 a 40 caracteres. Revisa que copiaste el Client ID y no el Client Secret.", true);
      els.customClientId.focus();
      return;
    }
    sessionStorage.setItem(KEYS.customClientId, custom);
    startLogin(custom);
  });
}
els.headerConnectBtn.addEventListener("click", () => {
  if (getToken()) {
    document.getElementById("personal").scrollIntoView({ behavior: "smooth" });
  } else {
    startLogin();
  }
});
els.logoutBtn.addEventListener("click", () => {
  clearSession();
  setConnectedUi(false);
  els.playlistStatus.replaceChildren();
  els.monthBanner.hidden = true;
  els.createPlaylistBtn.textContent = "Crear mi playlist del mes";
  showNotice("Sesión cerrada. Tu Spotify ya no está conectado en esta pestaña.", false);
});
els.createPlaylistBtn.addEventListener("click", askCreateConfirmation);
if (els.automaticConsent) {
  els.automaticConsent.addEventListener("change", () => { initAutomatic().catch(() => {}); });
  els.automaticOptInBtn.addEventListener("click", () => { automaticOptIn(); });
  els.automaticOptOutBtn.addEventListener("click", () => { automaticOptOut(); });
  if (!AUTOMATIC_API_BASE) renderAutomaticState(null);
}
els.cancelCreateBtn.addEventListener("click", () => { els.playlistConfirm.hidden = true; });
els.confirmCreateBtn.addEventListener("click", () => { createMonthlyPlaylist(); });

initPersonal();
