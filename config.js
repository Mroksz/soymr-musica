// Configuración pública de ONDA.
//
// Pega aquí el Client ID público de la app de Spotify de Jaret
// (Spotify Developer Dashboard → tu app → Client ID).
// Es un identificador público: NO es una clave secreta y puede ir en el código.
// Nunca pegues aquí el Client Secret.
window.ONDA_SPOTIFY_CLIENT_ID = "df494bd13d6c461b864082a09ac52318";

// Base del motor automático (Cloudflare Worker) que crea la playlist mensual
// sin entrar a la página. Vacía = automática en activación (botón deshabilitado).
// Al poner la URL del Worker, agrega también su origen a connect-src en la CSP
// de index.html si no es un dominio *.workers.dev (ya permitido).
window.ONDA_AUTOMATIC_API_BASE = "";
