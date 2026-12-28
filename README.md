# ONDA 🎧

ONDA es la plataforma de música de SoyMr: lo más escuchado en México, las playlists de SoyMr y un apartado personal donde cada usuario conecta su Spotify, ve su top y crea su playlist de lo más escuchado del mes (pública o privada).

- **Sitio:** https://onda.soymr.fun (repo `Mroksz/soymr-musica`, GitHub Pages)
- **Stack:** HTML/CSS/JS propios, sin frameworks. Anti-caché `20261228-3`.

## Qué trae

- **General (sin login):** embeds oficiales de Spotify de «Top México» y «Éxitos México», con pestañas.
- **Lo que escucha SoyMr:** embeds de *This is Electro — mejorada* y *Post Malone — esenciales*.
- **Mi Spotify (login):** Authorization Code + PKCE (sin client secret). Top de canciones y artistas (4 semanas / 6 meses / todo el tiempo), géneros principales y botón «Crear mi playlist del mes» con selector público/privado. La playlist se crea en la cuenta del usuario con sus top tracks de las últimas 4 semanas (máx. 30).
- **Scopes mínimos:** `user-top-read playlist-modify-public playlist-modify-private`. Nada más.
- **Privacidad:** el token vive solo en `sessionStorage` (se borra al cerrar la pestaña). No hay servidor de ONDA: todo se pide directo a Spotify desde el navegador. No se muestra el correo del usuario.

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

Sin Client ID, la parte general funciona igual y el botón de conectar avisa que aún se está configurando.

### 3. Agregar usuarios autorizados (modo desarrollo)

Spotify limita las apps nuevas a **5 cuentas** (el dueño + 4 invitados). Para que alguien más pueda conectar su Spotify:

1. Spotify Developer Dashboard → app **ONDA** → **Settings** → **User Management**.
2. **Add new user**: nombre y el correo de la cuenta de Spotify de esa persona.
3. Máximo 5 usuarios en total. Quien no esté en la lista verá en la página el aviso de que su cuenta aún no está autorizada.

> Abrir la app a todo el público requiere el modo de cuota extendida de Spotify, pensado para empresas con cientos de miles de usuarios mensuales; por ahora no es una ruta realista para este proyecto.

## Publicación (pendiente)

1. Crear el repo público `Mroksz/soymr-musica` y subir estos archivos a `main`.
2. Activar GitHub Pages (rama `main`, raíz).
3. En Hostinger, crear el CNAME `onda` → `mroksz.github.io` (sin tocar los demás registros).
4. En GitHub Pages, poner el dominio personalizado `onda.soymr.fun`, esperar el certificado y activar **Enforce HTTPS**. El archivo `CNAME` ya va incluido.
5. Probar el login con la cuenta real de Jaret en el dominio final (el redirect URI debe coincidir carácter por carácter).

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html` | Estructura y secciones (general, SoyMr, personal) |
| `styles.css` | Estilos oscuros tipo Spotify con identidad ONDA |
| `script.js` | PKCE, API de Spotify, top personal y playlist mensual |
| `config.js` | Client ID público (llenar antes de publicar el login) |
| `logo.svg` | Logo/favicon |
| `CNAME` | Dominio personalizado para GitHub Pages |

## Estadísticas y Client ID propio

La portada es informativa: ranking de artistas que suenan en México ordenado por oyentes mensuales **globales** de Spotify (datos del 28 de diciembre de 2026, con fuente y fecha en la página), estadísticas resumen y gráfica por género. Al conectar, el apartado personal muestra tarjetas de estadísticas (artista/canción #1, género dominante, duración promedio, % explícito) además del top y la playlist mensual pública o privada.

La app de ONDA está limitada por Spotify a 5 cuentas autorizadas. Cualquier otro usuario puede entrar con su propio Client ID desde la opción avanzada de la página: crear una app gratis en developer.spotify.com/dashboard (requiere Premium), registrar el redirect `https://onda.soymr.fun/` y pegar su Client ID (solo se guarda en sessionStorage de su pestaña).
