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
  | "notepad" // texto largo pre-rellenado con el contenido del DOCX, editable mediante botón "Editar" que abre modal tipo bloc de notas
  | "rich-text" // texto largo con formato (negrita, color, etc.) usando contentEditable
  | "number"
  | "date"
  | "month-year" // fecha con solo mes y año (YYYY-MM)
  | "time" // hora / tiempo (HH:mm)
  | "email"
  | "tel"
  | "select"
  | "company" // lista desplegable de empresas
  | "activity" // lista desplegable de actividades
  | "signature" // firma (lápiz óptico o firma digital cargada)
  | "image" // foto / imagen subida por el usuario (cámara o galería)
  | "image-gallery" // múltiples fotos (galería de hasta N imágenes, configurable con maxImages)
  | "participants" // tabla de múltiples participantes (N filas)
  | "activities-table" // tabla de actividades con columnas: actividad (select), responsable (text), mes ejecución (month-year), estado (select Abierta/Cerrada)
  | "topics-table" // tabla jerárquica de temas a tratar: cada tema tiene subtemas (aspectos), cada subtema tiene Revisado (Sí/No) y Observaciones
  | "findings-table" // tabla de hallazgos con columnas: fecha (date), hallazgo (textarea), accionCorrectiva (textarea), responsable (text), fechaNuevaRevision (date)
  | "epp-inspection-table" // tabla de inspección EPP: cada fila es un trabajador con sus datos + elementos EPP por categoría + observaciones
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
  /**
   * Tipo de pregunta:
   * - "multiple": opción múltiple (default). Se evalúa comparando la opción
   *   seleccionada con `options[correctIndex]`.
   * - "yesno": pregunta con opciones ["Sí", "No"]. Se evalúa igual que
   *   "multiple" pero con opciones fijas.
   * - "short": pregunta de respuesta corta (tipo "Mencione ..."). El
   *   usuario escribe su respuesta en un campo de texto. La calificación
   *   la hace el admin al revisar (no se evalúa automáticamente, pero
   *   cuenta como respondida si el usuario escribió algo).
   */
  kind?: "multiple" | "yesno" | "short"
    // Tipos propios del formato Inducción 2027 (cuestionario por secciones):
    | "multi"       // marcar con X TODAS las opciones correctas (varias)
    | "matrix"      // tabla situaciones × tipos (una X por fila)
    | "match"       // relacione: cada item con la letra de su opción
    | "vf"          // tabla de afirmaciones marcar V o F por fila
    | "vfshort"     // V/F por enunciado + respuestas cortas adicionales
    | "shortmulti"  // respuesta corta con varios criterios y N líneas
    | "imagehunt"   // imagen + N pares "peligro → riesgo" escritos
    | "sinolist";   // lista SI/NO de constancia (NO califica)
  /**
   * Solo para kind="short": respuesta esperada del usuario (la escribe
   * el admin en el editor como referencia). No se compara automáticamente;
   * se muestra al usuario para que escriba su respuesta.
   */
  expectedAnswer?: string;
  /**
   * Sección del cuestionario Inducción 2027 a la que pertenece la
   * pregunta (ej: "SECTOR COMERCIO", "RESTAURANTES"). El formulario y el
   * PDF agrupan las preguntas consecutivas bajo una franja con este texto.
   * Las preguntas sin sección van bajo el encabezado general del formato.
   */
  section?: string;
  /**
   * Valoración (puntaje) de la pregunta. La CALIFICACIÓN del formato es la
   * suma de las valoraciones de las preguntas respondidas correctamente,
   * normalizada contra la suma de TODAS las valoraciones → 100% cuando
   * todas son correctas. Si es undefined, la pregunta pesa igual que las
   * demás (peso 1).
   */
  valuation?: number;
  /**
   * Imágenes asociadas a CADA opción (data URL). El índice del arreglo
   * corresponde al índice de `options`. Solo aplica a preguntas de opción
   * múltiple (ej: pregunta 9 del formato Inducción SEACOR donde cada
   * opción es la foto de un EPP).
   */
  optionImages?: string[];
  /**
   * Solo para kind="short": lista de respuestas VÁLIDAS aceptadas
   * (comparación normalizada, sin tildes ni mayúsculas). Si el usuario
   * escribe una de estas respuestas, la pregunta suma su valoración.
   * Ej: ["bacterias", "virus", "hongos", "parásitos", "endotoxinas"].
   */
  acceptedAnswers?: string[];
  /**
   * Solo para kind="matrix" / "vf" / "sinolist": filas de la tabla
   * (situaciones o afirmaciones).
   */
  matrixRows?: string[];
  /**
   * Solo para kind="matrix" / "sinolist": columnas (tipos de peligro o
   * las marcas SI / NO).
   */
  matrixColumns?: string[];
  /**
   * Respuesta correcta por fila para kind="matrix": índice de la columna
   * correcta en `matrixColumns` para cada fila de `matrixRows`.
   */
  matrixCorrect?: number[];
  /**
   * Respuesta correcta por fila para kind="vf": "V" o "F" para cada
   * afirmación de `matrixRows`.
   */
  vfCorrect?: ("V" | "F")[];
  /**
   * Índices de las opciones CORRECTAS para kind="multi" (se marcan con X;
   * las demás opciones NO deben marcarse).
   */
  multiCorrect?: number[];
  /**
   * Solo para kind="match": items que el usuario debe relacionar (ej:
   * peligros o documentos).
   */
  matchItems?: string[];
  /**
   * Solo para kind="match": opciones/definiciones entre las que se
   * relaciona cada item (se etiquetan con letras a, b, c…).
   */
  matchOptions?: string[];
  /**
   * Respuesta correcta para kind="match": índice dentro de `matchOptions`
   * con el que se relaciona cada item de `matchItems`.
   */
  matchCorrect?: number[];
  /**
   * Solo para kind="shortmulti": criterios de respuesta, cada uno con su
   * cantidad de líneas. Ej: [{ label: "ACTO INSEGURO", lines: 3 },
   * { label: "CONDICIÓN INSEGURA", lines: 3 }].
   */
  shortCriteria?: { label: string; lines: number }[];
  /**
   * Solo para kind="vfshort": enunciados que se marcan V o F (además de
   * las líneas cortas de `shortCriteria`).
   */
  shortStatements?: string[];
  /**
   * Solo para kind="imagehunt": número de pares "peligro → riesgo" que se
   * escriben junto a la imagen (por defecto 3).
   */
  huntLines?: number;
  /**
   * Si false, la pregunta NO califica (se excluye del puntaje). Ej: las
   * listas SI/NO de constancia de socialización del formato 2027.
   * Por defecto true.
   */
  scored?: boolean;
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
   * Las celdas cuyo nombre contengan "firma" se renderizarán como
   * campo de firma al diligenciar.
   */
  columns?: string[];
  /**
   * Solo para tipo 'participants': columnas que se renderizan como lista
   * desplegable al diligenciar. La clave es el nombre de la columna y el
   * valor la lista de opciones. Ej: { "Asistió": ["SI", "NO"] }.
   */
  participantColumnSelects?: Record<string, string[]>;
  /**
   * Solo para tipo 'quiz': lista de preguntas con sus opciones y
   * el índice de la respuesta correcta.
   */
  questions?: QuizQuestion[];
  /**
   * Solo para tipo 'image-gallery': número máximo de imágenes que
   * el usuario puede subir (por defecto 4).
   */
  maxImages?: number;
  /**
   * Solo para tipo 'topics-table': opciones del select "Revisado".
   * Por defecto es ["Sí", "No"]. Útil para plantillas como el Formato
   * Preoperacional que usa opciones ["N/A", "E", "S"].
   */
  topicRevisadoOptions?: string[];
  /**
   * Solo para tipo 'topics-table': si true, muestra un select "Día"
   * con opciones Lunes a Sábado para cada aspecto.
   */
  topicHasDia?: boolean;
  /**
   * Solo para tipo 'topics-table': si true, muestra checkboxes para
   * selección múltiple de días (Lunes-Sábado) en lugar de un select
   * individual. Útil para la inspección de herramientas manuales donde
   * una herramienta puede inspeccionarse varios días.
   */
  topicMultiDia?: boolean;
  /**
   * Solo para tipo 'topics-table': si true, muestra imagen por cada
   * aspecto (con botón para cambiarla). Útil para inspección de
   * herramientas donde cada herramienta tiene una foto.
   */
  topicHasImages?: boolean;
  /**
   * Solo para tipo 'epp-inspection-table': lista de categorías EPP
   * a inspeccionar por cada trabajador. Formato "CATEGORÍA: item".
   * Ej: "PROTECCIÓN CABEZA Y ROSTRO: Careta ¿Tipo?".
   */
  eppCategories?: string[];
  /**
   * Si true, este campo se usa como nombre personalizado del PDF
   * al guardar en Drive (similar a "Nombre del informe").
   */
  customPdfName?: boolean;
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

/** Carpeta de organización documental (global, compartida) */
export type Folder = {
  id: string;
  name: string;
  createdAt: number;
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
  /** Carpeta donde queda guardada (elegida al subir) */
  folderId?: string;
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
  /** Carpeta heredada de la plantilla al guardar */
  folderId?: string;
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
