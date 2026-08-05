// ============================================================
// Google Drive Integration Helper
// ------------------------------------------------------------
// Usa Google Identity Services (GIS) para OAuth y Google Drive API v3.
// El usuario debe proporcionar su propio Client ID y API Key desde
// Google Cloud Console (https://console.cloud.google.com/).
//
// Pasos requeridos en Google Cloud Console:
//  1. Crear proyecto y habilitar Google Drive API + Google Picker API
//  2. Crear credenciales OAuth 2.0 (tipo "Web application")
//     - Authorized JavaScript origins: agregar el origen donde se sirve esta app
//  3. Crear API Key y restringirla a Drive API + Picker API
//  4. Copiar Client ID y API Key en la pantalla de Ajustes
// ============================================================

declare global {
  interface Window {
    google?: any;
    gapi?: any;
    tokenClient?: any;
    _gisLoaded?: boolean;
    _gapiLoaded?: boolean;
  }
}

const GIS_SRC = "https://accounts.google.com/gsi/client";
const GAPI_SRC = "https://apis.google.com/js/api.js";

const SCOPES = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/drive.metadata",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  "openid",
].join(" ");

/** Carga un script una sola vez */
function loadScript(src: string, key: "_gisLoaded" | "_gapiLoaded"): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window[key] && (key === "_gisLoaded" ? window.google?.accounts : window.gapi)) {
      resolve();
      return;
    }
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error(`No se pudo cargar ${src}`)));
      return;
    }
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.defer = true;
    s.onload = () => {
      window[key] = true;
      resolve();
    };
    s.onerror = () => reject(new Error(`No se pudo cargar ${src}`));
    document.head.appendChild(s);
  });
}

/** Carga GIS (Google Identity Services) */
export async function loadGIS(): Promise<void> {
  await loadScript(GIS_SRC, "_gisLoaded");
  if (!window.google?.accounts?.oauth2) {
    throw new Error("GIS no disponible");
  }
}

/** Carga gapi y el cliente de Drive */
export async function loadGapi(): Promise<void> {
  await loadScript(GAPI_SRC, "_gapiLoaded");
  await new Promise<void>((resolve, reject) => {
    if (!window.gapi) return reject(new Error("gapi no disponible"));
    window.gapi.load("client:picker", {
      callback: () => resolve(),
      onerror: () => reject(new Error("Error al cargar gapi client:picker")),
    });
  });
  try {
    await window.gapi.client.load("drive", "v3");
  } catch {
    // Drive API puede cargarse vía fetch directo, no es crítico
  }
}

/**
 * Solicita un token OAuth con GIS.
 * Si hay un usuario activo, usa el modo implícito (prompt="").
 */
export async function requestAccessToken(
  clientId: string,
  interactive: boolean = true
): Promise<string> {
  await loadGIS();
  return new Promise<string>((resolve, reject) => {
    try {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: SCOPES,
        callback: (response: any) => {
          if (response.error) {
            reject(new Error(response.error_description || response.error));
            return;
          }
          resolve(response.access_token);
        },
        error_callback: (err: any) => {
          reject(new Error(err?.message || "Error de autenticación"));
        },
      });
      client.requestAccessToken({ prompt: interactive ? "consent" : "" });
    } catch (e: any) {
      reject(e);
    }
  });
}

/**
 * Obtiene el email del usuario autenticado.
 *
 * Intenta primero el endpoint userinfo v3 (estándar OIDC).
 * Si no devuelve email, prueba con el endpoint v2
 * (oauth2/v2/userinfo) que a veces responde cuando el v3 no.
 *
 * Lanza Error si NO se puede obtener el email, en lugar de
 * devolver null silenciosamente. Así el caller puede informar
 * al usuario que la conexión falló.
 */
export async function getUserEmail(accessToken: string): Promise<string> {
  // Intento 1: oauth2/v3/userinfo
  try {
    const res = await fetch(
      "https://www.googleapis.com/oauth2/v3/userinfo",
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (res.ok) {
      const data = await res.json();
      if (data.email && typeof data.email === "string") {
        return data.email as string;
      }
    }
  } catch (err) {
    console.warn("[getUserEmail] v3 userinfo error:", err);
  }

  // Intento 2: oauth2/v2/userinfo
  try {
    const res = await fetch(
      "https://www.googleapis.com/oauth2/v2/userinfo",
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (res.ok) {
      const data = await res.json();
      if (data.email && typeof data.email === "string") {
        return data.email as string;
      }
    }
  } catch (err) {
    console.warn("[getUserEmail] v2 userinfo error:", err);
  }

  // Si llegamos aquí, no se pudo obtener el email
  throw new Error(
    "No se pudo obtener el email de la cuenta de Google. Verifica que el OAuth Client ID tenga los scopes de userinfo habilitados en Google Cloud Console."
  );
}

/** Sube un archivo a Drive (multipart) */
export async function uploadFileToDrive(
  accessToken: string,
  file: {
    name: string;
    mimeType: string;
    content: string; // base64 sin prefijo data URL
    isBase64: true;
  },
  folderId: string | null
): Promise<{ id: string; webViewLink: string; name: string }> {
  const metadata: Record<string, unknown> = {
    name: file.name,
    mimeType: file.mimeType,
  };
  if (folderId) metadata.parents = [folderId];

  // Usar endpoint multipart upload (Drive API v3 media upload)
  const boundary = "-------docflow-" + Math.random().toString(36).slice(2);
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelim = `\r\n--${boundary}--`;

  const body =
    delimiter +
    "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
    JSON.stringify(metadata) +
    delimiter +
    `Content-Type: ${file.mimeType}\r\n` +
    "Content-Transfer-Encoding: base64\r\n\r\n" +
    file.content +
    closeDelim;

  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink,name",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary="${boundary}"`,
      },
      body,
    }
  );

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Error Drive API ${res.status}: ${txt}`);
  }
  return await res.json();
}

/**
 * Abre el Google Picker para seleccionar una carpeta.
 * Requiere apiKey + clientId + token de acceso.
 *
 * Nota importante: usar `ViewId.FOLDERS` solo permite navegar carpetas
 * pero NO seleccionarlas como resultado. Para que el botón "Select"
 * devuelva realmente la carpeta elegida hay que usar `DocsView` con
 * `setSelectFolderEnabled(true)` y `setIncludeFolders(true)`.
 */
export async function pickDriveFolder(opts: {
  apiKey: string;
  clientId: string;
  accessToken: string;
}): Promise<{ id: string; name: string } | null> {
  await loadGapi();
  await loadGIS();

  // Capturamos las constantes una sola vez (evita races con window.google)
  const P = window.google.picker;
  const { Response, Action, Document, DocsView, DocsViewMode } = P;

  return new Promise((resolve, reject) => {
    try {
      // DocsView habilita la SELECCIÓN de carpetas (no solo navegación)
      const view = new DocsView()
        .setIncludeFolders(true)
        .setSelectFolderEnabled(true)
        .setMode(DocsViewMode.LIST);

      let picker: any;
      picker = new P.PickerBuilder()
        .addView(view)
        .enableFeature(P.Feature.SUPPORT_TEAM_DRIVES)
        .setOAuthToken(opts.accessToken)
        .setDeveloperKey(opts.apiKey)
        .setCallback((data: any) => {
          const action = data[Response.ACTION];
          if (action === Action.PICKED) {
            const doc = data[Response.DOCUMENTS]?.[0];
            // Cerrar el picker explícitamente antes de resolver
            try { picker.setVisible(false); } catch {}
            if (doc) {
              resolve({
                id: doc[Document.ID] ?? doc.id,
                name: doc[Document.NAME] ?? doc.name,
              });
            } else {
              resolve(null);
            }
          } else if (action === Action.CANCEL) {
            try { picker.setVisible(false); } catch {}
            resolve(null);
          }
        })
        .setTitle("Selecciona la carpeta de destino")
        .build();
      picker.setVisible(true);
    } catch (e: any) {
      reject(e);
    }
  });
}

/** Convierte un archivo File a base64 sin prefijo */
export function fileToBase64(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const result = r.result as string;
      // Quitar prefijo "data:...;base64,"
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.substring(idx + 1) : result);
    };
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** Convierte un Data URL a base64 sin prefijo */
export function dataUrlToBase64(dataUrl: string): string {
  const idx = dataUrl.indexOf(",");
  return idx >= 0 ? dataUrl.substring(idx + 1) : dataUrl;
}

/** Detecta el MIME type desde un Data URL */
export function mimeTypeFromDataUrl(dataUrl: string): string {
  const m = dataUrl.match(/^data:([^;]+);/);
  return m ? m[1] : "application/octet-stream";
}
