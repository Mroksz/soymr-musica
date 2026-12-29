# ONDA 🎧

ONDA es la plataforma de estadísticas de música de SoyMr: quién subió y quién bajó en México año con año, los artistas que más suenan, y un apartado personal donde cada usuario conecta su Spotify, ve sus estadísticas y su movimiento, y crea su playlist de inicio de mes con portada generada.

- **Sitio:** https://onda.soymr.fun (repo `Mroksz/soymr-musica`, GitHub Pages)
- **Stack:** HTML/CSS/JS propios, sin frameworks. Anti-caché `20261228-4`.

## Qué trae

### Público (sin login)

- **Quién subió, quién bajó:** top 10 de artistas de Spotify Wrapped en México 2024, 2025 y 2026, con selector de año, flechas de movimiento vs el año anterior (▲/▼/=/NUEVO), quién salió del top 10, tarjetas de «quién destacó» y fuente enlazada por año. Es el resumen anual Wrapped, no oyentes mensuales ni chart diario. 2024 es el año base de la serie.
- **Estadísticas generales:** ranking de 15 artistas que suenan en México ordenado por oyentes mensuales **globales** de Spotify (datos del 28 de diciembre de 2026, con fuente y fecha en la página), resumen y gráfica por género.
- **Canciones:** embeds oficiales de «Top México» y «Éxitos México», con pestañas.
- **Lo que escucha SoyMr:** enlaces a *This is Electro — mejorada* y *Post Malone — esenciales*.

### Mi Spotify (login)

Authorization Code + PKCE, sin client secret. Dos rutas de entrada, porque Spotify limita la app de ONDA en modo desarrollo a **5 cuentas autorizadas** y la cuota extendida es solo para organizaciones con 250,000 usuarios activos mensuales:

1. **Cuentas ya autorizadas en ONDA:** conexión directa con el Client ID público de `config.js`.
2. **Cualquier otra persona:** ruta guiada paso a paso para crear su propia app gratuita en Spotify for Developers, pegar el Redirect URI `https://onda.soymr.fun/` (con botón copiar) y conectar con su propio Client ID (solo se guarda en `sessionStorage` de su pestaña). Desde 2026 Spotify exige Premium al dueño de una app en modo desarrollo.

Al conectar:

- Tarjetas de estadísticas (artista/canción #1, género dominante, duración promedio, % explícito) y top de canciones/artistas por rango (4 semanas / 6 meses / todo el tiempo).
- **Tu movimiento:** compara el top de artistas de 4 semanas vs 6 meses (quién subió/bajó, entradas nuevas, quién salió del top reciente).
- **Foto mensual local:** guarda en `localStorage` el mes y los nombres/ids del top de artistas y canciones (sin token ni correo) para comparar contra el mes guardado anterior. Hay botón para borrar ese historial y nota de privacidad en la página.
- **Playlist de inicio de mes:** en los primeros 10 días del mes, aviso destacado «Ya es [mes]: tu playlist de [mes anterior] está lista para crear», a un toque. Nombre `ONDA · Lo más escuchado de <mes> <año>`, pública o privada. El registro de playlist creada vive en `localStorage` por mes objetivo (YYYY-MM) para no duplicar entre sesiones; siempre se puede crear otra manualmente.
  - Copy honesto: Spotify entrega el top de ~últimas 4 semanas (`short_term`), no el conteo exacto del mes calendario; por eso el mejor momento es a inicio de mes.
  - Endpoints vigentes tras los cambios de febrero 2026 para apps en modo desarrollo: crear con `POST /me/playlists`, agregar canciones con `POST /playlists/{id}/items` (fallback a `/tracks` solo ante 404/403 sin éxito previo, sin duplicar) y portada con `PUT /playlists/{id}/images`.
- **Portada generada:** canvas 1000×1000 en el navegador (JPEG <256 KB) con mes/año, artista #1 y canción #1, vista previa y botón de descarga. Se sube a la playlist con el scope `ugc-image-upload`; quien ya estaba conectado antes debe reconectar para autorizarla. Si la subida falla, la playlist creada no se pierde: aviso claro + descarga para subirla a mano.
- **Scopes:** `user-top-read playlist-modify-public playlist-modify-private ugc-image-upload`. Nada más.
- **Privacidad:** el token vive solo en `sessionStorage` (se borra al cerrar la pestaña). No hay servidor de ONDA: todo se pide directo a Spotify desde el navegador. No se muestra el correo del usuario. CSP estricta (`img-src` incluye `blob:` solo para la vista previa de la portada).

### Playlist automática (backend Cloudflare, en activación)

Jaret eligió que la playlist mensual se cree sola sin entrar a la página, con un Worker gratuito de Cloudflare como motor (se construye aparte). El front ya está conectado a este contrato, con base configurable en `config.js` (`window.ONDA_AUTOMATIC_API_BASE`, vacía por ahora; si está vacía, el botón se muestra deshabilitado como «Automática: activándose» y el aviso de inicio de mes con un toque es el respaldo funcional):

- `POST {base}/v1/automatic/opt-in` — `Authorization: Bearer <accessToken>`, JSON `{refreshToken, clientId, visibility}`. Solo tras consentimiento explícito (casilla en la página); el refresh token del intercambio PKCE vive solo en memoria para ese envío: **nunca se guarda en `localStorage`/`sessionStorage` ni se loguea**. Como Spotify solo lo entrega al conectar, activar la automática pide haber conectado en esa sesión (si no, la UI pide reconectar).
- `GET {base}/v1/automatic/status` — Bearer → `{enabled, lastPlaylist:{month,url}|null, nextRun}`; la UI muestra estado, última playlist y próxima corrida.
- `DELETE {base}/v1/automatic/opt-out` — Bearer → `{ok}`; botón «Desactivar y borrar mis datos».

La UI explica qué se guarda cifrado en el servidor (refresh token, Client ID y visibilidad) y cómo desactivar/borrar. Al poner la URL del Worker en `config.js`, si no es un dominio `*.workers.dev` (ya permitido en la CSP) hay que agregar su origen a `connect-src` en `index.html`.

## Configuración (una sola vez)

### 1. Crear la app en Spotify Developer

1. Entra a https://developer.spotify.com/dashboard con la cuenta de Spotify de Jaret (necesita Premium activo para que la app en modo desarrollo funcione).
2. **Create app**: nombre `ONDA`, descripción breve, y marca **Web API**.
3. En **Redirect URIs** agrega exactamente estas dos:
   - `https://onda.soymr.fun/`
   - `https://mroksz.github.io/soymr-musica/`
4. Guarda y copia el **Client ID** (es público; el Client Secret **nunca** se usa ni se pega en el código).

### 2. Pegar el Client ID

En `config.js`:

```js
window.ONDA_SPOTIFY_CLIENT_ID = "TU_CLIENT_ID";
```

### 3. Agregar usuarios autorizados (modo desarrollo)

Spotify limita las apps nuevas a **5 cuentas** (el dueño + 4 invitados). Dashboard → app **ONDA** → **Settings** → **User Management** → **Add new user** con nombre y correo de su cuenta de Spotify. Quien no esté en la lista usa la ruta guiada con su propia app.

## Publicación

Repo público `Mroksz/soymr-musica`, GitHub Pages desde `main`/raíz, dominio `onda.soymr.fun` (CNAME en Hostinger → `mroksz.github.io`, Enforce HTTPS activado). Cada publicación sube el anti-caché de CSS/JS en `index.html`.

Pendiente de prueba con la cuenta real de Jaret: login de Spotify en el dominio final, creación real de la playlist y subida real de la portada.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html` | Estructura: movimiento anual, estadísticas, canciones, apartado personal |
| `styles.css` | Estilos oscuros tipo Spotify con identidad ONDA |
| `script.js` | PKCE, API de Spotify, movimiento personal, foto mensual, playlist y portada |
| `config.js` | Client ID público |
| `logo.svg` | Logo/favicon |
| `CNAME` | Dominio personalizado para GitHub Pages |
