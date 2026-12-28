"use strict";

/* ONDA — apartado personal con Spotify (Authorization Code + PKCE).
   Sin client secret: el Client ID es público y va en config.js.
   El token vive solo en sessionStorage (se borra al cerrar la pestaña). */

const CLIENT_ID = String(window.ONDA_SPOTIFY_CLIENT_ID || "").trim();
const REDIRECT_URI = location.origin + location.pathname;
const SCOPES = "user-top-read playlist-modify-public playlist-modify-private";
const AUTH_URL = "https://accounts.spotify.com/authorize";
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const API_BASE = "https://api.spotify.com/v1";

const KEYS = {
  verifier: "onda-pkce-verifier",
  state: "onda-pkce-state",
  token: "onda-token",
  tokenExpiry: "onda-token-expiry",
  createdPlaylist: "onda-created-playlist",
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
  playlistStatus: document.getElementById("playlistStatus")
};

let currentRange = "short_term";
let currentUserId = "";
let creatingPlaylist = false;
let pendingCreateAgain = false;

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

function monthlyPlaylistName() {
  return "Lo más escuchado — " + monthLabel(new Date());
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

function saveToken(token, expiresInSeconds) {
  sessionStorage.setItem(KEYS.token, token);
  const ttl = Number(expiresInSeconds) > 0 ? Number(expiresInSeconds) : 3600;
  sessionStorage.setItem(KEYS.tokenExpiry, String(Date.now() + (ttl - 60) * 1000));
}

function clearSession() {
  for (const key of Object.values(KEYS)) sessionStorage.removeItem(key);
  currentUserId = "";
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
  saveToken(data.access_token, data.expires_in);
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
    return "Tu cuenta aún no está autorizada en la app de ONDA (Spotify la limita a 5 cuentas). Pídele a SoyMr que te agregue, o entra con tu propio Client ID en la opción avanzada de abajo 🙏";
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
  els.monthlyCopy.textContent =
    "Guardamos tus canciones más escuchadas de las últimas 4 semanas en una playlist nueva llamada «" +
    monthlyPlaylistName() + "» en tu cuenta.";
  setConnectedUi(true);
  await loadTop();
  showCreatedPlaylistIfAny();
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

/* ---------- playlist mensual ---------- */

function selectedVisibility() {
  const checked = document.querySelector('input[name="playlistVisibility"]:checked');
  return checked && checked.value === "private" ? "private" : "public";
}

function createdPlaylistRecord() {
  try {
    const raw = sessionStorage.getItem(KEYS.createdPlaylist);
    if (!raw) return null;
    const record = JSON.parse(raw);
    if (!record || record.userId !== currentUserId || record.month !== monthLabel(new Date())) return null;
    return record;
  } catch {
    return null;
  }
}

function showPlaylistStatus(message, playlistUrl) {
  els.playlistStatus.replaceChildren();
  els.playlistStatus.append(document.createTextNode(message));
  const link = spotifyLink(playlistUrl, " Abrir mi playlist ↗");
  if (link) els.playlistStatus.append(link);
}

function showCreatedPlaylistIfAny() {
  const record = createdPlaylistRecord();
  if (!record) return;
  els.createPlaylistBtn.textContent = "Crear otra playlist del mes";
  showPlaylistStatus(
    "Ya creaste tu playlist de este mes en esta sesión («" + record.name + "»). Si quieres, puedes crear otra.",
    record.url
  );
}

function askCreateConfirmation() {
  if (creatingPlaylist) return;
  const record = createdPlaylistRecord();
  pendingCreateAgain = Boolean(record);
  const visibility = selectedVisibility() === "public" ? "pública 🌎" : "privada 🔒";
  els.playlistConfirmText.textContent =
    (record ? "Ya tienes una playlist de este mes creada en esta sesión. " : "") +
    "¿Creamos «" + monthlyPlaylistName() + "» como playlist " + visibility +
    " en tu cuenta de Spotify, con tus canciones más escuchadas de las últimas 4 semanas?";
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
    const uris = (Array.isArray(top.items) ? top.items : [])
      .map((track) => track && track.uri)
      .filter((uri) => typeof uri === "string" && uri.startsWith("spotify:track:"));
    if (!uris.length) {
      showPlaylistStatus("Todavía no hay suficientes escuchas este mes para armar tu playlist. Escucha un poco más y vuelve 🎧", "");
      return;
    }

    const name = monthlyPlaylistName();
    const playlist = await api("/me/playlists", {
      method: "POST",
      body: {
        name,
        public: selectedVisibility() === "public",
        description: "Mi top del mes, creado en onda.soymr.fun"
      }
    });
    if (!playlist.id) throw new Error("playlist_create_failed");

    await api("/playlists/" + encodeURIComponent(playlist.id) + "/tracks", {
      method: "POST",
      body: { uris }
    });

    const url = safeSpotifyUrl(playlist.external_urls && playlist.external_urls.spotify);
    sessionStorage.setItem(KEYS.createdPlaylist, JSON.stringify({
      userId: currentUserId,
      month: monthLabel(new Date()),
      name,
      url,
      again: pendingCreateAgain
    }));
    els.createPlaylistBtn.textContent = "Crear otra playlist del mes";
    showPlaylistStatus("✅ ¡Playlist creada! «" + name + "» ya está en tu Spotify con " + uris.length + " canciones.", url);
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
  els.createPlaylistBtn.textContent = "Crear mi playlist del mes";
  showNotice("Sesión cerrada. Tu Spotify ya no está conectado en esta pestaña.", false);
});
els.createPlaylistBtn.addEventListener("click", askCreateConfirmation);
els.cancelCreateBtn.addEventListener("click", () => { els.playlistConfirm.hidden = true; });
els.confirmCreateBtn.addEventListener("click", () => { createMonthlyPlaylist(); });

initPersonal();
