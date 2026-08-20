// ============================================================
// R&S DIGITAL - Tipos de datos principales
// ============================================================

/** Empresa registrada por el usuario (vista 1) */
export type Company = {
  id: string;
  name: string;
  logoDataUrl: string | null; // base64 del logo cargado
  nit?: string; // identificación fiscal opcional
  createdAt: number;
};

/** Actividad registrada por el usuario (vista 2) */
export type Activity = {
  id: string;
  name: string;
  description?: string;
  color?: string; // código hex opcional para distinguir actividades
  createdAt: number;
};

/** Tipos de campo disponibles para las plantillas */
export type FieldType =
  | "text"
  | "textarea"
  | "number"
  | "date"
  | "time" // hora / tiempo (HH:mm)
  | "email"
  | "tel"
  | "select"
  | "company" // lista desplegable de empresas
  | "activity" // lista desplegable de actividades
  | "signature" // firma (lápiz óptico o firma digital cargada)
  | "image" // foto / imagen subida por el usuario (cámara o galería)
  | "participants" // tabla de múltiples participantes (N filas)
  | "quiz"; // cuestionario: preguntas (numeradas) con opciones (letras) y respuesta correcta

/** Pregunta de un cuestionario (campo tipo 'quiz') */
export type QuizQuestion = {
  prompt: string;
  options: string[];
  /** Índice (0-based) de la opción correcta dentro de `options` */
  correctIndex: number;
  /**
   * Imagen asociada a la pregunta (opcional).
   * Es un data URL (base64) de la imagen extraída del DOCX original.
   * Se muestra al usuario al diligenciar el cuestionario.
   */
  image?: string;
};

/** Definición de un campo dentro de una plantilla */
export type TemplateField = {
  id: string;
  label: string;
  type: FieldType;
  required: boolean;
  placeholder?: string;
  /** Solo para tipo 'select': opciones separadas */
  options?: string[];
  /** valor por defecto */
  defaultValue?: string;
  /**
   * Solo para tipo 'participants': nombres de las columnas de la tabla
   * (ej: ["Nombre", "Cédula", "Cargo", "Firma"]).
   * Las celdas cuyo nombre contenga "firma" se renderizarán como
   * campo de firma al diligenciar.
   */
  columns?: string[];
  /**
   * Solo para tipo 'quiz': lista de preguntas con sus opciones y
   * el índice de la respuesta correcta.
   */
  questions?: QuizQuestion[];
  /**
   * Posición del campo dentro del documento original (PDF).
   * Sirve para que el PDF generado preserve el diseño del documento
   * subido: en lugar de generar un PDF genérico, clonamos el original
   * y superponemos el valor diligenciado en la posición donde estaba
   * la etiqueta.
   *
   * Coordenadas en puntos PDF (origen abajo-izquierda).
   * `page` es 1-indexado.
   */
  position?: {
    page: number;
    x: number;
    y: number;
    width?: number;
    height?: number;
  };
};

/** Plantilla de documento subida por el usuario (vista 3) */
export type DocumentTemplate = {
  id: string;
  name: string;
  description: string;
  /** Nombre del icono Lucide */
  icon: string;
  /** Archivo subido */
  fileName: string;
  fileDataUrl: string; // base64 data URL
  fileSize: number;
  mimeType: string;
  /** Campos del formulario asociado */
  fields: TemplateField[];
  createdAt: number;
};

/** Una entrega diligenciada de una plantilla (vista 4) */
export type FormSubmission = {
  id: string;
  templateId: string;
  templateName: string;
  data: Record<string, string>;
  createdAt: number;
  /** Resultado del guardado en Drive */
  driveFileId?: string;
  driveFileUrl?: string;
  driveFolderId?: string;
  driveFolderName?: string;
  status: "draft" | "saved-locally" | "saved-drive" | "error";
  errorMessage?: string;
};

/** Configuración de Google Drive */
export type DriveConfig = {
  clientId: string;
  apiKey: string;
  /** ID de la carpeta seleccionada en Drive */
  folderId: string | null;
  folderName: string | null;
  /** Email del usuario autenticado */
  userEmail?: string | null;
};

/** Pestañas principales de la app */
export type TabKey =
  | "companies"
  | "activities"
  | "templates"
  | "forms"
  | "users"
  | "settings";

/**
 * Configuración del encabezado que se dibuja al principio
 * de TODAS las páginas del PDF generado (logo + título + metadata).
 * Si no se provee, no se dibuja encabezado.
 */
export type HeaderConfig = {
  /** Logo de la empresa como data URL (PNG o JPEG) — izquierda */
  logoDataUrl?: string | null;
  /** Nombre de la empresa — izquierda, debajo del logo */
  companyName?: string;
  /** Eslogan / línea secundaria — izquierda, debajo del nombre */
  tagline?: string;
  /** Título del documento — centro, grande, negrita, mayúsculas */
  title?: string;
  /** Código del documento (ej: "GS-FR-04") — derecha */
  code?: string;
  /** Versión del documento (ej: "03") — derecha */
  version?: string;
  /** Fecha de actualización (ej: "02 de febrero de 2026") — derecha */
  date?: string;
};
