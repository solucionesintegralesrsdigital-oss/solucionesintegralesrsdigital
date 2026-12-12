// ============================================================
// Generador de PDF a partir de una plantilla DOCX
// ------------------------------------------------------------
// ENFOQUE MODULAR (Acta CCL / COPASST):
//   En lugar de inyectar los valores en el HTML original del DOCX
//   (lo que causaba duplicados, tablas mal posicionadas y
//   reemplazos incorrectos), construimos el HTML DESDE CERO,
//   módulo por módulo, en el orden correcto.
//
//   1. Se convierte el DOCX a HTML con mammoth (únicamente para
//      extraer metadatos: código, versión, fecha, título).
//   2. Se detecta si el documento es un Acta CCL/COPASST.
//   3. Si es Acta, se construye el HTML con 4 módulos:
//        - Módulo 0: Encabezado + Datos generales
//        - Módulo 1: Verificación de asistencia (participantes)
//        - Módulo 2: Objetivo (CCL) / Orden del día (COPASST)
//        - Módulo 3: Desarrollo de la reunión (temas a tratar)
//        - Módulo 4: Evidencias fotográficas (4 fotos)
//   4. Se renderiza el HTML final a un PDF multi-página A4 usando
//      html2canvas + jsPDF, con encabezado de empresa opcional.
//
//   Para documentos que NO son Acta CCL/COPASST, se conserva el
//   enfoque anterior de inyección en el HTML original (rama
//   "legacy").
//
// NO guarda copia del documento original: solo se produce y
// sube el PDF resultante con los valores diligenciados.
// ============================================================

import type { DocumentTemplate, FormSubmission, TemplateField, HeaderConfig } from "./types";
import {
  templateHasAttendanceNote,
  buildAttendanceNoteHtml,
} from "./attendance-note";
import {
  computeQuizScore,
  SEACOR_RESPONSABLE_DEFAULT,
} from "./quiz";
import {
  buildInduccion2027ModularHtml,
  isInduccion2027Name,
} from "./induccion2027";

/**
 * Genera un PDF a partir del DOCX de la plantilla, con los valores
 * del formulario diligenciados.
 *
 * - Si el documento es un Acta CCL/COPASST: usa el enfoque MODULAR
 *   (construye el HTML desde cero, módulo por módulo).
 * - Si no: usa el enfoque LEGACY (inyecta los valores en el HTML
 *   original del DOCX).
 *
 * Si se provee `headerConfig`, se dibuja un encabezado de 3 columnas
 * (logo + título + metadata) al principio de TODAS las páginas.
 *
 * Devuelve { content: base64, dataUrl } o null si no se pudo generar.
 */
export async function generateFilledPdfFromDocx(
  template: DocumentTemplate,
  submission: FormSubmission,
  headerConfig?: HeaderConfig
): Promise<{ content: string; dataUrl: string } | null> {
  const LOG_PREFIX = "[docx-fill-pdf]";
  console.log(LOG_PREFIX, "=== INICIO generateFilledPdfFromDocx ===");
  console.log(LOG_PREFIX, "Template:", {
    id: template.id,
    name: template.name,
    fileName: template.fileName,
    mimeType: template.mimeType,
    fileSize: template.fileSize,
    fileDataUrlLength: template.fileDataUrl?.length ?? 0,
    fieldsCount: template.fields?.length ?? 0,
  });
  console.log(LOG_PREFIX, "Submission:", {
    id: submission.id,
    dataKeys: Object.keys(submission.data ?? {}),
    dataValues: Object.entries(submission.data ?? {}).map(([k, v]) => ({
      key: k,
      valuePreview: typeof v === "string" ? v.slice(0, 80) : typeof v,
      valueLength: typeof v === "string" ? v.length : 0,
    })),
  });

  try {
    // 0. Detectar el tipo de documento ANTES de intentar cargar mammoth.
    // Esto es crucial para XLSX (mammoth no soporta XLSX) y para cualquier
    // tipo modular que no necesita el HTML del documento original.
    const isActaCCL_pre = detectIsActaCCL(template, submission);
    const isCopasst_pre = detectIsCopasst(template, submission);
    const isVigia_pre = detectIsVigia(template);
    const isInforme_pre = detectIsInforme(template);
    const isFirmas_pre = detectIsFirmas(template);
    const isInfografia_pre = detectIsInfografia(template);
    const isPreoperacional_pre = detectIsPreoperacional(template);
    const isVehiculos_pre = detectIsVehiculos(template);
    const isEscalera_pre = detectIsEscalera(template);
    const isCampo_pre = detectIsCampo(template);
    const isAltura_pre = detectIsAltura(template);
    const isHerramientas_pre = detectIsHerramientas(template);
    const isSeguridad_pre = detectIsSeguridad(template);
    const isPeligro_pre = detectIsPeligro(template);
    const isEpp_pre = detectIsEpp(template);
    const isEmergencia_pre = detectIsEmergencia(template);
    const isActaRecibido_pre = detectIsActaRecibido(template);
    const isAsistencia_pre = detectIsAsistencia(template);
    const isInduccionSeacor_pre = detectIsInduccionSeacor(template);
    // Formato "Inducción 2027": cuestionario por secciones con preguntas
    // compuestas (matrix, match, vf, multi…). Debe existir un campo quiz
    // con preguntas (igual que SEACOR).
    const isInduccion2027_pre =
      isInduccion2027Name(template.name || "") &&
      template.fields.some((f) => f.type === "quiz" && (f.questions?.length ?? 0) > 0);
    const isModular =
      isAsistencia_pre ||
      isActaRecibido_pre ||
      isInduccionSeacor_pre ||
      isInduccion2027_pre ||
      isEmergencia_pre ||
      isEpp_pre ||
      isPeligro_pre ||
      isSeguridad_pre ||
      isHerramientas_pre ||
      isAltura_pre ||
      isCampo_pre ||
      isEscalera_pre ||
      isVehiculos_pre ||
      isPreoperacional_pre ||
      isInfografia_pre ||
      isFirmas_pre ||
      isInforme_pre ||
      isActaCCL_pre;

    console.log(LOG_PREFIX, `  detección pre-mammoth: isModular=${isModular}, isAltura=${isAltura_pre}, isCampo=${isCampo_pre}, isEscalera=${isEscalera_pre}, isVehiculos=${isVehiculos_pre}, isPreoperacional=${isPreoperacional_pre}, isInfografia=${isInfografia_pre}, isFirmas=${isFirmas_pre}, isInforme=${isInforme_pre}, isActaCCL=${isActaCCL_pre}`);

    // Variables para el enfoque legacy (se llenan solo si NO es modular).
    let root: HTMLElement | null = null;

    if (!isModular) {
      // 1. DOCX → HTML con mammoth (solo para enfoque legacy).
      console.log(LOG_PREFIX, "Paso 1: importando mammoth...");
      const mammoth: any = await import("mammoth");
      console.log(LOG_PREFIX, "  mammoth importado, tipo:", typeof mammoth);

      console.log(LOG_PREFIX, "Paso 1b: convirtiendo dataUrl → arrayBuffer...");
      const arrayBuffer = dataUrlToArrayBuffer(template.fileDataUrl);
      console.log(LOG_PREFIX, "  arrayBuffer listo, bytes:", arrayBuffer.byteLength);

      console.log(LOG_PREFIX, "Paso 1c: mammoth.convertToHtml...");
      let result;
      try {
        result = await mammoth.convertToHtml({ arrayBuffer });
        console.log(LOG_PREFIX, "  mammoth OK (arrayBuffer)");
      } catch (e1) {
        console.warn(LOG_PREFIX, "  mammoth con arrayBuffer falló:", e1);
        console.log(LOG_PREFIX, "  reintentando con buffer...");
        result = await mammoth.convertToHtml({ buffer: arrayBuffer });
        console.log(LOG_PREFIX, "  mammoth OK (buffer)");
      }

      const html = result?.value || "";
      console.log(
        LOG_PREFIX,
        "  HTML extraído, longitud:",
        html.length,
        "primeros 300 chars:",
        html.slice(0, 300)
      );

      if (!html.trim()) {
        console.warn(LOG_PREFIX, "  HTML vacío, return null");
        return null;
      }

      // 2. Parsear el HTML a DOM para extraer metadatos
      console.log(LOG_PREFIX, "Paso 2: parseando HTML con DOMParser...");
      const parser = new DOMParser();
      const doc = parser.parseFromString(
        `<div id="rs-root">${html}</div>`,
        "text/html"
      );
      root = doc.getElementById("rs-root");
      if (!root) {
        console.warn(LOG_PREFIX, "  root no encontrado, return null");
        return null;
      }
      console.log(LOG_PREFIX, "  root creado, childCount:", root.children.length);

      // 3. Normalizar tablas (mover filas del thead al tbody si es necesario)
      console.log(LOG_PREFIX, "Paso 3: normalizando tablas...");
      normalizeTables(root);

      // 4. Extraer metadatos (código, versión, fecha, título) del DOCX
      console.log(LOG_PREFIX, "Paso 4: extrayendo metadatos del DOCX...");
      const docxMetadata = await extractDocxMetadataFull(template.fileDataUrl, root);
      console.log(LOG_PREFIX, "  metadatos extraídos:", docxMetadata);
      if (headerConfig) {
        if (docxMetadata.code) headerConfig.code = docxMetadata.code;
        if (docxMetadata.version) headerConfig.version = docxMetadata.version;
        if (docxMetadata.date) headerConfig.date = docxMetadata.date;
        if (docxMetadata.title) headerConfig.title = docxMetadata.title;
      }
    } else {
      console.log(LOG_PREFIX, "Paso 1-4: SKIP (documento modular, no necesita mammoth/metadata)");
      // Para documentos modulares, extraer metadatos del texto del archivo.
      // Leemos el archivo (dataUrl) y extraemos código, versión y fecha.
      try {
        const fileText = await extractTextFromDataUrl(template.fileDataUrl, template.fileName);
        const metaFromText = extractMetadataFromPlainText(fileText);
        if (headerConfig) {
          if (metaFromText.code) headerConfig.code = metaFromText.code;
          if (metaFromText.version) headerConfig.version = metaFromText.version;
          if (metaFromText.date) headerConfig.date = metaFromText.date;
        }
        console.log(LOG_PREFIX, "  metadatos extraídos del texto (modular):", metaFromText);
      } catch (e) {
        console.warn(LOG_PREFIX, "  no se pudieron extraer metadatos del texto:", e);
      }
      // Socialización infografía y Firmas de Reunión: el título real del
      // formato y el código/versión/fecha están en el ENCABEZADO del DOCX
      // original (word/header*.xml). Se leen para que el encabezado del
      // PDF muestre ese texto y no el nombre del archivo.
      if ((isInfografia_pre || isFirmas_pre) && headerConfig) {
        try {
          const fromHeader = await extractDocxMetadataFromHeaders(template.fileDataUrl);
          if (fromHeader.code) headerConfig.code = fromHeader.code;
          if (fromHeader.version) headerConfig.version = fromHeader.version;
          if (fromHeader.date) headerConfig.date = fromHeader.date;
          if (fromHeader.title) headerConfig.title = fromHeader.title;
          console.log(LOG_PREFIX, "  metadatos del encabezado DOCX (infografia/firmas):", fromHeader);
        } catch (e) {
          console.warn(LOG_PREFIX, "  no se pudieron leer los headers del DOCX (infografia/firmas):", e);
        }
      }
    }

    // 5. Detectar si el documento es un Acta CCL/COPASST (reusamos la detección pre)
    const isActaCCL = isActaCCL_pre;
    const isCopasst = isCopasst_pre;
    const isVigia = isVigia_pre;
    const isInforme = isInforme_pre;
    const isFirmas = isFirmas_pre;
    const isInfografia = isInfografia_pre;
    const isPreoperacional = isPreoperacional_pre;
    const isVehiculos = isVehiculos_pre;
    const isEscalera = isEscalera_pre;
    const isCampo = isCampo_pre;
    const isAltura = isAltura_pre;
    const isHerramientas = isHerramientas_pre;
    const isSeguridad = isSeguridad_pre;
    const isPeligro = isPeligro_pre;
    const isEpp = isEpp_pre;
    const isEmergencia = isEmergencia_pre;
    const isActaRecibido = isActaRecibido_pre;
    const isAsistencia = isAsistencia_pre;
    const isInduccionSeacor = isInduccionSeacor_pre;
    console.log(LOG_PREFIX, `  ...isEmergencia: ${isEmergencia}, isActaRecibido: ${isActaRecibido}, isAsistencia: ${isAsistencia}, isInduccionSeacor: ${isInduccionSeacor}`);

    // 6. Construir el HTML final
    let finalHtml: string;
    if (isInduccion2027_pre) {
      // ENFOQUE MODULAR para INDUCCIÓN 2027: cuestionario por secciones
      // (cada pregunta es una tabla: enunciado gris + respuestas + imagen;
      // valoraciones que suman 100 pts → CALIFICACIÓN sobre 100).
      console.log(LOG_PREFIX, "Paso 6 (MODULAR INDUCCIÓN 2027): construyendo HTML modular...");
      finalHtml = buildInduccion2027ModularHtml(template, submission);
      console.log(
        LOG_PREFIX,
        "  HTML modular Inducción 2027 construido, longitud:",
        finalHtml.length
      );
    } else if (isInduccionSeacor) {
      // ENFOQUE MODULAR para INDUCCIÓN SEACOR: cuestionario estilo quiz
      // (13 preguntas verticales con valoraciones + participantes + Nota).
      console.log(LOG_PREFIX, "Paso 6 (MODULAR INDUCCIÓN SEACOR): construyendo HTML modular...");
      finalHtml = buildInduccionSeacorModularHtml(template, submission);
      console.log(
        LOG_PREFIX,
        "  HTML modular Inducción SEACOR construido, longitud:",
        finalHtml.length
      );
    } else if (isAsistencia) {
      console.log(LOG_PREFIX, "Paso 6 (MODULAR ASISTENCIA A FORMACIÓN): construyendo HTML modular...");
      finalHtml = buildAsistenciaModularHtml(template, submission);
      console.log(LOG_PREFIX, "  HTML modular Asistencia construido, longitud:", finalHtml.length);
    } else if (isActaRecibido) {
      console.log(LOG_PREFIX, "Paso 6 (MODULAR ACTA RECIBIDO): construyendo HTML modular...");
      finalHtml = buildActaRecibidoModularHtml(template, submission);
      console.log(LOG_PREFIX, "  HTML modular Acta Recibido construido, longitud:", finalHtml.length);
    } else if (isEmergencia) {
      console.log(LOG_PREFIX, "Paso 6 (MODULAR EMERGENCIA): construyendo HTML modular...");
      finalHtml = buildEmergenciaModularHtml(template, submission);
      console.log(LOG_PREFIX, "  HTML modular Emergencia construido, longitud:", finalHtml.length);
    } else if (isEpp) {
      console.log(LOG_PREFIX, "Paso 6 (MODULAR EPP): construyendo HTML modular...");
      finalHtml = buildEppModularHtml(template, submission);
      console.log(LOG_PREFIX, "  HTML modular EPP construido, longitud:", finalHtml.length);
    } else if (isPeligro) {
      console.log(LOG_PREFIX, "Paso 6 (MODULAR PELIGRO): construyendo HTML modular...");
      finalHtml = buildPeligroModularHtml(template, submission);
      console.log(LOG_PREFIX, "  HTML modular Peligro construido, longitud:", finalHtml.length);
    } else if (isSeguridad) {
      console.log(LOG_PREFIX, "Paso 6 (MODULAR SEGURIDAD): construyendo HTML modular...");
      finalHtml = buildSeguridadModularHtml(template, submission);
      console.log(LOG_PREFIX, "  HTML modular Seguridad construido, longitud:", finalHtml.length);
    } else if (isHerramientas) {
      console.log(LOG_PREFIX, "Paso 6 (MODULAR HERRAMIENTAS): construyendo HTML modular...");
      finalHtml = buildHerramientasModularHtml(template, submission);
      console.log(LOG_PREFIX, "  HTML modular Herramientas construido, longitud:", finalHtml.length);
    } else if (isAltura) {
      // ENFOQUE MODULAR para INSPECCIÓN EQUIPOS DE ALTURA:
      // Módulo 1: Datos generales + Módulo 2: Situación o Condición + Módulo 3: Observaciones + Inspectores.
      console.log(LOG_PREFIX, "Paso 6 (MODULAR ALTURA): construyendo HTML modular...");
      finalHtml = buildAlturaModularHtml(template, submission);
      console.log(
        LOG_PREFIX,
        "  HTML modular Altura construido, longitud:",
        finalHtml.length,
        "primeros 300 chars:",
        finalHtml.slice(0, 300)
      );
    } else if (isCampo) {
      // ENFOQUE MODULAR para INSPECCIONES EN CAMPO:
      // Módulo 1: Datos generales + Módulo 2: Situación o Condición + Módulo 3: Observaciones + Inspectores.
      console.log(LOG_PREFIX, "Paso 6 (MODULAR CAMPO): construyendo HTML modular...");
      finalHtml = buildCampoModularHtml(template, submission);
      console.log(
        LOG_PREFIX,
        "  HTML modular Campo construido, longitud:",
        finalHtml.length,
        "primeros 300 chars:",
        finalHtml.slice(0, 300)
      );
    } else if (isEscalera) {
      // ENFOQUE MODULAR para FORMATO INSPECCION - ESCALERA:
      // Módulo 1: Datos generales + Módulo 2: Criterios + Módulo 3: Resultados.
      console.log(LOG_PREFIX, "Paso 6 (MODULAR ESCALERA): construyendo HTML modular...");
      finalHtml = buildEscaleraModularHtml(template, submission);
      console.log(
        LOG_PREFIX,
        "  HTML modular Escalera construido, longitud:",
        finalHtml.length,
        "primeros 300 chars:",
        finalHtml.slice(0, 300)
      );
    } else if (isVehiculos) {
      // ENFOQUE MODULAR para INSPECCION PREOPERACIONAL DE VEHICULOS:
      // Módulo 1: Datos generales + Módulo 2: Tabla de inspección + Módulo 3: Hallazgos.
      console.log(LOG_PREFIX, "Paso 6 (MODULAR VEHICULOS): construyendo HTML modular...");
      finalHtml = buildVehiculosModularHtml(template, submission);
      console.log(
        LOG_PREFIX,
        "  HTML modular Vehículos construido, longitud:",
        finalHtml.length,
        "primeros 300 chars:",
        finalHtml.slice(0, 300)
      );
    } else if (isPreoperacional) {
      // ENFOQUE MODULAR para Formato preoperacional EPP y EPCC:
      // Módulo 1: Datos generales + Módulo 2: Tabla de inspección + Módulo 3: Hallazgos.
      console.log(LOG_PREFIX, "Paso 6 (MODULAR PREOPERACIONAL): construyendo HTML modular...");
      finalHtml = buildPreoperacionalModularHtml(template, submission);
      console.log(
        LOG_PREFIX,
        "  HTML modular Preoperacional construido, longitud:",
        finalHtml.length,
        "primeros 300 chars:",
        finalHtml.slice(0, 300)
      );
    } else if (isInfografia) {
      // ENFOQUE MODULAR para Socialización infografía:
      // Módulo 1: Datos generales + Módulo 2: Material de divulgación + Participantes.
      console.log(LOG_PREFIX, "Paso 6 (MODULAR INFOGRAFIA): construyendo HTML modular...");
      finalHtml = buildInfografiaModularHtml(template, submission);
      console.log(
        LOG_PREFIX,
        "  HTML modular Infografía construido, longitud:",
        finalHtml.length,
        "primeros 300 chars:",
        finalHtml.slice(0, 300)
      );
    } else if (isFirmas) {
      // ENFOQUE MODULAR para Firmas de Reunión:
      // 2 módulos (Datos generales + PARTICIPANTES EN LA REUNIÓN con 2 listados).
      console.log(LOG_PREFIX, "Paso 6 (MODULAR FIRMAS): construyendo HTML modular...");
      finalHtml = buildFirmasModularHtml(template, submission);
      console.log(
        LOG_PREFIX,
        "  HTML modular Firmas construido, longitud:",
        finalHtml.length,
        "primeros 300 chars:",
        finalHtml.slice(0, 300)
      );
    } else if (isInforme) {
      // ENFOQUE MODULAR para Informe de actividades:
      // 4 módulos (GENERALIDADES, DESARROLLO, CONCLUSIONES, EVIDENCIAS).
      console.log(LOG_PREFIX, "Paso 6 (MODULAR INFORME): construyendo HTML modular...");
      finalHtml = buildInformeModularHtml(template, submission);
      console.log(
        LOG_PREFIX,
        "  HTML modular Informe construido, longitud:",
        finalHtml.length,
        "primeros 300 chars:",
        finalHtml.slice(0, 300)
      );
    } else if (isActaCCL) {
      // ENFOQUE MODULAR: construir HTML desde cero, módulo por módulo.
      console.log(LOG_PREFIX, "Paso 6 (MODULAR): construyendo HTML modular para Acta...");
      finalHtml = buildActaModularHtml(template, submission, isCopasst, isVigia);
      console.log(
        LOG_PREFIX,
        "  HTML modular construido, longitud:",
        finalHtml.length,
        "primeros 300 chars:",
        finalHtml.slice(0, 300)
      );
    } else {
      // ENFOQUE LEGACY: inyectar valores en el HTML original del DOCX.
      console.log(LOG_PREFIX, "Paso 6 (LEGACY): inyectando valores en HTML original...");
      if (!root) {
        console.warn(LOG_PREFIX, "  root es null (no se pudo cargar el documento), return null");
        return null;
      }
      const tableModel = buildTableModel(root);

      let injectedCount = 0;

      // 6a. Campos image / image-gallery → asignar a slots "FOTO N" de SOPORTES
      const imageFields = template.fields.filter(
        (f) =>
          (f.type === "image" &&
            (submission.data[f.id] ?? "").startsWith("data:image/")) ||
          f.type === "image-gallery"
      );
      if (imageFields.length > 0) {
        const assigned = assignImagesToSoportesSlots(root, tableModel, imageFields, submission);
        injectedCount += assigned;
      }

      // 6b. Inyectar el resto de campos
      for (const field of template.fields) {
        if (field.type === "image" || field.type === "image-gallery") continue;
        if (field.type === "activities-table" || field.type === "topics-table" || field.type === "findings-table") {
          const value = submission.data[field.id] || field.defaultValue || "";
          if (value) {
            try {
              injectFieldValue(root, tableModel, field, value);
              injectedCount++;
            } catch (err) {
              console.error(LOG_PREFIX, `  ERROR inyectando "${field.label}":`, err);
            }
          }
          continue;
        }
        const value = submission.data[field.id] ?? "";
        const finalValue = value || field.defaultValue || "";
        if (!finalValue) continue;
        try {
          injectFieldValue(root, tableModel, field, finalValue);
          injectedCount++;
        } catch (err) {
          console.error(LOG_PREFIX, `  ERROR inyectando "${field.label}":`, err);
        }
      }
      console.log(LOG_PREFIX, `  valores inyectados: ${injectedCount}/${template.fields.length}`);
      finalHtml = root.innerHTML;
      // Nota final (negrita + justificado) para los formatos configurados:
      // en la ruta legacy el documento termina en el HTML inyectado, así que
      // la nota se añade al final del cuerpo.
      if (templateHasAttendanceNote(template)) {
        finalHtml += buildAttendanceNoteHtml();
      }
    }

    // 7. Renderizar el HTML final a PDF (multi-página) con
    //    html2canvas + jsPDF, con encabezado opcional.
    //    Para Inspección de EPP usamos formato Tabloid horizontal (landscape)
    //    porque la tabla ELEMENTOS A INSPECCIONAR tiene muchas columnas.
    console.log(LOG_PREFIX, "Paso 7: renderizando HTML → PDF...");
    const useLandscape = isEpp;
    const useFormat: "a4" | "tabloid" = isEpp ? "tabloid" : "a4";
    const pdfResult = await renderHtmlToPdf(finalHtml, headerConfig, useLandscape, useFormat);
    if (!pdfResult) {
      console.warn(LOG_PREFIX, "  renderHtmlToPdf devolvió null");
      return null;
    }
    console.log(LOG_PREFIX, "  PDF generado, base64 length:", pdfResult.content.length);
    console.log(LOG_PREFIX, "=== FIN generateFilledPdfFromDocx (OK) ===");
    return pdfResult;
  } catch (err) {
    console.error(LOG_PREFIX, "=== ERROR en generateFilledPdfFromDocx ===");
    console.error(LOG_PREFIX, "Error:", err);
    if (err instanceof Error) {
      console.error(LOG_PREFIX, "  message:", err.message);
      console.error(LOG_PREFIX, "  stack:", err.stack);
    } else {
      console.error(LOG_PREFIX, "  (no es instancia de Error):", JSON.stringify(err, null, 2));
    }
    return null;
  }
}

// ============================================================
// Detección de tipo de documento (Acta CCL / COPASST)
// ============================================================

/**
 * Detecta si el documento es un Acta CCL/COPASST.
 *
 * Se basa en:
 *   - El nombre del template (busca "acta", "ccl", "copasst", "comité",
 *     "convivencia", "paritario").
 *   - La presencia de campos característicos: "Tipo de Reunión",
 *     "N° acta", campos tipo "activities-table" o "topics-table".
 */
function detectIsActaCCL(
  template: DocumentTemplate,
  submission: FormSubmission
): boolean {
  // 1. Buscar en el nombre del template
  const name = (template.name || "").toLowerCase();
  const nameMatch = /acta/i.test(name) || /ccl/i.test(name) || /copasst/i.test(name) ||
    /comite/i.test(name) || /convivencia/i.test(name) || /paritario/i.test(name) ||
    /vigia/i.test(name) || /vig[ií]a/i.test(name);
  if (nameMatch) return true;

  // 2. Buscar campos característicos
  const hasTipoReunion = template.fields.some((f) => {
    const lbl = normalizeText(f.label);
    return lbl.includes("tipo") && lbl.includes("reunion");
  });
  const hasNActa = template.fields.some((f) => {
    const lbl = normalizeText(f.label);
    return lbl.startsWith("n ") || lbl.startsWith("n°") || lbl === "n acta" || lbl.startsWith("n acta");
  });
  const hasActivitiesTable = template.fields.some((f) => f.type === "activities-table");
  const hasTopicsTable = template.fields.some((f) => f.type === "topics-table");

  // Si tiene al menos 2 de estos campos característicos, es un Acta.
  const score = [hasTipoReunion, hasNActa, hasActivitiesTable, hasTopicsTable].filter(Boolean).length;
  if (score >= 2) return true;

  // 3. Buscar en los datos del submission (por si acaso)
  void submission;
  return false;
}

/**
 * Detecta si el documento es específicamente COPASST (vs CCL).
 * Se usa para decidir qué etiquetas mostrar ("Capacitación al COPASST"
 * vs "Capacitación al CCL", etc.).
 */
function detectIsCopasst(
  template: DocumentTemplate,
  _submission: FormSubmission
): boolean {
  const name = (template.name || "").toLowerCase();
  if (/copasst/i.test(name)) return true;
  if (/comite\s+paritario/i.test(name)) return true;
  // VIGÍA SST NO es COPASST
  if (/vigia/i.test(name) || /vig[ií]a\s+sst/i.test(name)) return false;

  // Si algún campo menciona "copasst" en su label, es COPASST.
  for (const f of template.fields) {
    const lbl = f.label.toLowerCase();
    if (/copasst/i.test(lbl)) return true;
  }
  return false;
}

/**
 * Detecta si el documento es específicamente VIGÍA SST.
 */
function detectIsVigia(
  template: DocumentTemplate
): boolean {
  const name = (template.name || "").toLowerCase();
  if (/vigia\s+sst/i.test(name) || /vig[ií]a\s+de\s+seguridad/i.test(name)) return true;
  for (const f of template.fields) {
    const lbl = f.label.toLowerCase();
    if (/vigia\s+sst/i.test(lbl) || /vig[ií]a\s+sst/i.test(lbl)) return true;
  }
  return false;
}

/**
 * Detecta si el documento es un "Informe de actividades".
 *
 * Se basa en:
 *   - El nombre del template (busca "informe" + "actividad").
 *   - La presencia de campos característicos: "Tipo de Actividad",
 *     "Enfoque a intervenir", "Dirigida a", "Temática".
 *   - La presencia de un campo notepad con label "Desarrollo de la actividad".
 */
function detectIsInforme(template: DocumentTemplate): boolean {
  // 1. Buscar en el nombre del template
  const name = (template.name || "").toLowerCase();
  if (/informe\s+de\s+actividades/i.test(name)) return true;
  if (/informe/i.test(name) && /actividad/i.test(name)) return true;

  // 2. Buscar campos característicos del Informe
  const hasTipoActividad = template.fields.some((f) => {
    const lbl = normalizeText(f.label);
    return lbl.startsWith("tipo de actividad");
  });
  const hasEnfoque = template.fields.some((f) => {
    const lbl = normalizeText(f.label);
    return lbl.startsWith("enfoque");
  });
  const hasDirigida = template.fields.some((f) => {
    const lbl = normalizeText(f.label);
    return lbl.startsWith("dirigida");
  });
  const hasDesarrolloActividad = template.fields.some((f) => {
    const lbl = normalizeText(f.label);
    return lbl.startsWith("desarrollo de la actividad");
  });
  const hasConclusiones = template.fields.some((f) => {
    const lbl = normalizeText(f.label);
    return lbl.startsWith("conclusiones");
  });

  // Si tiene al menos 3 de estos campos, es un Informe.
  const score = [hasTipoActividad, hasEnfoque, hasDirigida, hasDesarrolloActividad, hasConclusiones].filter(Boolean).length;
  return score >= 3;
}

// ============================================================
// Construcción modular del HTML (Informe de actividades)
// ============================================================

/**
 * Construye el HTML completo del Informe de actividades, módulo por módulo,
 * en el orden:
 *   Módulo 1: 1. GENERALIDADES (datos generales)
 *   Módulo 2: 2. DESARROLLO DE LA ACTIVIDAD (TEMAS A TRATAR) — notepad
 *   Módulo 3: 3. CONCLUSIONES Y/O RECOMENDACIÓN GENERALES — notepad
 *   Módulo 4: 4. EVIDENCIAS FOTOGRÁFICAS — 4 fotos
 *
 * Devuelve un string con el HTML listo para renderizar a PDF.
 */
function buildInformeModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};

  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => {
      const lbl = normalizeText(f.label);
      return predicate(lbl);
    });

  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  const modulo1 = buildInformeModule1Generalidades(findField, getValue);
  const modulo2 = buildInformeModule2Desarrollo(findField, getValue);
  const modulo3 = buildInformeModule3Conclusiones(findField, getValue);
  const modulo4 = buildInformeModule4Evidencias(fields, data);

  return `
    <div class="rs-acta-document">
      <h1 class="rs-main-title">INFORME DE ACTIVIDADES</h1>
      ${modulo1}
      ${modulo2}
      ${modulo3}
      ${modulo4}
    </div>
  `;
}

// ============================================================
// Módulo 1: 1. GENERALIDADES (datos generales del Informe)
// ============================================================

function buildInformeModule1Generalidades(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  // Buscar cada campo por label
  const empresaField = findField((l) => l === "empresa");
  const sedeField = findField((l) => l === "sede");
  const fechaField = findField((l) => l === "fecha" || l.startsWith("fecha"));
  const tipoActividadField = findField((l) => l.startsWith("tipo de actividad"));
  const temaField = findField((l) => l === "tema");
  const objetivoField = findField((l) => l === "objetivo" || l.startsWith("objetivo"));
  const enfoqueField = findField((l) => l.startsWith("enfoque"));
  const responsableField = findField((l) => l === "responsable");
  const firmaField = findField((l) => l === "firma");
  const dirigidaField = findField((l) => l.startsWith("dirigida"));
  const tematicaField = findField((l) => l === "tematica");

  const empresa = getValue(empresaField);
  const sede = getValue(sedeField);
  const fecha = formatDateForDocx(getValue(fechaField));
  const tipoActividad = getValue(tipoActividadField);
  const tema = getValue(temaField);
  const objetivo = getValue(objetivoField);
  const enfoque = getValue(enfoqueField);
  const responsable = getValue(responsableField);
  const firma = getValue(firmaField);
  const dirigida = getValue(dirigidaField);
  const tematica = getValue(tematicaField);

  // Firma: si es data:image/ se renderiza como <img>, si no, como texto.
  let firmaCell = "";
  if (firma && firma.startsWith("data:image/")) {
    firmaCell = `<img src="${escapeHtml(firma)}" alt="Firma" style="max-width: 100%; max-height: 80px; object-fit: contain; display: block; margin: 0 auto;" />`;
  } else if (firma) {
    firmaCell = escapeHtml(firma);
  } else {
    firmaCell = '<span class="rs-empty">&nbsp;</span>';
  }

  return `
    <h2 class="rs-section-title">1. GENERALIDADES</h2>
    <table class="rs-data-table">
      <tbody>
        <tr>
          <td class="rs-label-cell"><strong>Empresa:</strong></td>
          <td class="rs-value-cell">${escapeHtml(empresa)}</td>
          <td class="rs-label-cell"><strong>Sede:</strong></td>
          <td class="rs-value-cell">${escapeHtml(sede)}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Fecha:</strong></td>
          <td class="rs-value-cell">${escapeHtml(fecha)}</td>
          <td class="rs-label-cell"><strong>Tipo de Actividad:</strong></td>
          <td class="rs-value-cell">${escapeHtml(tipoActividad)}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Tema:</strong></td>
          <td class="rs-value-cell" colspan="3">${escapeHtml(tema)}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Objetivo:</strong></td>
          <td class="rs-value-cell" colspan="3">${renderMultilineText(objetivo)}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Enfoque a intervenir:</strong></td>
          <td class="rs-value-cell" colspan="3">${escapeHtml(enfoque)}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Responsable:</strong></td>
          <td class="rs-value-cell">${escapeHtml(responsable)}</td>
          <td class="rs-label-cell"><strong>Dirigida a:</strong></td>
          <td class="rs-value-cell">${escapeHtml(dirigida)}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Temática:</strong></td>
          <td class="rs-value-cell" colspan="3">${escapeHtml(tematica)}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Firma:</strong></td>
          <td class="rs-value-cell" colspan="3">${firmaCell}</td>
        </tr>
      </tbody>
    </table>
  `;
}

// ============================================================
// Módulo 2: 2. DESARROLLO DE LA ACTIVIDAD (TEMAS A TRATAR)
// ============================================================

function buildInformeModule2Desarrollo(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const desarrolloField = findField((l) => l.startsWith("desarrollo de la actividad"));
  const value = getValue(desarrolloField);

  return `
    <h2 class="rs-section-title">2. DESARROLLO DE LA ACTIVIDAD (TEMAS A TRATAR)</h2>
    <div class="rs-notepad-content">
      ${renderMultilineText(value)}
    </div>
  `;
}

// ============================================================
// Módulo 3: 3. CONCLUSIONES Y/O RECOMENDACIÓN GENERALES
// ============================================================

function buildInformeModule3Conclusiones(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const conclusionesField = findField((l) => l.startsWith("conclusiones"));
  const value = getValue(conclusionesField);

  return `
    <h2 class="rs-section-title">3. CONCLUSIONES Y/O RECOMENDACIÓN GENERALES</h2>
    <div class="rs-notepad-content">
      ${renderMultilineText(value)}
    </div>
  `;
}

// ============================================================
// Módulo 4: 4. EVIDENCIAS FOTOGRÁFICAS
// ============================================================

function buildInformeModule4Evidencias(
  fields: TemplateField[],
  data: Record<string, string>
): string {
  // Reutiliza el mismo formato que el Acta: 4 fotos en grid 2x2.
  return buildModule4Evidencias(fields, data);
}

// ============================================================
// Construcción modular del HTML (ACTA DE RECIBIDO A SATISFACCIÓN)
// ============================================================

function detectIsActaRecibido(template: DocumentTemplate): boolean {
  const name = (template.name || "").toLowerCase();
  if (/acta\s+de\s+recibido/i.test(name)) return true;
  if (/recibido\s+a\s+satisfaccion/i.test(name)) return true;
  const norm = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const hasRichText = template.fields.some((f) =>
    f.type === "rich-text" && norm(f.label) === "socializacion"
  );
  const hasParticipants = template.fields.some((f) =>
    f.type === "participants" && norm(f.label) === "participantes"
  );
  return hasRichText && hasParticipants;
}

function buildActaRecibidoModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};
  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => predicate(normalizeText(f.label)));
  const findFieldByTypeAndLabel = (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ): TemplateField | undefined =>
    fields.find((f) => f.type === type && predicate(normalizeText(f.label)));
  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  // Socialización (rich-text, valor es HTML)
  const socializacionField = findFieldByTypeAndLabel("rich-text", (l) => l === "socializacion");
  const socializacionHtml = getValue(socializacionField);

  // Participantes
  const participantesField = findFieldByTypeAndLabel("participants", (l) => l === "participantes");
  const participantesValue = getValue(participantesField);
  const rows = parseParticipants(participantesValue);

  let partRowsHtml = "";
  if (rows.length === 0) {
    for (let i = 0; i < 5; i++) {
      partRowsHtml += `<tr><td>${i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  } else {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const nombre = getRowValue(row, ["Nombre y Apellido", "Nombre", "Nombres y Apellidos"]);
      const cedula = getRowValue(row, ["Cédula", "Cedula"]);
      const cargo = getRowValue(row, ["Cargo"]);
      const firma = getRowValue(row, ["Firma"]);
      partRowsHtml += `
        <tr>
          <td>${i + 1}</td>
          <td>${escapeHtml(nombre) || "&nbsp;"}</td>
          <td>${escapeHtml(cedula) || "&nbsp;"}</td>
          <td>${escapeHtml(cargo) || "&nbsp;"}</td>
          <td>${firma ? renderSignatureCell(firma) : "&nbsp;"}</td>
        </tr>
      `;
    }
    const remaining = Math.max(0, 5 - rows.length);
    for (let i = 0; i < remaining; i++) {
      partRowsHtml += `<tr><td>${rows.length + i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  }

  return `
    <div class="rs-acta-document">
      <h1 class="rs-main-title">ACTA DE RECIBIDO A SATISFACCIÓN</h1>
      <h2 class="rs-section-title">Socialización</h2>
      <div class="rs-notepad-content">
        ${socializacionHtml || "<p>&nbsp;</p>"}
      </div>
      <h2 class="rs-section-title">Participantes</h2>
      <table class="rs-participants-table">
        <thead>
          <tr>
            <th style="width: 5%;">N°</th>
            <th style="width: 30%;">Nombre y Apellido</th>
            <th style="width: 15%;">Cédula</th>
            <th style="width: 20%;">Cargo</th>
            <th style="width: 30%;">Firma</th>
          </tr>
        </thead>
        <tbody>${partRowsHtml}</tbody>
      </table>
      ${(templateHasAttendanceNote(template) ? buildAttendanceNoteHtml() : "")}
    </div>
  `;
}

// ============================================================
// Construcción modular del HTML (FORMATO DE ASISTENCIA A FORMACIÓN)
// ============================================================

function detectIsAsistencia(template: DocumentTemplate): boolean {
  const name = (template.name || "").toLowerCase();
  if (/asistencia\s+a\s+formacion/i.test(name)) return true;
  if (/formato\s+de\s+asistencia/i.test(name)) return true;
  const norm = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const labels = template.fields.map((f) => norm(f.label)).join(" | ");
  const hasDatosActividad =
    labels.includes("tipo de actividad") && labels.includes("tema a tratar");
  const hasAsistencia = template.fields.some(
    (f) => f.type === "participants" && norm(f.label) === "asistencia"
  );
  const hasSoportes = template.fields.some(
    (f) => f.type === "image-gallery" && norm(f.label).startsWith("soportes")
  );
  return hasDatosActividad && hasAsistencia && hasSoportes;
}

export function buildAsistenciaModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};
  const norm = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const getValue = (label: string, type?: TemplateField["type"]): string => {
    const f = fields.find(
      (fld) => norm(fld.label) === label && (!type || fld.type === type)
    );
    if (!f) return "";
    return data[f.id] ?? f.defaultValue ?? "";
  };

  // ---- Formateadores de fecha (dd/mm/yyyy) y hora (12 horas) ----
  const formatDateDdMmYyyy = (value: string): string => {
    if (!value) return "";
    // ISO (input date): YYYY-MM-DD → DD/MM/YYYY
    const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
    return value;
  };
  const formatTime12h = (value: string): string => {
    if (!value) return "";
    const m = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.)?$/i);
    if (!m) return value;
    if (m[3]) return value; // ya está en formato 12h
    let h = parseInt(m[1], 10);
    const suffix = h >= 12 ? "p.m." : "a.m.";
    h = h % 12;
    if (h === 0) h = 12;
    return `${String(h).padStart(2, "0")}:${m[2]} ${suffix}`;
  };

  // ---- Datos de la actividad (tabla con celdas azules como el original) ----
  const rowTipoActividad = escapeHtml(getValue("tipo de actividad")) || "&nbsp;";
  const rowTema = escapeHtml(getValue("tema a tratar")) || "&nbsp;";
  const rowTematica = escapeHtml(getValue("tematica")) || "&nbsp;";
  const rowDirigido = escapeHtml(getValue("dirigido a")) || "&nbsp;";
  const rowLugar = escapeHtml(getValue("lugar")) || "&nbsp;";
  const rowResponsable = escapeHtml(getValue("responsable de actividad")) || "&nbsp;";
  const rowFecha = escapeHtml(formatDateDdMmYyyy(getValue("fecha"))) || "&nbsp;";
  const rowHoraInicio = escapeHtml(formatTime12h(getValue("hora inicio"))) || "&nbsp;";
  const rowHoraFin = escapeHtml(formatTime12h(getValue("hora fin"))) || "&nbsp;";

  // Firma del responsable (signature → data URL de imagen).
  // Todas las firmas de este formato se renderizan en un recuadro de
  // 1cm x 1cm (38px ≈ 1cm a la escala 794px→595pt del contenedor A4).
  const firmaValue = getValue("firma del responsable", "signature");
  const firmaCell = firmaValue && firmaValue.startsWith("data:image/")
    ? `<img src="${escapeHtml(firmaValue)}" alt="Firma" class="rs-asist-sig" />`
    : "&nbsp;";

  // ---- Objetivo de la actividad ----
  const objetivo = getValue("objetivo de la actividad") ||
    getValue("objetivo de la acitivdad");
  const objetivoHtml = objetivo
    ? escapeHtml(objetivo).replace(/\n/g, "<br/>")
    : "&nbsp;";

  // ---- Tabla de asistencia ----
  const asistField = fields.find(
    (f) => f.type === "participants" && norm(f.label) === "asistencia"
  );
  const asistValue = asistField ? (data[asistField.id] ?? "") : "";
  const rows = parseParticipants(asistValue);
  let asistRowsHtml = "";
  if (rows.length === 0) {
    for (let i = 0; i < 5; i++) {
      asistRowsHtml += `<tr><td>${i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  } else {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const nombre = getRowValue(row, ["Nombre y Apellido", "Nombre", "Nombres y Apellidos"]);
      const cedula = getRowValue(row, ["Cédula", "Cedula"]);
      const cargo = getRowValue(row, ["Cargo"]);
      const firma = getRowValue(row, ["Firma"]);
      // Firma de cada asistente: recuadro de 1cm x 1cm (clase compartida
      // con la firma del responsable).
      const firmaImg = firma && firma.startsWith("data:image/")
        ? `<img src="${escapeHtml(firma)}" alt="Firma" class="rs-asist-sig" />`
        : "&nbsp;";
      asistRowsHtml += `
        <tr>
          <td>${i + 1}</td>
          <td>${escapeHtml(nombre) || "&nbsp;"}</td>
          <td>${escapeHtml(cedula) || "&nbsp;"}</td>
          <td>${escapeHtml(cargo) || "&nbsp;"}</td>
          <td>${firmaImg}</td>
        </tr>
      `;
    }
    const remaining = Math.max(0, 5 - rows.length);
    for (let i = 0; i < remaining; i++) {
      asistRowsHtml += `<tr><td>${rows.length + i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  }

  // ---- SOPORTES: título (NO es un campo de formulario).
  // Fotos en una misma hoja, cada una de 5cm x 5cm (189px ≈ 5cm
  // a la escala 794px→595pt del contenedor A4).
  const soportesField = fields.find(
    (f) => f.type === "image-gallery" && norm(f.label).startsWith("soportes")
  );
  const soportesValue = soportesField ? (data[soportesField.id] ?? "") : "";
  let fotos: string[] = [];
  if (soportesValue) {
    try {
      const parsed = JSON.parse(soportesValue);
      if (Array.isArray(parsed)) {
        fotos = parsed.filter(
          (v: unknown) => typeof v === "string" && (v as string).startsWith("data:image/")
        );
      }
    } catch {
      if (soportesValue.startsWith("data:image/")) fotos = [soportesValue];
    }
  }
  const totalSlots = Math.max(4, fotos.length);
  const fotoCells: string[] = [];
  for (let i = 0; i < totalSlots; i++) {
    const foto = fotos[i];
    // 378px ≈ 10cm a la escala del contenedor A4 (794px → 595pt).
    const imgHtml = foto
      ? `<img src="${escapeHtml(foto)}" alt="Foto ${i + 1}" style="width: 378px; height: 378px; object-fit: cover; display: block; margin: 0 auto;" />`
      : `<div class="rs-asist-photo-placeholder">FOTO ${i + 1}</div>`;
    fotoCells.push(`<td class="rs-asist-photo-cell">${imgHtml}</td>`);
  }
  // Grid 2 columnas x N filas (máx. 4 fotos → 2x2, todas en una hoja).
  let soportesRowsHtml = "";
  for (let i = 0; i < fotoCells.length; i += 2) {
    soportesRowsHtml += `<tr>${fotoCells.slice(i, i + 2).join("")}${fotoCells.length % 2 === 1 && i === fotoCells.length - 1 ? "<td class=\"rs-asist-photo-cell\"></td>" : ""}</tr>`;
  }

  return `
    <div class="rs-asist-document">
      <table class="rs-asist-table">
        <tbody>
          <tr>
            <td class="rs-asist-label" colspan="4">TIPO DE ACTIVIDAD:</td>
          </tr>
          <tr>
            <td class="rs-asist-value" colspan="4">${rowTipoActividad}</td>
          </tr>
          <tr>
            <td class="rs-asist-label">TEMA A TRATAR</td>
            <td class="rs-asist-value" colspan="3">${rowTema}</td>
          </tr>
          <tr>
            <td class="rs-asist-label">TEMATICA</td>
            <td class="rs-asist-value">${rowTematica}</td>
            <td class="rs-asist-label">DIRIGIDO A:</td>
            <td class="rs-asist-value">${rowDirigido}</td>
          </tr>
          <tr>
            <td class="rs-asist-label" colspan="2">LUGAR</td>
            <td class="rs-asist-label" colspan="2">RESPONSABLE DE ACTIVIDAD</td>
          </tr>
          <tr>
            <td class="rs-asist-value" colspan="2">${rowLugar}</td>
            <td class="rs-asist-value" colspan="2">${rowResponsable}</td>
          </tr>
          <tr>
            <td class="rs-asist-label">Fecha</td>
            <td class="rs-asist-label">Hora inicio</td>
            <td class="rs-asist-label">Hora fin</td>
            <td class="rs-asist-label">FIRMA</td>
          </tr>
          <tr>
            <td class="rs-asist-value">${rowFecha}</td>
            <td class="rs-asist-value">${rowHoraInicio}</td>
            <td class="rs-asist-value">${rowHoraFin}</td>
            <td class="rs-asist-value">${firmaCell}</td>
          </tr>
          <tr>
            <td class="rs-asist-label" colspan="4">OBJETIVO DE LA ACTIVIDAD</td>
          </tr>
          <tr>
            <td class="rs-asist-value rs-asist-objetivo" colspan="4">${objetivoHtml}</td>
          </tr>
        </tbody>
      </table>

      <table class="rs-asist-table rs-asist-participants">
        <thead>
          <tr>
            <th style="width: 5%;">N°</th>
            <th style="width: 35%;">NOMBRE Y APELLIDO</th>
            <th style="width: 15%;">CEDULA</th>
            <th style="width: 20%;">CARGO</th>
            <th style="width: 25%;">FIRMA</th>
          </tr>
        </thead>
        <tbody>${asistRowsHtml}</tbody>
      </table>
      ${(templateHasAttendanceNote(template) ? buildAttendanceNoteHtml() : "")}

      <!-- Marcador de salto de página forzado: SOPORTES (título + fotos)
           va SIEMPRE en una hoja aparte de la tabla de datos. -->
      <div class="rs-force-page-break"></div>
      <div class="rs-asist-soportes-section">
        <h2 class="rs-asist-soportes-title">SOPORTES</h2>
        <table class="rs-asist-photos-table">
          <tbody>${soportesRowsHtml}</tbody>
        </table>
      </div>
    </div>
  `;
}

// ============================================================
// Construcción modular del HTML (INDUCCIÓN SEACOR — cuestionario)
// ------------------------------------------------------------
// El formato "Inducción SEACOR" reemplaza al formato de inducciones
// anterior. Es un cuestionario de 13 preguntas donde:
//   - Cada pregunta tiene UNA opción correcta y una VALORACIÓN (pts);
//     la CALIFICACIÓN es la suma de valoraciones de las preguntas
//     correctas normalizada a 100% (computeQuizScore en quiz.ts).
//   - Las preguntas quedan UNA DEBAJO DE LA OTRA en el PDF.
//   - Cada pregunta admite una imagen que queda AL LADO DERECHO
//     acompañando la pregunta (subida al diligenciar o precargada
//     desde el editor).
//   - Las opciones admiten imagen (ej: pregunta 9, fotos de EPP) y
//     la opción elegida se marca con una X.
//   - Preguntas 5 y 6 son de respuesta corta (se compara contra la
//     lista de respuestas aceptadas).
//   - Pregunta 13 muestra las opciones SI / NO.
//   - Cierra con PARTICIPANTES DE LA INDUCCIÓN Y/O REINDUCCIÓN
//     (NOMBRES Y APELLIDOS / CÉDULA / FIRMA) y la Nota final en
//     negrita y justificado.
// ============================================================

function detectIsInduccionSeacor(template: DocumentTemplate): boolean {
  const norm = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const name = norm(template.name || "");
  if (!/induccion|reinduccion/.test(name)) return false;
  // Debe existir el campo cuestionario con preguntas para poder
  // construir el formato estilo cuestionario.
  return template.fields.some(
    (f) => f.type === "quiz" && (f.questions?.length ?? 0) > 0
  );
}

/** Entrada de respuesta de una pregunta del quiz (serializada en data[quizField.id]). */
type SeacorQuizAnswer = {
  n?: number;
  prompt?: string;
  kind?: string;
  selected?: string;
  selectedIdx?: number | null;
  correct?: boolean;
  image?: string;
};

export function buildInduccionSeacorModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};

  const quizField = fields.find((f) => f.type === "quiz");
  const questions = quizField?.questions ?? [];

  // ---- Respuestas diligenciadas (una entrada por pregunta) ----
  let answers: SeacorQuizAnswer[] = [];
  if (quizField && data[quizField.id]) {
    try {
      const parsed = JSON.parse(data[quizField.id]);
      if (Array.isArray(parsed)) answers = parsed as SeacorQuizAnswer[];
    } catch {
      // payload malformado → cuestionario sin respuestas
    }
  }
  const answerFor = (i: number): SeacorQuizAnswer | undefined => {
    const byN = answers.find((a) => a && a.n === i + 1);
    if (byN) return byN;
    return answers[i];
  };

  // ---- Calificación ponderada por valoraciones (→ 100%) ----
  const quizAnswers: Record<number, number | string> = {};
  for (let i = 0; i < questions.length; i++) {
    const a = answerFor(i);
    const q = questions[i];
    if (!a || !q) continue;
    if (q.kind === "short") {
      if (typeof a.selected === "string" && a.selected.trim()) {
        quizAnswers[i] = a.selected;
      }
    } else if (typeof a.selectedIdx === "number" && a.selectedIdx >= 0) {
      quizAnswers[i] = a.selectedIdx;
    }
  }
  const score = computeQuizScore(questions, quizAnswers);
  // Ej: "100% (100/100 pts)" — la suma de las valoraciones de las
  // preguntas correctas contra la suma total de valoraciones.
  const fmtPts = (n: number) => {
    const rounded = Math.round(n * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  };
  const calificacionText = `${score.percent}% (${fmtPts(score.earned)}/${fmtPts(score.totalWeight)} pts)`;

  // ---- Campos complementarios por etiqueta ----
  const normLabel = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const getValue = (label: string, type?: TemplateField["type"]): string => {
    const f = fields.find(
      (fld) => normLabel(fld.label) === label && (!type || fld.type === type)
    );
    if (!f) return "";
    return data[f.id] ?? f.defaultValue ?? "";
  };

  // RESPONSABLE DE LA ACTIVIDAD: por defecto "Soluciones Integrales RYS S.A.S"
  const responsable =
    getValue("responsable de la actividad").trim() || SEACOR_RESPONSABLE_DEFAULT;

  // FIRMA del responsable (recuadro como los demás formatos)
  const firmaValue = getValue("firma del responsable", "signature");
  const firmaCell = firmaValue && firmaValue.startsWith("data:image/")
    ? `<img src="${escapeHtml(firmaValue)}" alt="Firma" style="max-height: 44px; max-width: 130px; object-fit: contain; display: block; margin: 0 auto;" />`
    : "&nbsp;";

  // FECHA (dd/mm/yyyy)
  const fechaRaw = getValue("fecha");
  const fechaIso = fechaRaw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const fecha = fechaIso
    ? `${fechaIso[3]}/${fechaIso[2]}/${fechaIso[1]}`
    : escapeHtml(fechaRaw) || "&nbsp;";

  // ---- Bloques de preguntas (una debajo de la otra) ----
  const LETTERS = "abcdefghij";
  let questionsHtml = "";
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const a = answerFor(i);
    const num = i + 1;

    // Imagen de la pregunta: la subida al diligenciar tiene prioridad
    // sobre la precargada en la plantilla.
    const qImage =
      a?.image && a.image.startsWith("data:image/")
        ? a.image
        : q.image && q.image.startsWith("data:image/")
          ? q.image
          : "";

    let bodyHtml = "";
    if (q.kind === "short") {
      // Respuesta corta: la respuesta escrita sobre una línea.
      const given = a?.selected ?? "";
      bodyHtml =
        `<div class="rs-seacor-short-answer">Respuesta: ` +
        `<span class="rs-seacor-short-line">${escapeHtml(given) || "&nbsp;"}</span>` +
        `</div>`;
    } else {
      // Opción múltiple / Sí-No: casilla con X en la opción elegida.
      let selectedIdx: number | null = null;
      if (typeof a?.selectedIdx === "number" && a.selectedIdx >= 0) {
        selectedIdx = a.selectedIdx;
      } else if (a?.selected) {
        const found = q.options.findIndex(
          (o) => o.trim().toLowerCase() === a.selected!.trim().toLowerCase()
        );
        if (found >= 0) selectedIdx = found;
      }
      const optionsHtml = q.options
        .map((opt, optIdx) => {
          const marked = selectedIdx === optIdx;
          // Imagen de la opción (ej: fotos de EPP en la pregunta 9).
          const optImg = q.optionImages?.[optIdx];
          const optImgHtml =
            optImg && optImg.startsWith("data:image/")
              ? `<img src="${escapeHtml(optImg)}" alt="Opción ${LETTERS[optIdx] ?? optIdx + 1}" class="rs-seacor-opt-img" />`
              : "";
          return (
            // Cada opción queda en un bloque atómico (etiqueta + imagen)
            // para que la paginación nunca separe la imagen de su opción.
            // La marca X NO es texto: es un SVG de fondo (rs-seacor-box-x)
            // para que html2canvas la dibuje SIEMPRE centrada dentro del
            // recuadro (el glifo de texto se desalineaba por línea base).
            `<div class="rs-seacor-opt-wrap">` +
            `<div class="rs-seacor-opt">` +
            `<span class="rs-seacor-box${marked ? " rs-seacor-box-x" : ""}"></span>` +
            `<span class="rs-seacor-opt-label">${escapeHtml(opt)}</span>` +
            `</div>` +
            optImgHtml +
            `</div>`
          );
        })
        .join("");
      bodyHtml = `<div class="rs-seacor-options">${optionsHtml}</div>`;
    }

    // Cada pregunta es una TABLA de dos filas:
    //   fila 1 → enunciado con franja gris (ocupa las 2 columnas);
    //   fila 2 → col 1 = respuestas (texto centrado frente a cada recuadro),
    //            col 2 = imagen de la pregunta centrada (solo si hay imagen;
    //            sin imagen la tabla tiene una sola columna y el enunciado
    //            no necesita colspan).
    questionsHtml += `
      <table class="rs-seacor-qtable">
        <tbody>
          <tr>
            <td class="rs-seacor-qhead"${qImage ? ' colspan="2"' : ""}><span class="rs-seacor-q-num">${num}.</span> ${escapeHtml(q.prompt)}</td>
          </tr>
          <tr>
            <td class="rs-seacor-qbody">${bodyHtml}</td>
            ${qImage ? `<td class="rs-seacor-qimgcell"><img src="${escapeHtml(qImage)}" alt="Imagen pregunta ${num}" /></td>` : ""}
          </tr>
        </tbody>
      </table>
    `;
  }

  // ---- Tabla de participantes ----
  const partField = fields.find((f) => f.type === "participants");
  const partValue = partField ? (data[partField.id] ?? "") : "";
  const partRows = parseParticipants(partValue);
  const MIN_PARTICIPANT_ROWS = 8;
  let partRowsHtml = "";
  const shownRows = Math.max(partRows.length, MIN_PARTICIPANT_ROWS);
  for (let i = 0; i < shownRows; i++) {
    const row = partRows[i] ?? {};
    const nombre = getRowValue(row, ["Nombres y Apellidos", "Nombre y Apellido", "Nombre", "Nombre completo"]);
    const cedula = getRowValue(row, ["Cédula", "Cedula"]);
    const firma = getRowValue(row, ["Firma"]);
    const firmaImg = firma && firma.startsWith("data:image/")
      ? `<img src="${escapeHtml(firma)}" alt="Firma" style="max-height: 36px; max-width: 120px; object-fit: contain; display: block; margin: 0 auto;" />`
      : "&nbsp;";
    partRowsHtml += `
      <tr>
        <td>${escapeHtml(nombre) || "&nbsp;"}</td>
        <td>${escapeHtml(cedula) || "&nbsp;"}</td>
        <td>${firmaImg}</td>
      </tr>
    `;
  }

  return `
    <div class="rs-seacor-document">
      <table class="rs-seacor-table rs-seacor-header">
        <tbody>
          <tr>
            <th style="width: 38%;">RESPONSABLE DE LA ACTIVIDAD</th>
            <th style="width: 22%;">FIRMA</th>
            <th style="width: 18%;">FECHA</th>
            <th style="width: 22%;">CALIFICACIÓN:</th>
          </tr>
          <tr>
            <td>${escapeHtml(responsable)}</td>
            <td>${firmaCell}</td>
            <td>${fecha}</td>
            <td class="rs-seacor-calif">${escapeHtml(calificacionText)}</td>
          </tr>
        </tbody>
      </table>

      <p class="rs-seacor-instruction">Marque con una X las respuestas correctas</p>

      <div class="rs-seacor-questions">${questionsHtml}</div>

      <table class="rs-seacor-table rs-seacor-participants">
        <tbody>
          <tr>
            <td colspan="3" class="rs-seacor-part-title">PARTICIPANTES DE LA INDUCCIÓN Y/O REINDUCCIÓN</td>
          </tr>
          <tr>
            <th style="width: 55%;">NOMBRES Y APELLIDOS</th>
            <th style="width: 25%;">CÉDULA</th>
            <th style="width: 20%;">FIRMA</th>
          </tr>
          ${partRowsHtml}
        </tbody>
      </table>
      ${(templateHasAttendanceNote(template) ? buildAttendanceNoteHtml() : "")}
    </div>
  `;
}

// ============================================================
// Construcción modular del HTML (INSPECCIÓN DISPOSITIVOS DE EMERGENCIA)
// ============================================================

function detectIsEmergencia(template: DocumentTemplate): boolean {
  const name = (template.name || "").toLowerCase();
  if (/dispositivos\s+de\s+emergencia/i.test(name)) return true;
  if (/dispositiv.*emerg/i.test(name)) return true;
  const norm = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  // Buscar 4 topics-tables característicos
  const hasElementos = template.fields.some((f) =>
    f.type === "topics-table" && norm(f.label).includes("elementos a inspeccionar")
  );
  const hasBotiquin = template.fields.some((f) =>
    f.type === "topics-table" && norm(f.label).includes("verificacion de botiquin")
  );
  const hasUbicaciones = template.fields.some((f) =>
    f.type === "topics-table" && norm(f.label).includes("ubicaciones y señalizacion")
  );
  const hasEmergencia = template.fields.some((f) =>
    f.type === "topics-table" && norm(f.label).includes("señalizacion emergencia")
  );
  return hasElementos && hasBotiquin && hasUbicaciones && hasEmergencia;
}

function buildEmergenciaModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};
  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => predicate(normalizeText(f.label)));
  const findFieldByTypeAndLabel = (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ): TemplateField | undefined =>
    fields.find((f) => f.type === type && predicate(normalizeText(f.label)));
  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  // Módulo 1: Datos generales
  const fecha = formatDateForDocx(getValue(findField((l) => l === "fecha")));
  const area = getValue(findField((l) => l === "area"));
  const proceso = getValue(findField((l) => l.includes("proceso evaluado")));
  const empresa = getValue(findField((l) => l === "empresa"));
  const inspector = getValue(findField((l) => l === "inspector"));

  // Helper para renderizar una topics-table como tabla HTML
  function renderTopicsTable(labelMatch: string, opts: string[]): string {
    const field = findFieldByTypeAndLabel("topics-table", (l) => l.includes(labelMatch));
    if (!field) return "";
    const value = getValue(field);
    const topics = parseTopicsTableRows(value);
    let html = "";
    let n = 0;
    for (const topic of topics) {
      html += `<tr style="background-color: #d6e4f0; font-weight: bold;"><td colspan="${opts.length + 2}" style="text-transform: uppercase;">${escapeHtml(topic.tema) || "&nbsp;"}</td></tr>`;
      for (const aspect of topic.aspectos) {
        n++;
        const r = (aspect.revisado || "").toUpperCase();
        let marksHtml = "";
        for (const opt of opts) {
          marksHtml += `<td style="text-align: center; font-weight: bold;">${r === opt.toUpperCase() ? "X" : ""}</td>`;
        }
        html += `<tr><td style="text-align: center;">${n}</td><td>${escapeHtml(aspect.aspecto) || "&nbsp;"}</td>${marksHtml}<td>${escapeHtml(aspect.observaciones) || "&nbsp;"}</td></tr>`;
      }
    }
    const headerCells = `<th style="width: 4%;">N°</th><th style="width: 40%;">Ítem</th>` +
      opts.map((o) => `<th style="width: 8%;">${escapeHtml(o)}</th>`).join("") +
      `<th style="width: 20%;">Observaciones</th>`;
    return `<table class="rs-participants-table"><thead><tr>${headerCells}</tr></thead><tbody>${html}</tbody></table>`;
  }

  // Firmas
  const renderFirma = (firma: string) => {
    if (firma && firma.startsWith("data:image/")) {
      return `<img src="${escapeHtml(firma)}" alt="Firma" style="max-width: 100%; max-height: 80px; object-fit: contain; display: block; margin: 0 auto;" />`;
    }
    return '<span class="rs-empty">&nbsp;</span>';
  };
  const firmaResp = getValue(findField((l) => l === "responsable de la inspeccion"));
  const firmaPart = getValue(findField((l) => l === "participante de la inspeccion"));

  return `
    <div class="rs-acta-document">
      <h1 class="rs-main-title">INSPECCIÓN DE DISPOSITIVOS DE EMERGENCIA</h1>
      <h2 class="rs-section-title">1. Datos generales</h2>
      <table class="rs-data-table">
        <tbody>
          <tr>
            <td class="rs-label-cell"><strong>Fecha:</strong></td>
            <td class="rs-value-cell">${escapeHtml(fecha) || "&nbsp;"}</td>
            <td class="rs-label-cell"><strong>Área:</strong></td>
            <td class="rs-value-cell">${escapeHtml(area) || "&nbsp;"}</td>
          </tr>
          <tr>
            <td class="rs-label-cell"><strong>Proceso Evaluado:</strong></td>
            <td class="rs-value-cell">${escapeHtml(proceso) || "&nbsp;"}</td>
            <td class="rs-label-cell"><strong>Empresa:</strong></td>
            <td class="rs-value-cell">${escapeHtml(empresa) || "&nbsp;"}</td>
          </tr>
          <tr>
            <td class="rs-label-cell"><strong>Inspector:</strong></td>
            <td class="rs-value-cell" colspan="3">${escapeHtml(inspector) || "&nbsp;"}</td>
          </tr>
        </tbody>
      </table>
      <h2 class="rs-section-title">2. ELEMENTOS A INSPECCIONAR</h2>
      ${renderTopicsTable("elementos a inspeccionar", ["E", "S", "N/A"])}
      <h2 class="rs-section-title">3. VERIFICACIÓN DE BOTIQUÍN TIPO A</h2>
      ${renderTopicsTable("verificacion de botiquin", ["Bueno", "Malo"])}
      <h2 class="rs-section-title">4. UBICACIONES Y SEÑALIZACIONES</h2>
      ${renderTopicsTable("ubicaciones y señalizacion", ["Sí", "No", "N/A"])}
      <h2 class="rs-section-title">5. SEÑALIZACIÓN EMERGENCIA</h2>
      ${renderTopicsTable("señalizacion emergencia", ["Sí", "No"])}
      <table class="rs-data-table">
        <tbody>
          <tr>
            <td class="rs-label-cell" style="width: 50%;"><strong>Responsable de la Inspección</strong></td>
            <td class="rs-label-cell" style="width: 50%;"><strong>Participante de la Inspección</strong></td>
          </tr>
          <tr>
            <td style="text-align: center; min-height: 80px;">${renderFirma(firmaResp)}</td>
            <td style="text-align: center; min-height: 80px;">${renderFirma(firmaPart)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
}

// ============================================================
// Construcción modular del HTML (INSPECCIÓN DE EPP)
// ============================================================

function detectIsEpp(template: DocumentTemplate): boolean {
  const name = (template.name || "").toLowerCase();
  if (/inspeccion.*epp/i.test(name)) return true;
  if (/epp/i.test(name)) return true;
  const norm = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const hasEppTable = template.fields.some((f) =>
    f.type === "epp-inspection-table"
  );
  const hasInspectores = template.fields.some((f) =>
    f.type === "participants" && norm(f.label) === "inspectores"
  );
  return hasEppTable && hasInspectores;
}

function buildEppModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};
  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => predicate(normalizeText(f.label)));
  const findFieldByTypeAndLabel = (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ): TemplateField | undefined =>
    fields.find((f) => f.type === type && predicate(normalizeText(f.label)));
  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  const fecha = formatDateForDocx(getValue(findField((l) => l === "fecha")));
  const sede = getValue(findField((l) => l === "sede"));
  const responsable = getValue(findField((l) => l.includes("responsable de la inspeccion")));
  const area = getValue(findField((l) => l.includes("area evaluada")));

  // ELEMENTOS A INSPECCIONAR (epp-inspection-table)
  const eppField = findFieldByTypeAndLabel("epp-inspection-table", (l) => l.includes("elementos a inspeccionar"));
  const eppValue = getValue(eppField);
  const eppCategories = eppField?.eppCategories ?? [];
  let eppWorkers: any[] = [];
  try {
    eppWorkers = JSON.parse(eppValue || "[]");
    if (!Array.isArray(eppWorkers)) eppWorkers = [];
  } catch { eppWorkers = []; }

  const hallazgos = getValue(findField((l) => l.includes("hallazgos encontrados")));
  const socializacion = getValue(findField((l) => l === "socializacion"));

  // Inspectores
  const inspField = findFieldByTypeAndLabel("participants", (l) => l === "inspectores");
  const inspValue = getValue(inspField);
  const inspRows = parseParticipants(inspValue);

  // Construir tabla de trabajadores
  let eppRowsHtml = "";
  if (eppWorkers.length === 0) {
    eppRowsHtml = `<tr><td colspan="${4 + eppCategories.length}" style="text-align: center;">Sin trabajadores</td></tr>`;
  } else {
    for (let i = 0; i < eppWorkers.length; i++) {
      const w = eppWorkers[i];
      const elementos = w.elementos || {};
      let elemCells = eppCategories.map((cat: string) => `<td>${escapeHtml(elementos[cat] ?? "") || "&nbsp;"}</td>`).join("");
      eppRowsHtml += `
        <tr>
          <td style="text-align: center;">${i + 1}</td>
          <td>${escapeHtml(w.nombre ?? "") || "&nbsp;"}</td>
          <td>${escapeHtml(w.cedula ?? "") || "&nbsp;"}</td>
          <td>${escapeHtml(w.cargo ?? "") || "&nbsp;"}</td>
          ${elemCells}
          <td>${escapeHtml(w.observaciones ?? "") || "&nbsp;"}</td>
        </tr>
      `;
    }
  }

  // Cabecera de la tabla EPP
  const eppHeaderCells = `
    <th style="width: 4%;">N°</th>
    <th style="width: 12%;">Nombre del Trabajador</th>
    <th style="width: 8%;">Cédula</th>
    <th style="width: 10%;">Cargo</th>
    ${eppCategories.map((cat: string) => {
      const ci = cat.indexOf(":");
      const categoria = ci >= 0 ? cat.slice(0, ci).trim() : cat;
      const item = ci >= 0 ? cat.slice(ci + 1).trim() : "";
      return `<th style="width: auto;"><div>${escapeHtml(categoria)}</div><div style="font-weight: normal; font-size: 8pt;">${escapeHtml(item)}</div></th>`;
    }).join("")}
    <th style="width: 12%;">Observaciones</th>
  `;

  // Inspectores rows
  let inspRowsHtml = "";
  if (inspRows.length === 0) {
    for (let i = 0; i < 3; i++) {
      inspRowsHtml += `<tr><td>${i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  } else {
    for (let i = 0; i < inspRows.length; i++) {
      const row = inspRows[i];
      const nombre = getRowValue(row, ["Nombre", "Nombres y Apellidos"]);
      const cargo = getRowValue(row, ["Cargo"]);
      const firma = getRowValue(row, ["Firma"]);
      inspRowsHtml += `
        <tr>
          <td>${i + 1}</td>
          <td>${escapeHtml(nombre) || "&nbsp;"}</td>
          <td>${escapeHtml(cargo) || "&nbsp;"}</td>
          <td>${firma ? renderSignatureCell(firma) : "&nbsp;"}</td>
        </tr>
      `;
    }
    const remaining = Math.max(0, 3 - inspRows.length);
    for (let i = 0; i < remaining; i++) {
      inspRowsHtml += `<tr><td>${inspRows.length + i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  }

  return `
    <div class="rs-acta-document">
      <h1 class="rs-main-title">INSPECCIÓN DE ELEMENTOS DE PROTECCIÓN PERSONAL</h1>
      <h2 class="rs-section-title">1. Datos generales</h2>
      <table class="rs-data-table">
        <tbody>
          <tr>
            <td class="rs-label-cell"><strong>Fecha:</strong></td>
            <td class="rs-value-cell">${escapeHtml(fecha) || "&nbsp;"}</td>
            <td class="rs-label-cell"><strong>Sede:</strong></td>
            <td class="rs-value-cell">${escapeHtml(sede) || "&nbsp;"}</td>
          </tr>
          <tr>
            <td class="rs-label-cell"><strong>Responsable:</strong></td>
            <td class="rs-value-cell">${escapeHtml(responsable) || "&nbsp;"}</td>
            <td class="rs-label-cell"><strong>Área Evaluada:</strong></td>
            <td class="rs-value-cell">${escapeHtml(area) || "&nbsp;"}</td>
          </tr>
        </tbody>
      </table>
      <h2 class="rs-section-title">2. ELEMENTOS A INSPECCIONAR</h2>
      <table class="rs-participants-table">
        <thead>
          <tr>${eppHeaderCells}</tr>
        </thead>
        <tbody>${eppRowsHtml}</tbody>
      </table>
      <h2 class="rs-section-title">Hallazgos Encontrados / Recomendaciones</h2>
      <div class="rs-notepad-content">${renderMultilineText(hallazgos)}</div>
      <h2 class="rs-section-title">Socialización</h2>
      <div class="rs-notepad-content">${renderMultilineText(socializacion)}</div>
      <h2 class="rs-section-title">Inspectores</h2>
      <table class="rs-participants-table">
        <thead>
          <tr>
            <th style="width: 5%;">N°</th>
            <th style="width: 30%;">Nombre</th>
            <th style="width: 25%;">Cargo</th>
            <th style="width: 40%;">Firma</th>
          </tr>
        </thead>
        <tbody>${inspRowsHtml}</tbody>
      </table>
    </div>
  `;
}

// ============================================================
// Construcción modular del HTML (ENCUESTA DE PELIGRO)
// ============================================================

function detectIsPeligro(template: DocumentTemplate): boolean {
  const name = (template.name || "").toLowerCase();
  if (/peligro/i.test(name)) return true;
  const norm = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const hasIdentificacion = template.fields.some((f) =>
    f.type === "topics-table" && norm(f.label).includes("identificacion de peligros")
  );
  const hasResponsable = template.fields.some((f) =>
    norm(f.label) === "responsable de la encuesta"
  );
  return hasIdentificacion && hasResponsable;
}

function buildPeligroModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};
  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => predicate(normalizeText(f.label)));
  const findFieldByTypeAndLabel = (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ): TemplateField | undefined =>
    fields.find((f) => f.type === type && predicate(normalizeText(f.label)));
  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  const fecha = formatDateForDocx(getValue(findField((l) => l === "fecha")));
  const area = getValue(findField((l) => l === "area"));
  const proceso = getValue(findField((l) => l === "proceso"));
  const nombreColaborador = getValue(findField((l) => l === "nombre colaborador"));
  const cargo = getValue(findField((l) => l === "cargo"));

  const peliField = findFieldByTypeAndLabel("topics-table", (l) => l.includes("identificacion de peligros"));
  const peliValue = getValue(peliField);
  const peliTopics = parseTopicsTableRows(peliValue);

  const otrosPeligros = getValue(findField((l) => l.includes("otros peligros")));
  const firmaResponsable = getValue(findField((l) => l === "responsable de la encuesta"));
  const firmaParticipante = getValue(findField((l) => l === "participante de la inspeccion"));

  let peliRowsHtml = "";
  let n = 0;
  for (const topic of peliTopics) {
    peliRowsHtml += `
      <tr style="background-color: #d6e4f0; font-weight: bold;">
        <td colspan="3" style="text-transform: uppercase;">${escapeHtml(topic.tema) || "&nbsp;"}</td>
      </tr>
    `;
    for (const aspect of topic.aspectos) {
      n++;
      const r = (aspect.revisado || "").toUpperCase();
      const siMark = r === "SI" ? "X" : "";
      const noMark = r === "NO" ? "X" : "";
      peliRowsHtml += `
        <tr>
          <td style="text-align: center;">${n}</td>
          <td>${escapeHtml(aspect.aspecto) || "&nbsp;"}</td>
          <td style="text-align: center;">
            <table style="width: 100%; border: none;">
              <tr style="border: none;">
                <td style="border: none; text-align: center;">${siMark}</td>
                <td style="border: none; text-align: center;">${noMark}</td>
              </tr>
            </table>
          </td>
        </tr>
      `;
    }
  }

  const renderFirma = (firma: string) => {
    if (firma && firma.startsWith("data:image/")) {
      return `<img src="${escapeHtml(firma)}" alt="Firma" style="max-width: 100%; max-height: 80px; object-fit: contain; display: block; margin: 0 auto;" />`;
    }
    return '<span class="rs-empty">&nbsp;</span>';
  };

  return `
    <div class="rs-acta-document">
      <h1 class="rs-main-title">ENCUESTA PARA LA IDENTIFICACIÓN DE PELIGROS Y/O RIESGOS</h1>
      <h2 class="rs-section-title">1. Datos generales</h2>
      <table class="rs-data-table">
        <tbody>
          <tr>
            <td class="rs-label-cell"><strong>Fecha:</strong></td>
            <td class="rs-value-cell">${escapeHtml(fecha) || "&nbsp;"}</td>
            <td class="rs-label-cell"><strong>Área:</strong></td>
            <td class="rs-value-cell">${escapeHtml(area) || "&nbsp;"}</td>
          </tr>
          <tr>
            <td class="rs-label-cell"><strong>Proceso:</strong></td>
            <td class="rs-value-cell">${escapeHtml(proceso) || "&nbsp;"}</td>
            <td class="rs-label-cell"><strong>Cargo:</strong></td>
            <td class="rs-value-cell">${escapeHtml(cargo) || "&nbsp;"}</td>
          </tr>
          <tr>
            <td class="rs-label-cell"><strong>Nombre colaborador:</strong></td>
            <td class="rs-value-cell" colspan="3">${escapeHtml(nombreColaborador) || "&nbsp;"}</td>
          </tr>
        </tbody>
      </table>
      <h2 class="rs-section-title">2. IDENTIFICACIÓN DE PELIGROS Y/O RIESGOS</h2>
      <p style="font-size: 10pt; margin: 0 0 8pt 0; font-style: italic;">Marque en la casilla que dice SI con una X si el peligro está presente en sus funciones, caso contrario marque NO.</p>
      <table class="rs-participants-table">
        <thead>
          <tr>
            <th style="width: 4%;">N°</th>
            <th style="width: 76%;">Tipo de Peligro y/o Riesgo</th>
            <th style="width: 20%;">Estado (SI / NO)</th>
          </tr>
        </thead>
        <tbody>${peliRowsHtml}</tbody>
      </table>
      <h2 class="rs-section-title">Otros Peligros / Observaciones</h2>
      <div class="rs-notepad-content">${renderMultilineText(otrosPeligros)}</div>
      <table class="rs-data-table">
        <tbody>
          <tr>
            <td class="rs-label-cell" style="width: 50%;"><strong>Responsable de la encuesta</strong></td>
            <td class="rs-label-cell" style="width: 50%;"><strong>Participante de la inspección</strong></td>
          </tr>
          <tr>
            <td style="text-align: center; min-height: 80px;">${renderFirma(firmaResponsable)}</td>
            <td style="text-align: center; min-height: 80px;">${renderFirma(firmaParticipante)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
}

// ============================================================
// Construcción modular del HTML (INSPECCIONES DE SEGURIDAD)
// ============================================================

function detectIsSeguridad(template: DocumentTemplate): boolean {
  const name = (template.name || "").toLowerCase();
  if (/seguridad/i.test(name)) return true;
  const norm = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const hasInfraestructura = template.fields.some((f) =>
    f.type === "topics-table" && norm(f.label).includes("infraestructura")
  );
  const hasVigia = template.fields.some((f) =>
    norm(f.label).includes("representante del vigia")
  );
  return hasInfraestructura && hasVigia;
}

function buildSeguridadModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};
  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => predicate(normalizeText(f.label)));
  const findFieldByTypeAndLabel = (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ): TemplateField | undefined =>
    fields.find((f) => f.type === type && predicate(normalizeText(f.label)));
  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  const nombre = getValue(findField((l) => l.includes("nombre de las personas")));
  const fecha = formatDateForDocx(getValue(findField((l) => l.includes("fecha de realizacion"))));

  const infraField = findFieldByTypeAndLabel("topics-table", (l) => l.includes("infraestructura"));
  const infraValue = getValue(infraField);
  const infraTopics = parseTopicsTableRows(infraValue);

  const observaciones = getValue(findField((l) => l.includes("observaciones generales")));
  const firmaVigia = getValue(findField((l) => l.includes("representante del vigia")));
  const firmaResponsable = getValue(findField((l) => l === "responsable de la inspeccion"));

  let infraRowsHtml = "";
  let n = 0;
  for (const topic of infraTopics) {
    infraRowsHtml += `
      <tr style="background-color: #d6e4f0; font-weight: bold;">
        <td colspan="4" style="text-transform: uppercase;">${escapeHtml(topic.tema) || "&nbsp;"}</td>
      </tr>
    `;
    for (const aspect of topic.aspectos) {
      n++;
      const r = (aspect.revisado || "").toUpperCase();
      const conformeMark = r === "CONFORME" ? "X" : "";
      const noConformeMark = r === "NO CONFORME" ? "X" : "";
      const naMark = r === "N/A" ? "X" : "";
      infraRowsHtml += `
        <tr>
          <td style="text-align: center;">${n}</td>
          <td>${escapeHtml(aspect.aspecto) || "&nbsp;"}</td>
          <td style="text-align: center;">
            <table style="width: 100%; border: none;">
              <tr style="border: none;">
                <td style="border: none; text-align: center;">${conformeMark}</td>
                <td style="border: none; text-align: center;">${noConformeMark}</td>
                <td style="border: none; text-align: center;">${naMark}</td>
              </tr>
            </table>
          </td>
          <td>${escapeHtml(aspect.observaciones) || "&nbsp;"}</td>
        </tr>
      `;
    }
  }

  const renderFirma = (firma: string) => {
    if (firma && firma.startsWith("data:image/")) {
      return `<img src="${escapeHtml(firma)}" alt="Firma" style="max-width: 100%; max-height: 80px; object-fit: contain; display: block; margin: 0 auto;" />`;
    }
    return '<span class="rs-empty">&nbsp;</span>';
  };

  return `
    <div class="rs-acta-document">
      <h1 class="rs-main-title">INSPECCIÓN DE LAS INSTALACIONES FÍSICAS, SEGURIDAD INDUSTRIAL Y MEDIOAMBIENTALES</h1>
      <h2 class="rs-section-title">1. Datos generales</h2>
      <table class="rs-data-table">
        <tbody>
          <tr>
            <td class="rs-label-cell"><strong>Nombre de las personas que realizan la inspección:</strong></td>
            <td class="rs-value-cell">${escapeHtml(nombre) || "&nbsp;"}</td>
            <td class="rs-label-cell"><strong>Fecha:</strong></td>
            <td class="rs-value-cell">${escapeHtml(fecha) || "&nbsp;"}</td>
          </tr>
        </tbody>
      </table>
      <h2 class="rs-section-title">2. INFRAESTRUCTURA DE LA ORGANIZACIÓN</h2>
      <table class="rs-participants-table">
        <thead>
          <tr>
            <th style="width: 4%;">N°</th>
            <th style="width: 50%;">Item</th>
            <th style="width: 20%;">Estado (CONFORME / NO CONFORME / N/A)</th>
            <th style="width: 26%;">Observaciones</th>
          </tr>
        </thead>
        <tbody>${infraRowsHtml}</tbody>
      </table>
      <h2 class="rs-section-title">Observaciones Generales</h2>
      <div class="rs-notepad-content">${renderMultilineText(observaciones)}</div>
      <table class="rs-data-table">
        <tbody>
          <tr>
            <td class="rs-label-cell" style="width: 50%;"><strong>Representante del Vigía SST y/o Empresa</strong></td>
            <td class="rs-label-cell" style="width: 50%;"><strong>Responsable de la inspección</strong></td>
          </tr>
          <tr>
            <td style="text-align: center; min-height: 80px;">${renderFirma(firmaVigia)}</td>
            <td style="text-align: center; min-height: 80px;">${renderFirma(firmaResponsable)}</td>
          </tr>
        </tbody>
      </table>
      ${(templateHasAttendanceNote(template) ? buildAttendanceNoteHtml() : "")}
    </div>
  `;
}

// ============================================================
// Construcción modular del HTML (INSPECCIÓN DE HERRAMIENTAS MANUALES)
// ============================================================

function detectIsHerramientas(template: DocumentTemplate): boolean {
  const name = (template.name || "").toLowerCase();
  if (/herramientas/i.test(name)) return true;
  const norm = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const hasHerramienta = template.fields.some((f) =>
    f.type === "topics-table" && norm(f.label).includes("herramienta a revisar")
  );
  const hasNota = template.fields.some((f) =>
    norm(f.label).includes("nota importante")
  );
  return hasHerramienta && hasNota;
}

function buildHerramientasModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};
  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => predicate(normalizeText(f.label)));
  const findFieldByTypeAndLabel = (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ): TemplateField | undefined =>
    fields.find((f) => f.type === type && predicate(normalizeText(f.label)));
  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  // Módulo 1: Datos generales
  const ubicacion = getValue(findField((l) => l.includes("ubicacion o area")));
  const responsable = getValue(findField((l) => l.includes("responsable de la inspeccion")));
  const fecha = formatDateForDocx(getValue(findField((l) => l === "fecha")));
  const hora = getValue(findField((l) => l === "hora"));
  const grupo = getValue(findField((l) => l.includes("grupo de trabajo")));

  // Módulo 2: HERRAMIENTA A REVISAR (topics-table)
  const herrField = findFieldByTypeAndLabel("topics-table", (l) => l.includes("herramienta a revisar"));
  const herrValue = getValue(herrField);
  const herrTopics = parseTopicsTableRows(herrValue);

  // Sección daños
  const puntoCritico = getValue(findField((l) => l.includes("punto critico")));
  const observacion = getValue(findField((l) => l === "observacion"));
  const firma1 = getValue(findField((l) => l.includes("firma de quien realiza")));
  const firma2 = getValue(findField((l) => l.includes("firma o nombre del trabajador")));

  // Nota importante
  const nota = getValue(findField((l) => l.includes("nota importante")));

  // Construir tabla de herramientas
  let herrRowsHtml = "";
  let n = 0;
  for (const topic of herrTopics) {
    for (const aspect of topic.aspectos) {
      n++;
      const imgHtml = aspect.imagen
        ? `<img src="${escapeHtml(aspect.imagen)}" alt="${escapeHtml(aspect.aspecto)}" style="width: 56px; height: 56px; object-fit: contain;" />`
        : "";
      const dias = aspect.dia || "";
      herrRowsHtml += `
        <tr>
          <td style="text-align: center;">${n}</td>
          <td>${escapeHtml(aspect.aspecto) || "&nbsp;"}</td>
          <td style="text-align: center;">${imgHtml}</td>
          <td style="text-align: center;">${(aspect.revisado || "").toUpperCase() === "BUENO" ? "X" : ""}</td>
          <td style="text-align: center;">${(aspect.revisado || "").toUpperCase() === "MALO" ? "X" : ""}</td>
          <td style="text-align: center;">${(aspect.revisado || "").toUpperCase() === "N/A" ? "X" : ""}</td>
          <td>${escapeHtml(dias) || "&nbsp;"}</td>
          <td>${escapeHtml(aspect.observaciones) || "&nbsp;"}</td>
        </tr>
      `;
    }
  }

  // Render firmas
  const renderFirma = (firma: string) => {
    if (firma && firma.startsWith("data:image/")) {
      return `<img src="${escapeHtml(firma)}" alt="Firma" style="max-width: 100%; max-height: 80px; object-fit: contain; display: block; margin: 0 auto;" />`;
    }
    return '<span class="rs-empty">&nbsp;</span>';
  };

  return `
    <div class="rs-acta-document">
      <h1 class="rs-main-title">INSPECCIÓN DE HERRAMIENTAS MANUALES</h1>
      <h2 class="rs-section-title">1. Datos generales</h2>
      <table class="rs-data-table">
        <tbody>
          <tr>
            <td class="rs-label-cell"><strong>Ubicación o Área:</strong></td>
            <td class="rs-value-cell">${escapeHtml(ubicacion) || "&nbsp;"}</td>
            <td class="rs-label-cell"><strong>Responsable:</strong></td>
            <td class="rs-value-cell">${escapeHtml(responsable) || "&nbsp;"}</td>
          </tr>
          <tr>
            <td class="rs-label-cell"><strong>Fecha:</strong></td>
            <td class="rs-value-cell">${escapeHtml(fecha) || "&nbsp;"}</td>
            <td class="rs-label-cell"><strong>Hora:</strong></td>
            <td class="rs-value-cell">${escapeHtml(hora) || "&nbsp;"}</td>
          </tr>
          <tr>
            <td class="rs-label-cell"><strong>Grupo de Trabajo:</strong></td>
            <td class="rs-value-cell" colspan="3">${escapeHtml(grupo) || "&nbsp;"}</td>
          </tr>
        </tbody>
      </table>
      <h2 class="rs-section-title">2. HERRAMIENTA A REVISAR</h2>
      <p style="font-size: 10pt; margin: 0 0 8pt 0; font-style: italic;">Calificación: BUENO (B), MALO (M), NO APLICA (NA)</p>
      <table class="rs-participants-table">
        <thead>
          <tr>
            <th style="width: 4%;">N°</th>
            <th style="width: 22%;">Herramienta</th>
            <th style="width: 10%;">Imagen</th>
            <th style="width: 7%;">B</th>
            <th style="width: 7%;">M</th>
            <th style="width: 7%;">NA</th>
            <th style="width: 15%;">Días</th>
            <th style="width: 28%;">Observaciones</th>
          </tr>
        </thead>
        <tbody>${herrRowsHtml}</tbody>
      </table>
      <h2 class="rs-section-title">EN CASO DE PRESENTARSE DAÑOS EN LA HERRAMIENTA</h2>
      <table class="rs-data-table">
        <tbody>
          <tr>
            <td class="rs-label-cell"><strong>* Punto crítico que inhabilita la herramienta para operar:</strong></td>
            <td class="rs-value-cell">${escapeHtml(puntoCritico) || "&nbsp;"}</td>
          </tr>
          <tr>
            <td class="rs-label-cell"><strong>Observación:</strong></td>
            <td class="rs-value-cell">${escapeHtml(observacion) || "&nbsp;"}</td>
          </tr>
          <tr>
            <td class="rs-label-cell"><strong>Firma de quien realiza la inspección:</strong></td>
            <td class="rs-value-cell">${renderFirma(firma1)}</td>
          </tr>
          <tr>
            <td class="rs-label-cell"><strong>Firma o nombre del trabajador:</strong></td>
            <td class="rs-value-cell">${renderFirma(firma2)}</td>
          </tr>
        </tbody>
      </table>
      <h2 class="rs-section-title">NOTA IMPORTANTE</h2>
      <div class="rs-notepad-content">${renderMultilineText(nota)}</div>
    </div>
  `;
}

// ============================================================
// Construcción modular del HTML (INSPECCIÓN EQUIPOS DE ALTURA)
// ============================================================

/**
 * Detecta si el documento es "INSPECCIÓN EQUIPOS DE ALTURA".
 *
 * Se basa en:
 *   - El nombre del template (busca "altura" o "equipos.*altura").
 *   - La presencia de campo topics-table "Situación o Condición" + campo
 *     participants "Inspectores" con columna "Cédula".
 */
function detectIsAltura(template: DocumentTemplate): boolean {
  // 1. Buscar en el nombre del template
  const name = (template.name || "").toLowerCase();
  if (/altura/i.test(name)) return true;
  if (/equipos.*altura/i.test(name)) return true;

  // 2. Buscar campos característicos: topics-table "Situación o Condición"
  //    + participants "Inspectores" con columna "Cédula".
  const norm = (s: string) =>
    s.toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const hasSituacion = template.fields.some((f) =>
    f.type === "topics-table" && norm(f.label).includes("situacion o condicion")
  );
  const hasInspectoresWithCedula = template.fields.some((f) => {
    if (f.type !== "participants") return false;
    if (norm(f.label) !== "inspectores") return false;
    const cols = (f.columns ?? []).map(norm);
    return cols.includes("cedula");
  });
  return hasSituacion && hasInspectoresWithCedula;
}

/**
 * Construye el HTML completo de "INSPECCIÓN EQUIPOS DE ALTURA",
 * módulo por módulo, conservando la estructura del XLSX original:
 *   Módulo 1: 1. Datos generales (Fecha, Lugar, Área de trabajo)
 *   Módulo 2: 2. SITUACIÓN O CONDICIÓN A INSPECCIONAR (topics-table
 *              con 9 categorías y ~60 ítems, SI/NO/PARCIAL/N/A)
 *   Módulo 3: 3. Observaciones (textarea)
 *   Módulo 4: 4. INSPECTORES (participants con NOMBRE/CÉDULA/CARGO/FIRMA)
 *
 * Devuelve un string con el HTML listo para renderizar a PDF.
 */
function buildAlturaModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};

  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => predicate(normalizeText(f.label)));

  const findFieldByTypeAndLabel = (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ): TemplateField | undefined =>
    fields.find((f) => f.type === type && predicate(normalizeText(f.label)));

  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  const modulo1 = buildAlturaModule1DatosGenerales(findField, getValue);
  const modulo2 = buildAlturaModule2Situacion(findFieldByTypeAndLabel, getValue);
  const modulo3 = buildAlturaModule3Observaciones(findField, getValue);
  const modulo4 = buildAlturaModule4Inspectores(findFieldByTypeAndLabel, getValue);

  return `
    <div class="rs-acta-document">
      <h1 class="rs-main-title">INSPECCIÓN EQUIPOS DE ALTURA</h1>
      ${modulo1}
      ${modulo2}
      ${modulo3}
      ${modulo4}
    </div>
  `;
}

// Módulo 1: Datos generales
function buildAlturaModule1DatosGenerales(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const fecha = formatDateForDocx(getValue(findField((l) => l.includes("fecha de realizacion"))));
  const lugar = getValue(findField((l) => l.includes("lugar de la inspeccion")));
  const area = getValue(findField((l) => l.includes("area de trabajo")));

  return `
    <h2 class="rs-section-title">1. Datos generales</h2>
    <table class="rs-data-table">
      <tbody>
        <tr>
          <td class="rs-label-cell"><strong>Fecha de realización:</strong></td>
          <td class="rs-value-cell">${escapeHtml(fecha) || "&nbsp;"}</td>
          <td class="rs-label-cell"><strong>Lugar de la inspección:</strong></td>
          <td class="rs-value-cell">${escapeHtml(lugar) || "&nbsp;"}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Área de trabajo:</strong></td>
          <td class="rs-value-cell" colspan="3">${escapeHtml(area) || "&nbsp;"}</td>
        </tr>
      </tbody>
    </table>
  `;
}

// Módulo 2: SITUACIÓN O CONDICIÓN A INSPECCIONAR (topics-table con SI/NO/PARCIAL/N/A)
function buildAlturaModule2Situacion(
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const field = findFieldByTypeAndLabel("topics-table", (l) => l.includes("situacion o condicion"));
  const value = getValue(field);
  const topics = parseTopicsTableRows(value);

  // Cabecera: N° + Situación + SI + NO + PARCIAL + N/A + Observaciones.
  const headerCells = `
    <th style="width: 4%;">N°</th>
    <th style="width: 40%;">Situación o Condición a Inspeccionar</th>
    <th style="width: 6%;">SI</th>
    <th style="width: 6%;">NO</th>
    <th style="width: 8%;">PARCIAL</th>
    <th style="width: 6%;">N/A</th>
    <th style="width: 30%;">Observaciones</th>
  `;

  let rowsHtml = "";
  let n = 0;
  if (topics.length === 0) {
    rowsHtml = `<tr><td colspan="7" style="text-align: center;">Sin situaciones a inspeccionar</td></tr>`;
  } else {
    for (const topic of topics) {
      // Fila cabecera del Tema (categoría).
      rowsHtml += `
        <tr style="background-color: #d6e4f0; font-weight: bold;">
          <td colspan="7" style="text-transform: uppercase;">${escapeHtml(topic.tema) || "&nbsp;"}</td>
        </tr>
      `;
      for (const aspect of topic.aspectos) {
        n++;
        const revisado = (aspect.revisado || "").toUpperCase();
        const siMark = revisado === "SI" ? "X" : "";
        const noMark = revisado === "NO" ? "X" : "";
        const parcialMark = revisado === "PARCIAL" ? "X" : "";
        const naMark = revisado === "N/A" ? "X" : "";
        rowsHtml += `
          <tr>
            <td>${n}</td>
            <td>${escapeHtml(aspect.aspecto) || "&nbsp;"}</td>
            <td style="text-align: center; font-weight: bold;">${siMark}</td>
            <td style="text-align: center; font-weight: bold;">${noMark}</td>
            <td style="text-align: center; font-weight: bold;">${parcialMark}</td>
            <td style="text-align: center; font-weight: bold;">${naMark}</td>
            <td>${escapeHtml(aspect.observaciones) || "&nbsp;"}</td>
          </tr>
        `;
      }
    }
  }

  return `
    <h2 class="rs-section-title">2. SITUACIÓN O CONDICIÓN A INSPECCIONAR</h2>
    <p style="font-size: 10pt; margin: 0 0 8pt 0; font-style: italic;">SI: Cumple totalmente | NO: No cumple | PARCIAL: Cumple en parte | N/A: No aplica</p>
    <table class="rs-participants-table">
      <thead>
        <tr>${headerCells}</tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

// Módulo 3: Observaciones
function buildAlturaModule3Observaciones(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const obsField = findField((l) => l === "observaciones");
  const value = getValue(obsField);
  return `
    <h2 class="rs-section-title">3. Observaciones</h2>
    <div class="rs-notepad-content">
      ${renderMultilineText(value)}
    </div>
  `;
}

// Módulo 4: INSPECTORES (participants con NOMBRE/CÉDULA/CARGO/FIRMA)
function buildAlturaModule4Inspectores(
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const participantesField = findFieldByTypeAndLabel("participants", (l) => l === "inspectores");
  const value = getValue(participantesField);
  const rows = parseParticipants(value);

  // Cabecera: N° + Nombre + Cédula + Cargo + Firma.
  const headerCells = `
    <th style="width: 5%;">N°</th>
    <th style="width: 28%;">Nombre</th>
    <th style="width: 17%;">Cédula</th>
    <th style="width: 22%;">Cargo</th>
    <th style="width: 28%;">Firma</th>
  `;

  let rowsHtml = "";
  if (rows.length === 0) {
    // Mostrar al menos 2 filas vacías (Coordinador + Responsable).
    for (let i = 0; i < 2; i++) {
      rowsHtml += `<tr><td>${i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  } else {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const nombre = getRowValue(row, ["Nombre", "Nombres y Apellidos", "Nombre Completo"]);
      const cedula = getRowValue(row, ["Cédula", "Cedula", "N° Cédula", "No. Cédula"]);
      const cargo = getRowValue(row, ["Cargo"]);
      const firma = getRowValue(row, ["Firma"]);
      rowsHtml += `
        <tr>
          <td>${i + 1}</td>
          <td>${escapeHtml(nombre) || "&nbsp;"}</td>
          <td>${escapeHtml(cedula) || "&nbsp;"}</td>
          <td>${escapeHtml(cargo) || "&nbsp;"}</td>
          <td>${firma ? renderSignatureCell(firma) : "&nbsp;"}</td>
        </tr>
      `;
    }
    // Asegurar al menos 2 filas.
    const remaining = Math.max(0, 2 - rows.length);
    for (let i = 0; i < remaining; i++) {
      rowsHtml += `<tr><td>${rows.length + i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  }

  return `
    <h2 class="rs-section-title">4. INSPECTORES</h2>
    <table class="rs-participants-table">
      <thead>
        <tr>${headerCells}</tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

// ============================================================
// Construcción modular del HTML (INSPECCIONES EN CAMPO)
// ============================================================

/**
 * Detecta si el documento es "INSPECCIONES EN CAMPO".
 *
 * Se basa en:
 *   - El nombre del template (busca "campo" o "inspeccion.*campo").
 *   - La presencia de campo topics-table "Situación o Condición" + campo
 *     participants "Inspectores".
 */
function detectIsCampo(template: DocumentTemplate): boolean {
  // 1. Buscar en el nombre del template
  const name = (template.name || "").toLowerCase();
  if (/inspeccion.*campo/i.test(name)) return true;
  if (/campo/i.test(name)) return true;

  // 2. Buscar campos característicos: topics-table "Situación o Condición"
  //    + participants "Inspectores".
  const norm = (s: string) =>
    s.toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const hasSituacion = template.fields.some((f) =>
    f.type === "topics-table" && norm(f.label).includes("situacion o condicion")
  );
  const hasInspectores = template.fields.some((f) =>
    f.type === "participants" && norm(f.label) === "inspectores"
  );
  return hasSituacion && hasInspectores;
}

/**
 * Construye el HTML completo de "INSPECCIONES EN CAMPO",
 * módulo por módulo, conservando la estructura del XLSX original:
 *   Módulo 1: 1. Datos generales (Fecha, Lugar, Área de trabajo)
 *   Módulo 2: 2. SITUACIÓN O CONDICIÓN A INSPECCIONAR (topics-table
 *              con 7 categorías y ~24 ítems, SI/NO/PARCIAL/N/A)
 *   Módulo 3: 3. Observaciones (textarea)
 *   Módulo 4: 4. INSPECTORES (participants con NOMBRE/CARGO/FIRMA)
 *
 * Devuelve un string con el HTML listo para renderizar a PDF.
 */
function buildCampoModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};

  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => predicate(normalizeText(f.label)));

  const findFieldByTypeAndLabel = (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ): TemplateField | undefined =>
    fields.find((f) => f.type === type && predicate(normalizeText(f.label)));

  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  const modulo1 = buildCampoModule1DatosGenerales(findField, getValue);
  const modulo2 = buildCampoModule2Situacion(findFieldByTypeAndLabel, getValue);
  const modulo3 = buildCampoModule3Observaciones(findField, getValue);
  const modulo4 = buildCampoModule4Inspectores(findFieldByTypeAndLabel, getValue);

  return `
    <div class="rs-acta-document">
      <h1 class="rs-main-title">INSPECCIÓN EN CAMPO</h1>
      ${modulo1}
      ${modulo2}
      ${modulo3}
      ${modulo4}
    </div>
  `;
}

// Módulo 1: Datos generales
function buildCampoModule1DatosGenerales(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const fecha = formatDateForDocx(getValue(findField((l) => l.includes("fecha de realizacion"))));
  const lugar = getValue(findField((l) => l.includes("lugar de la inspeccion")));
  const area = getValue(findField((l) => l.includes("area de trabajo")));

  return `
    <h2 class="rs-section-title">1. Datos generales</h2>
    <table class="rs-data-table">
      <tbody>
        <tr>
          <td class="rs-label-cell"><strong>Fecha de realización:</strong></td>
          <td class="rs-value-cell">${escapeHtml(fecha) || "&nbsp;"}</td>
          <td class="rs-label-cell"><strong>Lugar de la inspección:</strong></td>
          <td class="rs-value-cell">${escapeHtml(lugar) || "&nbsp;"}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Área de trabajo:</strong></td>
          <td class="rs-value-cell" colspan="3">${escapeHtml(area) || "&nbsp;"}</td>
        </tr>
      </tbody>
    </table>
  `;
}

// Módulo 2: SITUACIÓN O CONDICIÓN A INSPECCIONAR (topics-table con SI/NO/PARCIAL/N/A)
function buildCampoModule2Situacion(
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const field = findFieldByTypeAndLabel("topics-table", (l) => l.includes("situacion o condicion"));
  const value = getValue(field);
  const topics = parseTopicsTableRows(value);

  // Cabecera: N° + Situación + SI + NO + PARCIAL + N/A + Observaciones.
  const headerCells = `
    <th style="width: 4%;">N°</th>
    <th style="width: 40%;">Situación o Condición a Inspeccionar</th>
    <th style="width: 6%;">SI</th>
    <th style="width: 6%;">NO</th>
    <th style="width: 8%;">PARCIAL</th>
    <th style="width: 6%;">N/A</th>
    <th style="width: 30%;">Observaciones</th>
  `;

  let rowsHtml = "";
  let n = 0;
  if (topics.length === 0) {
    rowsHtml = `<tr><td colspan="7" style="text-align: center;">Sin situaciones a inspeccionar</td></tr>`;
  } else {
    for (const topic of topics) {
      // Fila cabecera del Tema (categoría).
      rowsHtml += `
        <tr style="background-color: #d6e4f0; font-weight: bold;">
          <td colspan="7" style="text-transform: uppercase;">${escapeHtml(topic.tema) || "&nbsp;"}</td>
        </tr>
      `;
      for (const aspect of topic.aspectos) {
        n++;
        const revisado = (aspect.revisado || "").toUpperCase();
        const siMark = revisado === "SI" ? "X" : "";
        const noMark = revisado === "NO" ? "X" : "";
        const parcialMark = revisado === "PARCIAL" ? "X" : "";
        const naMark = revisado === "N/A" ? "X" : "";
        rowsHtml += `
          <tr>
            <td>${n}</td>
            <td>${escapeHtml(aspect.aspecto) || "&nbsp;"}</td>
            <td style="text-align: center; font-weight: bold;">${siMark}</td>
            <td style="text-align: center; font-weight: bold;">${noMark}</td>
            <td style="text-align: center; font-weight: bold;">${parcialMark}</td>
            <td style="text-align: center; font-weight: bold;">${naMark}</td>
            <td>${escapeHtml(aspect.observaciones) || "&nbsp;"}</td>
          </tr>
        `;
      }
    }
  }

  return `
    <h2 class="rs-section-title">2. SITUACIÓN O CONDICIÓN A INSPECCIONAR</h2>
    <p style="font-size: 10pt; margin: 0 0 8pt 0; font-style: italic;">SI: Cumple totalmente | NO: No cumple | PARCIAL: Cumple en parte (especifique en observaciones cuáles no cumplen) | N/A: No aplica</p>
    <table class="rs-participants-table">
      <thead>
        <tr>${headerCells}</tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

// Módulo 3: Observaciones
function buildCampoModule3Observaciones(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const obsField = findField((l) => l === "observaciones");
  const value = getValue(obsField);
  return `
    <h2 class="rs-section-title">3. Observaciones</h2>
    <div class="rs-notepad-content">
      ${renderMultilineText(value)}
    </div>
  `;
}

// Módulo 4: INSPECTORES (participants con NOMBRE/CARGO/FIRMA)
function buildCampoModule4Inspectores(
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const participantesField = findFieldByTypeAndLabel("participants", (l) => l === "inspectores");
  const value = getValue(participantesField);
  const rows = parseParticipants(value);

  // Cabecera: N° + Nombre + Cargo + Firma.
  const headerCells = `
    <th style="width: 6%;">N°</th>
    <th style="width: 40%;">Nombre</th>
    <th style="width: 24%;">Cargo</th>
    <th style="width: 30%;">Firma</th>
  `;

  let rowsHtml = "";
  if (rows.length === 0) {
    // Mostrar al menos 3 filas vacías (formulario imprimible).
    for (let i = 0; i < 3; i++) {
      rowsHtml += `<tr><td>${i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  } else {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const nombre = getRowValue(row, ["Nombre", "Nombres y Apellidos", "Nombre Completo"]);
      const cargo = getRowValue(row, ["Cargo"]);
      const firma = getRowValue(row, ["Firma"]);
      rowsHtml += `
        <tr>
          <td>${i + 1}</td>
          <td>${escapeHtml(nombre) || "&nbsp;"}</td>
          <td>${escapeHtml(cargo) || "&nbsp;"}</td>
          <td>${firma ? renderSignatureCell(firma) : "&nbsp;"}</td>
        </tr>
      `;
    }
    // Asegurar al menos 3 filas en blanco al final.
    const remaining = Math.max(0, 3 - rows.length);
    for (let i = 0; i < remaining; i++) {
      rowsHtml += `<tr><td>${rows.length + i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  }

  return `
    <h2 class="rs-section-title">4. INSPECTORES</h2>
    <table class="rs-participants-table">
      <thead>
        <tr>${headerCells}</tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

// ============================================================
// Construcción modular del HTML (FORMATO INSPECCION - ESCALERA)
// ============================================================

/**
 * Detecta si el documento es "FORMATO INSPECCION - ESCALERA".
 *
 * Se basa en:
 *   - El nombre del template (busca "escalera").
 *   - La presencia de campo topics-table "Criterios de Revisión" + campo
 *     topics-table "Resultados de la Evaluación".
 */
function detectIsEscalera(template: DocumentTemplate): boolean {
  // 1. Buscar en el nombre del template
  const name = (template.name || "").toLowerCase();
  if (/escalera/i.test(name)) return true;
  if (/inspeccion.*escalera/i.test(name)) return true;

  // 2. Buscar campos topics-table característicos
  const norm = (s: string) =>
    s.toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const hasCriterios = template.fields.some((f) =>
    f.type === "topics-table" && norm(f.label).includes("criterios de revision")
  );
  const hasResultados = template.fields.some((f) =>
    f.type === "topics-table" && norm(f.label).includes("resultados de la evaluacion")
  );
  return hasCriterios && hasResultados;
}

/**
 * Construye el HTML completo de "FORMATO INSPECCION - ESCALERA",
 * módulo por módulo, conservando la estructura del DOCX original:
 *   Módulo 1: 1. Datos generales (Área/Zona, Fecha, Inspeccionado por,
 *              Cargo, Tipo de Escalera)
 *   Módulo 2: 2. CRITERIOS DE REVISIÓN (topics-table con 10 ítems, SI/NO/N/A)
 *   Módulo 3: 3. RESULTADOS DE LA EVALUACIÓN (topics-table con 3 ítems, SI/NO)
 *   Observaciones + Firma Responsable Inspección
 *
 * Devuelve un string con el HTML listo para renderizar a PDF.
 */
function buildEscaleraModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};

  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => predicate(normalizeText(f.label)));

  const findFieldByTypeAndLabel = (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ): TemplateField | undefined =>
    fields.find((f) => f.type === type && predicate(normalizeText(f.label)));

  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  const modulo1 = buildEscaleraModule1DatosGenerales(findField, getValue);
  const modulo2 = buildEscaleraModule2Criterios(findFieldByTypeAndLabel, getValue);
  const modulo3 = buildEscaleraModule3Resultados(findFieldByTypeAndLabel, getValue);
  const observaciones = buildEscaleraObservaciones(findField, getValue);
  const firma = buildEscaleraFirma(findField, getValue);

  return `
    <div class="rs-acta-document">
      <h1 class="rs-main-title">FORMATO INSPECCIÓN - ESCALERA</h1>
      ${modulo1}
      ${modulo2}
      ${modulo3}
      ${observaciones}
      ${firma}
    </div>
  `;
}

// Módulo 1: Datos generales
function buildEscaleraModule1DatosGenerales(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const area = getValue(findField((l) => l === "area o zona"));
  const fecha = formatDateForDocx(getValue(findField((l) => l === "fecha" || l.startsWith("fecha"))));
  const inspeccionadoPor = getValue(findField((l) => l.includes("inspeccionado por")));
  const cargo = getValue(findField((l) => l === "cargo"));
  const tipoEscalera = getValue(findField((l) => l.includes("tipo de escalera")));

  return `
    <h2 class="rs-section-title">1. Datos generales</h2>
    <table class="rs-data-table">
      <tbody>
        <tr>
          <td class="rs-label-cell"><strong>Área o Zona:</strong></td>
          <td class="rs-value-cell">${escapeHtml(area) || "&nbsp;"}</td>
          <td class="rs-label-cell"><strong>Fecha:</strong></td>
          <td class="rs-value-cell">${escapeHtml(fecha) || "&nbsp;"}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Inspeccionado por:</strong></td>
          <td class="rs-value-cell">${escapeHtml(inspeccionadoPor) || "&nbsp;"}</td>
          <td class="rs-label-cell"><strong>Cargo:</strong></td>
          <td class="rs-value-cell">${escapeHtml(cargo) || "&nbsp;"}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Tipo de Escalera:</strong></td>
          <td class="rs-value-cell" colspan="3">${escapeHtml(tipoEscalera) || "&nbsp;"}</td>
        </tr>
      </tbody>
    </table>
  `;
}

// Módulo 2: CRITERIOS DE REVISIÓN (topics-table con SI/NO/N/A)
function buildEscaleraModule2Criterios(
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const field = findFieldByTypeAndLabel("topics-table", (l) => l.includes("criterios de revision"));
  const value = getValue(field);
  const topics = parseTopicsTableRows(value);

  // Cabecera: N° + Aspecto a Revisar + SI + NO + N/A + Observaciones.
  const headerCells = `
    <th style="width: 4%;">N°</th>
    <th style="width: 50%;">Aspecto a Revisar</th>
    <th style="width: 6%;">SI</th>
    <th style="width: 6%;">NO</th>
    <th style="width: 6%;">N/A</th>
    <th style="width: 28%;">Observaciones</th>
  `;

  let rowsHtml = "";
  let n = 0;
  if (topics.length === 0) {
    rowsHtml = `<tr><td colspan="6" style="text-align: center;">Sin criterios</td></tr>`;
  } else {
    for (const topic of topics) {
      for (const aspect of topic.aspectos) {
        n++;
        const revisado = (aspect.revisado || "").toUpperCase();
        const siMark = revisado === "SI" ? "X" : "";
        const noMark = revisado === "NO" ? "X" : "";
        const naMark = revisado === "N/A" ? "X" : "";
        rowsHtml += `
          <tr>
            <td>${n}</td>
            <td>${escapeHtml(aspect.aspecto) || "&nbsp;"}</td>
            <td style="text-align: center; font-weight: bold;">${siMark}</td>
            <td style="text-align: center; font-weight: bold;">${noMark}</td>
            <td style="text-align: center; font-weight: bold;">${naMark}</td>
            <td>${escapeHtml(aspect.observaciones) || "&nbsp;"}</td>
          </tr>
        `;
      }
    }
  }

  return `
    <h2 class="rs-section-title">2. CRITERIOS DE REVISIÓN</h2>
    <p style="font-size: 10pt; margin: 0 0 8pt 0; font-style: italic;">Marque con X según corresponda (SI, NO, N/A)</p>
    <table class="rs-participants-table">
      <thead>
        <tr>${headerCells}</tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

// Módulo 3: RESULTADOS DE LA EVALUACIÓN (topics-table con SI/NO)
function buildEscaleraModule3Resultados(
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const field = findFieldByTypeAndLabel("topics-table", (l) => l.includes("resultados de la evaluacion"));
  const value = getValue(field);
  const topics = parseTopicsTableRows(value);

  // Cabecera: N° + Aspecto + SI + NO.
  const headerCells = `
    <th style="width: 4%;">N°</th>
    <th style="width: 80%;">Aspecto</th>
    <th style="width: 8%;">SI</th>
    <th style="width: 8%;">NO</th>
  `;

  let rowsHtml = "";
  let n = 0;
  if (topics.length === 0) {
    rowsHtml = `<tr><td colspan="4" style="text-align: center;">Sin resultados</td></tr>`;
  } else {
    for (const topic of topics) {
      for (const aspect of topic.aspectos) {
        n++;
        const revisado = (aspect.revisado || "").toUpperCase();
        const siMark = revisado === "SI" ? "X" : "";
        const noMark = revisado === "NO" ? "X" : "";
        rowsHtml += `
          <tr>
            <td>${n}</td>
            <td>${escapeHtml(aspect.aspecto) || "&nbsp;"}</td>
            <td style="text-align: center; font-weight: bold;">${siMark}</td>
            <td style="text-align: center; font-weight: bold;">${noMark}</td>
          </tr>
        `;
      }
    }
  }

  return `
    <h2 class="rs-section-title">3. RESULTADOS DE LA EVALUACIÓN</h2>
    <table class="rs-participants-table">
      <thead>
        <tr>${headerCells}</tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

// Observaciones
function buildEscaleraObservaciones(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const obsField = findField((l) => l === "observaciones");
  const value = getValue(obsField);
  return `
    <h2 class="rs-section-title">Observaciones</h2>
    <div class="rs-notepad-content">
      ${renderMultilineText(value)}
    </div>
  `;
}

// Firma Responsable Inspección
function buildEscaleraFirma(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const firmaField = findField((l) => l.includes("firma responsable"));
  const firma = getValue(firmaField);
  let firmaCell = "";
  if (firma && firma.startsWith("data:image/")) {
    firmaCell = `<img src="${escapeHtml(firma)}" alt="Firma Responsable" style="max-width: 100%; max-height: 80px; object-fit: contain; display: block; margin: 0 auto;" />`;
  } else {
    firmaCell = '<span class="rs-empty">&nbsp;</span>';
  }
  return `
    <h2 class="rs-section-title">Firma Responsable Inspección</h2>
    <div style="border: 1px solid #C9D6E5; padding: 12px; min-height: 80px; text-align: center;">
      ${firmaCell}
    </div>
  `;
}

// ============================================================
// Construcción modular del HTML (INSPECCION PREOPERACIONAL DE VEHICULOS)
// ============================================================

/**
 * Detecta si el documento es "INSPECCION PREOPERACIONAL DE VEHICULOS".
 *
 * Se basa en:
 *   - El nombre del template (busca "vehiculos").
 *   - La presencia de campo "Placa" + campo topics-table "Tabla de Inspección"
 *     + campo findings-table "Hallazgo".
 */
function detectIsVehiculos(template: DocumentTemplate): boolean {
  // 1. Buscar en el nombre del template
  const name = (template.name || "").toLowerCase();
  if (/vehiculos/i.test(name)) return true;
  if (/inspeccion\s+preoperacional\s+de\s+vehiculos/i.test(name)) return true;

  // 2. Buscar campos característicos: "Placa" + topics-table "Tabla de
  //    Inspección" + findings-table "Hallazgo".
  const norm = (s: string) =>
    s.toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const hasPlaca = template.fields.some((f) => norm(f.label) === "placa");
  const hasTablaInspeccion = template.fields.some((f) =>
    f.type === "topics-table" && norm(f.label).includes("tabla de inspeccion")
  );
  const hasHallazgo = template.fields.some((f) =>
    f.type === "findings-table" && norm(f.label).includes("hallazgo")
  );
  return hasPlaca && hasTablaInspeccion && hasHallazgo;
}

/**
 * Construye el HTML completo de "INSPECCION PREOPERACIONAL DE VEHICULOS",
 * módulo por módulo, conservando la estructura del XLSX original:
 *   Módulo 1: 1. Datos generales (Placa, Modelo, Marca, Tipo, Firma conductor,
 *              Periodo, Capacidad, Licencia, Revisión, SOAT)
 *   Módulo 2: 2. TABLA DE INSPECCIÓN PREOPERACIONAL (7 categorías, 44 ítems)
 *   Módulo 3: 3. HALLAZGO Y SEGUIMIENTO (findings-table)
 *
 * Devuelve un string con el HTML listo para renderizar a PDF.
 */
function buildVehiculosModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};

  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => predicate(normalizeText(f.label)));

  const findFieldByTypeAndLabel = (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ): TemplateField | undefined =>
    fields.find((f) => f.type === type && predicate(normalizeText(f.label)));

  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  const modulo1 = buildVehiculosModule1DatosGenerales(findField, getValue);
  const modulo2 = buildVehiculosModule2Inspeccion(findFieldByTypeAndLabel, getValue);
  const modulo3 = buildVehiculosModule3Hallazgos(findFieldByTypeAndLabel, getValue);

  return `
    <div class="rs-acta-document">
      <h1 class="rs-main-title">INSPECCIÓN PREOPERACIONAL DE VEHÍCULOS</h1>
      ${modulo1}
      ${modulo2}
      ${modulo3}
    </div>
  `;
}

// Módulo 1: Datos generales del vehículo
function buildVehiculosModule1DatosGenerales(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const placa = getValue(findField((l) => l === "placa"));
  const modelo = getValue(findField((l) => l === "modelo"));
  const marca = getValue(findField((l) => l === "marca"));
  const tipoVehiculo = getValue(findField((l) => l.includes("tipo de vehiculo")));
  const firmaConductor = getValue(findField((l) => l === "firma del conductor"));
  const periodo = getValue(findField((l) => l.includes("periodo evaluado")));
  const capacidad = getValue(findField((l) => l === "capacidad"));
  const licencia = getValue(findField((l) => l.includes("licencia de transito")));
  const revision = getValue(findField((l) => l.includes("revision tecnico")));
  const soat = getValue(findField((l) => l === "soat"));

  const renderFirma = (firma: string) => {
    if (firma && firma.startsWith("data:image/")) {
      return `<img src="${escapeHtml(firma)}" alt="Firma" style="max-width: 100%; max-height: 80px; object-fit: contain; display: block; margin: 0 auto;" />`;
    }
    return '<span class="rs-empty">&nbsp;</span>';
  };

  return `
    <h2 class="rs-section-title">1. Datos generales</h2>
    <table class="rs-data-table">
      <tbody>
        <tr>
          <td class="rs-label-cell"><strong>Placa:</strong></td>
          <td class="rs-value-cell">${escapeHtml(placa) || "&nbsp;"}</td>
          <td class="rs-label-cell"><strong>Modelo:</strong></td>
          <td class="rs-value-cell">${escapeHtml(modelo) || "&nbsp;"}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Marca:</strong></td>
          <td class="rs-value-cell">${escapeHtml(marca) || "&nbsp;"}</td>
          <td class="rs-label-cell"><strong>Tipo de Vehículo:</strong></td>
          <td class="rs-value-cell">${escapeHtml(tipoVehiculo) || "&nbsp;"}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Periodo Evaluado:</strong></td>
          <td class="rs-value-cell">${escapeHtml(periodo) || "&nbsp;"}</td>
          <td class="rs-label-cell"><strong>Capacidad:</strong></td>
          <td class="rs-value-cell">${escapeHtml(capacidad) || "&nbsp;"}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Licencia de Tránsito:</strong></td>
          <td class="rs-value-cell">${escapeHtml(licencia) || "&nbsp;"}</td>
          <td class="rs-label-cell"><strong>Revisión Técnico-Mecánica:</strong></td>
          <td class="rs-value-cell">${escapeHtml(revision) || "&nbsp;"}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>SOAT:</strong></td>
          <td class="rs-value-cell">${escapeHtml(soat) || "&nbsp;"}</td>
          <td class="rs-label-cell"><strong>Firma del Conductor:</strong></td>
          <td class="rs-value-cell">${renderFirma(firmaConductor)}</td>
        </tr>
      </tbody>
    </table>
  `;
}

// Módulo 2: TABLA DE INSPECCIÓN PREOPERACIONAL (topics-table)
function buildVehiculosModule2Inspeccion(
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const field = findFieldByTypeAndLabel("topics-table", (l) => l.includes("tabla de inspeccion"));
  const value = getValue(field);
  const topics = parseTopicsTableRows(value);

  // Cabecera: N° + Aspecto a Revisar + Revisado + Día + Observaciones.
  const headerCells = `
    <th style="width: 5%;">N°</th>
    <th style="width: 40%;">Aspecto a Revisar</th>
    <th style="width: 10%;">Revisado</th>
    <th style="width: 15%;">Día</th>
    <th style="width: 30%;">Observaciones</th>
  `;

  let rowsHtml = "";
  let n = 0;
  if (topics.length === 0) {
    rowsHtml = `<tr><td colspan="5" style="text-align: center;">Sin ítems de inspección</td></tr>`;
  } else {
    for (const topic of topics) {
      rowsHtml += `
        <tr style="background-color: #d6e4f0; font-weight: bold;">
          <td colspan="5" style="text-transform: uppercase;">${escapeHtml(topic.tema) || "&nbsp;"}</td>
        </tr>
      `;
      for (const aspect of topic.aspectos) {
        n++;
        rowsHtml += `
          <tr>
            <td>${n}</td>
            <td>${escapeHtml(aspect.aspecto) || "&nbsp;"}</td>
            <td style="text-align: center;">${escapeHtml(aspect.revisado) || "&nbsp;"}</td>
            <td>${escapeHtml(aspect.dia) || "&nbsp;"}</td>
            <td>${escapeHtml(aspect.observaciones) || "&nbsp;"}</td>
          </tr>
        `;
      }
    }
  }

  return `
    <h2 class="rs-section-title">2. TABLA DE INSPECCIÓN PREOPERACIONAL</h2>
    <table class="rs-participants-table">
      <thead>
        <tr>${headerCells}</tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

// Módulo 3: HALLAZGO Y SEGUIMIENTO (findings-table)
function buildVehiculosModule3Hallazgos(
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const field = findFieldByTypeAndLabel("findings-table", (l) => l.includes("hallazgo"));
  const value = getValue(field);
  const rows = parseFindingsTableRows(value);

  const headerCells = `
    <th style="width: 4%;">N°</th>
    <th style="width: 12%;">Fecha</th>
    <th style="width: 26%;">Hallazgo</th>
    <th style="width: 26%;">Acción Correctiva/Preventiva</th>
    <th style="width: 16%;">Responsable</th>
    <th style="width: 16%;">Fecha Nueva Revisión</th>
  `;

  let rowsHtml = "";
  if (rows.length === 0) {
    for (let i = 0; i < 5; i++) {
      rowsHtml += `<tr><td>${i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  } else {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      rowsHtml += `
        <tr>
          <td>${i + 1}</td>
          <td>${escapeHtml(formatDateForDocx(row.fecha)) || "&nbsp;"}</td>
          <td>${renderMultilineText(row.hallazgo)}</td>
          <td>${renderMultilineText(row.accionCorrectiva)}</td>
          <td>${escapeHtml(row.responsable) || "&nbsp;"}</td>
          <td>${escapeHtml(formatDateForDocx(row.fechaNuevaRevision)) || "&nbsp;"}</td>
        </tr>
      `;
    }
    const remaining = Math.max(0, 5 - rows.length);
    for (let i = 0; i < remaining; i++) {
      rowsHtml += `<tr><td>${rows.length + i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  }

  return `
    <h2 class="rs-section-title">3. HALLAZGO Y SEGUIMIENTO</h2>
    <table class="rs-participants-table">
      <thead>
        <tr>${headerCells}</tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

// ============================================================
// Construcción modular del HTML (Formato preoperacional EPP y EPCC)
// ============================================================

/**
 * Detecta si el documento es "Formato preoperacional EPP y EPCC".
 *
 * Se basa en:
 *   - El nombre del template (busca "preoperacional" o "epp y epcc").
 *   - La presencia de un campo activities-table "Tabla de Inspección
 *     Preoperacional" + un campo activities-table "Hallazgo y Seguimiento".
 */
function detectIsPreoperacional(template: DocumentTemplate): boolean {
  // 1. Buscar en el nombre del template
  const name = (template.name || "").toLowerCase();
  if (/preoperacional/i.test(name)) return true;
  if (/epp\s+y\s+epcc/i.test(name)) return true;

  // 2. Buscar campos característicos: topics-table "Tabla de Inspección"
  //    + findings-table "Hallazgo".
  const norm = (s: string) =>
    s.toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const hasTablaInspeccion = template.fields.some((f) =>
    (f.type === "topics-table" || f.type === "activities-table") &&
    norm(f.label).includes("tabla de inspeccion")
  );
  const hasHallazgo = template.fields.some((f) =>
    (f.type === "findings-table" || f.type === "activities-table") &&
    norm(f.label).includes("hallazgo")
  );
  return hasTablaInspeccion && hasHallazgo;
}

/**
 * Construye el HTML completo del "Formato preoperacional EPP y EPCC",
 * módulo por módulo, conservando la estructura del XLSX original:
 *   Módulo 1: 1. Datos generales (Periodo, Responsable, Firmas)
 *   Módulo 2: 2. TABLA DE INSPECCIÓN PREOPERACIONAL (28 ítems en 4 categorías)
 *   Módulo 3: 3. HALLAZGO Y SEGUIMIENTO (tabla de hallazgos)
 *
 * Devuelve un string con el HTML listo para renderizar a PDF.
 */
function buildPreoperacionalModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};

  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => predicate(normalizeText(f.label)));

  const findFieldByTypeAndLabel = (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ): TemplateField | undefined =>
    fields.find((f) => f.type === type && predicate(normalizeText(f.label)));

  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  const modulo1 = buildPreopModule1DatosGenerales(findField, getValue);
  const modulo2 = buildPreopModule2Inspeccion(findFieldByTypeAndLabel, getValue);
  const modulo3 = buildPreopModule3Hallazgos(findFieldByTypeAndLabel, getValue);

  return `
    <div class="rs-acta-document">
      <h1 class="rs-main-title">FORMATO PREOPERACIONAL EPP Y EPCC</h1>
      ${modulo1}
      ${modulo2}
      ${modulo3}
    </div>
  `;
}

// Módulo 1: Datos generales
function buildPreopModule1DatosGenerales(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const periodo = getValue(findField((l) => l.includes("periodo") && l.includes("semana")));
  const responsable = getValue(findField((l) => l.includes("responsable") && l.includes("inspec")));
  const firmaResponsable = getValue(findField((l) => l === "firma del responsable"));
  const firmaOperarios = getValue(findField((l) => l === "firma de los operarios"));

  const renderFirma = (firma: string) => {
    if (firma && firma.startsWith("data:image/")) {
      return `<img src="${escapeHtml(firma)}" alt="Firma" style="max-width: 100%; max-height: 80px; object-fit: contain; display: block; margin: 0 auto;" />`;
    }
    return '<span class="rs-empty">&nbsp;</span>';
  };

  return `
    <h2 class="rs-section-title">1. Datos generales</h2>
    <table class="rs-data-table">
      <tbody>
        <tr>
          <td class="rs-label-cell"><strong>Periodo (Fecha) de la Semana:</strong></td>
          <td class="rs-value-cell" colspan="3">${escapeHtml(periodo) || "&nbsp;"}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Responsable de la Inspección:</strong></td>
          <td class="rs-value-cell" colspan="3">${escapeHtml(responsable) || "&nbsp;"}</td>
        </tr>
        <tr>
          <td class="rs-label-cell"><strong>Firma del Responsable:</strong></td>
          <td class="rs-value-cell">${renderFirma(firmaResponsable)}</td>
          <td class="rs-label-cell"><strong>Firma de los Operarios:</strong></td>
          <td class="rs-value-cell">${renderFirma(firmaOperarios)}</td>
        </tr>
      </tbody>
    </table>
  `;
}

// Módulo 2: TABLA DE INSPECCIÓN PREOPERACIONAL (topics-table)
function buildPreopModule2Inspeccion(
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  // Buscar el campo topics-table con label "Tabla de Inspección".
  const field = findFieldByTypeAndLabel("topics-table", (l) => l.includes("tabla de inspeccion"));
  const value = getValue(field);
  const topics = parseTopicsTableRows(value);

  // Cabecera: N° + Aspecto a Revisar + Revisado + Día + Observaciones.
  const headerCells = `
    <th style="width: 5%;">N°</th>
    <th style="width: 40%;">Aspecto a Revisar</th>
    <th style="width: 10%;">Revisado</th>
    <th style="width: 15%;">Día</th>
    <th style="width: 30%;">Observaciones</th>
  `;

  let rowsHtml = "";
  let n = 0;
  if (topics.length === 0) {
    rowsHtml = `<tr><td colspan="5" style="text-align: center;">Sin ítems de inspección</td></tr>`;
  } else {
    for (const topic of topics) {
      // Fila cabecera del Tema (categoría).
      rowsHtml += `
        <tr style="background-color: #d6e4f0; font-weight: bold;">
          <td colspan="5" style="text-transform: uppercase;">${escapeHtml(topic.tema) || "&nbsp;"}</td>
        </tr>
      `;
      // Filas de aspectos.
      for (const aspect of topic.aspectos) {
        n++;
        rowsHtml += `
          <tr>
            <td>${n}</td>
            <td>${escapeHtml(aspect.aspecto) || "&nbsp;"}</td>
            <td style="text-align: center;">${escapeHtml(aspect.revisado) || "&nbsp;"}</td>
            <td>${escapeHtml(aspect.dia) || "&nbsp;"}</td>
            <td>${escapeHtml(aspect.observaciones) || "&nbsp;"}</td>
          </tr>
        `;
      }
    }
  }

  return `
    <h2 class="rs-section-title">2. TABLA DE INSPECCIÓN PREOPERACIONAL</h2>
    <table class="rs-participants-table">
      <thead>
        <tr>${headerCells}</tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

// Módulo 3: HALLAZGO Y SEGUIMIENTO
function buildPreopModule3Hallazgos(
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  // Buscar el campo findings-table con label "Hallazgo".
  const field = findFieldByTypeAndLabel("findings-table", (l) => l.includes("hallazgo"));
  const value = getValue(field);
  const rows = parseFindingsTableRows(value);

  // Cabecera: N° + Fecha + Hallazgo + Acción Correctiva/Preventiva + Responsable + Fecha Nueva Revisión.
  const headerCells = `
    <th style="width: 4%;">N°</th>
    <th style="width: 12%;">Fecha</th>
    <th style="width: 26%;">Hallazgo</th>
    <th style="width: 26%;">Acción Correctiva/Preventiva</th>
    <th style="width: 16%;">Responsable</th>
    <th style="width: 16%;">Fecha Nueva Revisión</th>
  `;

  let rowsHtml = "";
  if (rows.length === 0) {
    // Mostrar 5 filas vacías.
    for (let i = 0; i < 5; i++) {
      rowsHtml += `<tr><td>${i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  } else {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      rowsHtml += `
        <tr>
          <td>${i + 1}</td>
          <td>${escapeHtml(formatDateForDocx(row.fecha)) || "&nbsp;"}</td>
          <td>${renderMultilineText(row.hallazgo)}</td>
          <td>${renderMultilineText(row.accionCorrectiva)}</td>
          <td>${escapeHtml(row.responsable) || "&nbsp;"}</td>
          <td>${escapeHtml(formatDateForDocx(row.fechaNuevaRevision)) || "&nbsp;"}</td>
        </tr>
      `;
    }
    // Asegurar al menos 5 filas en blanco al final (formulario imprimible).
    const remaining = Math.max(0, 5 - rows.length);
    for (let i = 0; i < remaining; i++) {
      rowsHtml += `<tr><td>${rows.length + i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  }

  return `
    <h2 class="rs-section-title">3. HALLAZGO Y SEGUIMIENTO</h2>
    <table class="rs-participants-table">
      <thead>
        <tr>${headerCells}</tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

// ============================================================
// Construcción modular del HTML (Socialización infografía)
// ============================================================

/**
 * Detecta si el documento es "Socialización infografía".
 *
 * Se basa en:
 *   - El nombre del template (busca "infografia").
 *   - La presencia de un campo image "Material de divulgación" + un campo
 *     participants con columnas que incluyen "Cédula" + un notepad
 *     "Objetivo de la actividad".
 */
function detectIsInfografia(template: DocumentTemplate): boolean {
  // 1. Buscar en el nombre del template
  const name = (template.name || "").toLowerCase();
  if (/infografia/i.test(name)) return true;
  if (/socializacion\s+infografia/i.test(name)) return true;

  // 2. Buscar campos característicos: image "Material de divulgación" +
  //    participants con columna "Cédula" + notepad "Objetivo de la actividad".
  const norm = (s: string) =>
    s.toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const hasMaterialImage = template.fields.some((f) =>
    f.type === "image" && norm(f.label) === "material de divulgacion"
  );
  const hasParticipantsWithCedula = template.fields.some((f) => {
    if (f.type !== "participants") return false;
    const cols = (f.columns ?? []).map(norm);
    return cols.includes("cedula");
  });
  const hasObjetivo = template.fields.some((f) =>
    f.type === "notepad" && norm(f.label).includes("objetivo de la actividad")
  );
  return hasMaterialImage && hasParticipantsWithCedula && hasObjetivo;
}

/**
 * Construye el HTML completo de "Socialización infografía", módulo por módulo:
 *   Módulo 1: 1. Datos generales (Empresa, Tema, Enfoque, Lugar, Fecha,
 *              Hora inicio, Hora fin, Objetivo de la actividad)
 *   Módulo 2: 2. MATERIAL DE DIVULGACIÓN (1 imagen)
 *   Tabla de participantes con columnas: N°, Nombre y Apellido, Cédula, Cargo, Firma
 *
 * Devuelve un string con el HTML listo para renderizar a PDF.
 */
export function buildInfografiaModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};

  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => predicate(normalizeText(f.label)));

  const findFieldByTypeAndLabel = (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ): TemplateField | undefined =>
    fields.find((f) => f.type === type && predicate(normalizeText(f.label)));

  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  const modulo1 = buildInfografiaModule1DatosGenerales(findField, getValue);
  const modulo2 = buildInfografiaModule2MaterialDivulgacion(findFieldByTypeAndLabel, getValue);
  const modulo3 = buildInfografiaModule3Divulgacion(findField, findFieldByTypeAndLabel, getValue);
  const participantes = buildInfografiaParticipantes(findFieldByTypeAndLabel, getValue);

  // Diseño espejo del documento original: tablas con bordes negros y
  // franjas grises (#D9D9D9 etiquetas / #BFBFBF cabecera de participantes).
  // Sin título en el cuerpo: el encabezado del PDF dibuja el texto del
  // formato original ("FORMATO DE SOCIALIZACIÓN Y/O DIVULGACIÓN").
  return `
    <div class="rs-acta-document rs-info-document">
      ${modulo1}
      ${modulo2}
      ${modulo3}
      ${participantes}
      ${(templateHasAttendanceNote(template) ? buildAttendanceNoteHtml() : "")}
    </div>
  `;
}

// Módulo 1: Datos generales (tabla 1 del original: etiquetas grises).
function buildInfografiaModule1DatosGenerales(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const empresa = getValue(findField((l) => l === "empresa"));
  const tema = getValue(findField((l) => l === "tema"));
  const enfoque = getValue(findField((l) => l.startsWith("enfoque")));
  const lugar = getValue(findField((l) => l === "lugar"));
  const fecha = formatDateForDocx(getValue(findField((l) => l === "fecha" || l.startsWith("fecha"))));
  // Horas en formato 12 horas (a.m./p.m.).
  const horaInicio = formatTime12h(getValue(findField((l) => l === "hora inicio" || l.startsWith("hora inicio"))));
  const horaFin = formatTime12h(getValue(findField((l) => l === "hora fin" || l.startsWith("hora fin"))));
  const objetivo = getValue(findField((l) => l.includes("objetivo de la actividad")));

  const v = (s: string) => escapeHtml(s) || "&nbsp;";

  return `
    <table class="rs-info-table">
      <tbody>
        <tr>
          <td class="rs-info-label" style="width: 22%;">EMPRESA</td>
          <td class="rs-info-cell" colspan="3">${v(empresa)}</td>
        </tr>
        <tr>
          <td class="rs-info-label">TEMA:</td>
          <td class="rs-info-cell" colspan="3">${v(tema)}</td>
        </tr>
        <tr>
          <td class="rs-info-label">Enfoque a intervenir:</td>
          <td class="rs-info-cell" colspan="3">${v(enfoque)}</td>
        </tr>
        <tr>
          <td class="rs-info-label">Lugar</td>
          <td class="rs-info-label">Fecha</td>
          <td class="rs-info-label">Hora inicio</td>
          <td class="rs-info-label">Hora fin</td>
        </tr>
        <tr>
          <td class="rs-info-cell">${v(lugar)}</td>
          <td class="rs-info-cell">${v(fecha)}</td>
          <td class="rs-info-cell">${v(horaInicio)}</td>
          <td class="rs-info-cell">${v(horaFin)}</td>
        </tr>
        <tr>
          <td class="rs-info-stripe" colspan="4">OBJETIVO DE LA ACTIVIDAD</td>
        </tr>
        <tr>
          <td class="rs-info-cell rs-info-objetivo" colspan="4">${renderMultilineText(objetivo)}</td>
        </tr>
      </tbody>
    </table>
  `;
}

// Módulo 2: MATERIAL DE DIVULGACIÓN (1 imagen; franja gris de título).
function buildInfografiaModule2MaterialDivulgacion(
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const imageField = findFieldByTypeAndLabel("image", (l) => l === "material de divulgacion");
  const value = getValue(imageField);
  const imgHtml = value && value.startsWith("data:image/")
    ? `<img src="${escapeHtml(value)}" alt="Material de divulgación" style="max-width: 100%; max-height: 420px; object-fit: contain; display: block; margin: 0 auto;" />`
    : `<div class="rs-photo-placeholder">Material de divulgación</div>`;

  return `
    <table class="rs-info-table">
      <tbody>
        <tr>
          <td class="rs-info-stripe">MATERIAL DE DIVULGACIÓN</td>
        </tr>
        <tr>
          <td class="rs-info-photo-cell">${imgHtml}</td>
        </tr>
      </tbody>
    </table>
  `;
}

// Módulo 3: tabla flotante de divulgación del original (TEMAS A DE
// DIVULGACIÓN, FECHA, DIRIGIDO A, Hora de Inicio, Hora de Finalización,
// RESPONSABLE y FIRMA). En el documento se posiciona ANTES de la tabla
// de participantes, y aquí se respeta ese orden.
function buildInfografiaModule3Divulgacion(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const temas = getValue(findField((l) => l.startsWith("temas a divulgacion") || l.startsWith("temas a de divulgacion")));
  const fecha = formatDateForDocx(getValue(findField((l) => l === "fecha divulgacion")));
  const dirigido = getValue(findField((l) => l === "dirigido a"));
  // Horas en formato 12 horas (a.m./p.m.).
  const horaInicio = formatTime12h(getValue(findField((l) => l === "hora de inicio divulgacion")));
  const horaFin = formatTime12h(getValue(findField((l) => l === "hora de finalizacion divulgacion")));
  const responsable = getValue(findField((l) => l === "responsable"));
  const firmaField = findFieldByTypeAndLabel("signature", (l) => l === "firma responsable");
  const firma = getValue(firmaField);

  return `
    <table class="rs-info-table">
      <tbody>
        <tr>
          <td class="rs-info-cell" colspan="3">${renderMultilineText(`**TEMAS A DE DIVULGACIÓN:** ${temas}`)}</td>
        </tr>
        <tr>
          <td class="rs-info-cell"><strong>FECHA:</strong> ${escapeHtml(fecha) || "&nbsp;"}</td>
          <td class="rs-info-cell"><strong>DIRIGIDO A:</strong> ${escapeHtml(dirigido) || "&nbsp;"}</td>
          <td class="rs-info-cell"><strong>Hora de Inicio:</strong> ${escapeHtml(horaInicio) || "&nbsp;"}<br /><strong>Hora de Finalización:</strong> ${escapeHtml(horaFin) || "&nbsp;"}</td>
        </tr>
        <tr>
          <td class="rs-info-cell" style="width: 55%;"><strong>RESPONSABLE:</strong> ${escapeHtml(responsable) || "&nbsp;"}</td>
          <td class="rs-info-cell" colspan="2"><strong>FIRMA:</strong> ${firma ? renderSignatureCell(firma) : "&nbsp;"}</td>
        </tr>
      </tbody>
    </table>
  `;
}

// Tabla de participantes: N° (auto), Nombre y Apellido, Cédula, Cargo, Firma
function buildInfografiaParticipantes(
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const participantesField = findFieldByTypeAndLabel("participants", (l) => l === "participantes");
  const value = getValue(participantesField);
  const rows = parseParticipants(value);

  // Cabecera: N° + Nombre y Apellido + Cédula + Cargo + Firma.
  const headerCells = `
    <th style="width: 5%;">N°</th>
    <th style="width: 28%;">Nombre y Apellido</th>
    <th style="width: 17%;">Cédula</th>
    <th style="width: 22%;">Cargo</th>
    <th style="width: 28%;">Firma</th>
  `;

  let rowsHtml = "";
  if (rows.length === 0) {
    // Mostrar al menos 8 filas vacías (formulario imprimible).
    for (let i = 0; i < 8; i++) {
      rowsHtml += `<tr><td>${i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  } else {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const nombre = getRowValue(row, ["Nombre y Apellido", "Nombre", "Nombres y Apellidos", "Nombre Completo"]);
      const cedula = getRowValue(row, ["Cédula", "Cedula", "N° Cédula", "No. Cédula"]);
      const cargo = getRowValue(row, ["Cargo"]);
      const firma = getRowValue(row, ["Firma"]);
      rowsHtml += `
        <tr>
          <td>${i + 1}</td>
          <td>${escapeHtml(nombre) || "&nbsp;"}</td>
          <td>${escapeHtml(cedula) || "&nbsp;"}</td>
          <td>${escapeHtml(cargo) || "&nbsp;"}</td>
          <td>${firma ? renderSignatureCell(firma) : "&nbsp;"}</td>
        </tr>
      `;
    }
    // Asegurar al menos 8 filas en blanco al final (formulario imprimible).
    const remaining = Math.max(0, 8 - rows.length);
    for (let i = 0; i < remaining; i++) {
      rowsHtml += `<tr><td>${rows.length + i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  }

  return `
    <table class="rs-participants-table">
      <thead>
        <tr>${headerCells}</tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

// ============================================================
// Construcción modular del HTML (Firmas de Reunión)
// ============================================================

/**
 * Detecta si el documento es "Firmas de Reunión".
 *
 * Se basa en:
 *   - El nombre del template (busca "firmas" + "reunion").
 *   - La presencia de 2 campos participants con labels específicos:
 *     "Miembros del Comité" e "Invitados a la reunión".
 */
function detectIsFirmas(template: DocumentTemplate): boolean {
  // 1. Buscar en el nombre del template
  const name = (template.name || "").toLowerCase();
  if (/firmas\s+de\s+reunion/i.test(name)) return true;
  if (/firmas/i.test(name) && /reunion/i.test(name)) return true;

  // 2. Buscar los 2 campos participants característicos
  const hasMiembros = template.fields.some((f) => {
    if (f.type !== "participants") return false;
    const lbl = normalizeText(f.label);
    return lbl === "miembros del comite";
  });
  const hasInvitados = template.fields.some((f) => {
    if (f.type !== "participants") return false;
    const lbl = normalizeText(f.label);
    return lbl === "invitados a la reunion";
  });
  return hasMiembros && hasInvitados;
}

/**
 * Construye el HTML completo de "Firmas de Reunión", espejando el
 * documento original:
 *   - Una ÚNICA tabla SIN bordes con las franjas grises (#D9D9D9) en las
 *     etiquetas de datos y en la fila de título "PARTICIPANTES EN LA
 *     REUNIÓN" (mismo diseño del original).
 *   - El área de firmas va como PÁRRAFOS dentro de la celda final (dos
 *     firmantes por línea: Firma → Nombre → Cargo), NO como tabla de
 *     participantes.
 *   - Sin título en el cuerpo: el encabezado del PDF dibuja el texto del
 *     encabezado del DOCX original ("ACTA DE REUNIÓN" + código/versión).
 *
 * Devuelve un string con el HTML listo para renderizar a PDF.
 */
export function buildFirmasModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};

  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => predicate(normalizeText(f.label)));

  const findFieldByTypeAndLabel = (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ): TemplateField | undefined =>
    fields.find((f) => f.type === type && predicate(normalizeText(f.label)));

  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  const datosFilas = buildFirmasModule1DatosGenerales(findField, getValue);
  const firmasHtml = buildFirmasSignatureArea(findFieldByTypeAndLabel, getValue);

  // Anchos de columna del original (gridCols 1276/709/851/850/1018/1071/
  // 1597/1559/1417 twips sobre 10348): fila 1 = 2+3+1+1+1+1, fila 2 =
  // 1+2+1+3+1+1, título y firmas abarcan las 9.
  return `
    <div class="rs-acta-document rs-firmas-document">
      <table class="rs-firmas-main">
        <colgroup>
          <col style="width: 12.33%" /><col style="width: 6.85%" /><col style="width: 8.22%" />
          <col style="width: 8.21%" /><col style="width: 9.84%" /><col style="width: 10.35%" />
          <col style="width: 15.43%" /><col style="width: 15.06%" /><col style="width: 13.69%" />
        </colgroup>
        ${datosFilas}
        <tr>
          <td colspan="9" class="rs-firmas-title">PARTICIPANTES EN LA REUNIÓN</td>
        </tr>
        <tr>
          <td colspan="9" class="rs-firmas-signcell">${firmasHtml}</td>
        </tr>
      </table>
      ${(templateHasAttendanceNote(template) ? buildAttendanceNoteHtml() : "")}
    </div>
  `;
}

// ============================================================
// Módulo 1: Filas de datos generales (franjas grises, sin bordes)
// ============================================================

function buildFirmasModule1DatosGenerales(
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const tipoReunionField = findField((l) => l.includes("tipo") && l.includes("reunion"));
  const fechaField = findField((l) => l === "fecha" || l.startsWith("fecha"));
  const horaInicioField = findField((l) =>
    l === "hora inicio" || l === "hora de inicio" || l.startsWith("hora inicio") || l.startsWith("horainicio")
  );
  const nActaField = findField((l) =>
    l.startsWith("n ") || l.startsWith("n°") || l === "n acta" || l.startsWith("n acta") || l.startsWith("nacta")
  );
  const sedeField = findField((l) => l === "sede" || l.startsWith("sede"));
  const horaFinField = findField((l) =>
    l === "hora fin" || l === "hora de fin" || l.startsWith("hora fin") || l.startsWith("horafin")
  );

  const tipoReunion = getValue(tipoReunionField);
  const nActa = getValue(nActaField);
  const fecha = formatDateForDocx(getValue(fechaField));
  const horaInicio = formatTime12h(getValue(horaInicioField));
  const horaFin = formatTime12h(getValue(horaFinField));
  const sede = getValue(sedeField);

  // Dos filas SIN bordes, igual que el original: etiquetas con franja
  // gris (#D9D9D9) y celdas de valor en blanco.
  return `
    <tr>
      <td colspan="2" class="rs-firmas-lbl">Tipo de reunión:</td>
      <td colspan="3">${escapeHtml(tipoReunion) || "&nbsp;"}</td>
      <td class="rs-firmas-lbl">Fecha:</td>
      <td>${escapeHtml(fecha) || "&nbsp;"}</td>
      <td class="rs-firmas-lbl">Hora inicio:</td>
      <td>${escapeHtml(horaInicio) || "&nbsp;"}</td>
    </tr>
    <tr>
      <td class="rs-firmas-lbl">N° acta:</td>
      <td colspan="2">${escapeHtml(nActa) || "&nbsp;"}</td>
      <td class="rs-firmas-lbl">Sede:</td>
      <td colspan="3">${escapeHtml(sede) || "&nbsp;"}</td>
      <td class="rs-firmas-lbl">Hora fin:</td>
      <td>${escapeHtml(horaFin) || "&nbsp;"}</td>
    </tr>
  `;
}

// ============================================================
// Módulo 2: Área de firmas (párrafos, NO tabla)
// ============================================================

/**
 * Construye el área de firmas espejando el documento original: bloques
 * de párrafos con DOS firmantes por línea en el orden Firma → Nombre →
 * Cargo, agrupados bajo "Miembros del Comité" (el original imprime 4
 * líneas de firmas) e "Invitados a la reunión" (1 línea). Las firmas
 * capturadas se dibujan en el espacio en blanco sobre la línea "Firma:".
 */
function buildFirmasSignatureArea(
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const miembrosField = findFieldByTypeAndLabel("participants", (l) => l === "miembros del comite");
  const invitadosField = findFieldByTypeAndLabel("participants", (l) => l === "invitados a la reunion");

  const miembros = parseParticipants(getValue(miembrosField));
  const invitados = parseParticipants(getValue(invitadosField));

  return `
    <p class="rs-firmas-group-title">Miembros del Comité</p>
    ${buildFirmasSignerRows(miembros, "miembros")}
    <p class="rs-firmas-group-title rs-firmas-group-title-gap">Invitados a la reunión</p>
    ${buildFirmasSignerRows(invitados, "invitados")}
  `;
}

/**
 * Filas de firmantes (2 por línea). El original trae un número fijo de
 * bloques como formulario imprimible; se conservan como mínimo y solo se
 * agregan más si sobran participantes.
 */
function buildFirmasSignerRows(
  rows: Record<string, string>[],
  mode: "miembros" | "invitados"
): string {
  const minRows = mode === "miembros" ? 4 : 1;
  const pairCount = Math.max(minRows, Math.ceil(rows.length / 2));

  let html = "";
  for (let p = 0; p < pairCount; p++) {
    const left = rows[p * 2];
    const right = rows[p * 2 + 1];
    html += `
      <div class="rs-firmas-row">
        ${buildFirmasSignerCell(left, mode)}
        ${buildFirmasSignerCell(right, mode)}
      </div>
    `;
  }
  return html;
}

/**
 * Un firmante: espacio para la firma (con la imagen si fue capturada),
 * línea "Firma:", "Nombre:" (negrita en Miembros, como el original) y
 * "Cargo en el comité:" / "Cargo:" según el grupo.
 */
function buildFirmasSignerCell(
  row: Record<string, string> | undefined,
  mode: "miembros" | "invitados"
): string {
  const nombre = row
    ? getRowValue(row, ["Nombres y Apellidos", "Nombre", "Nombre y Apellidos", "Nombres", "Nombre Completo"])
    : "";
  const cargo = row ? getRowValue(row, ["Cargo"]) : "";
  const firma = row ? getRowValue(row, ["Firma"]) : "";

  const cargoLabel = mode === "miembros" ? "Cargo en el comité:" : "Cargo:";
  const nombreLabel =
    mode === "miembros" ? "<b>Nombre:</b>" : "Nombre:";
  const sigImg =
    firma && firma.startsWith("data:image/")
      ? `<img class="rs-firmas-sig" src="${escapeHtml(firma)}" alt="Firma" />`
      : "";

  return `
    <div class="rs-firmas-signer">
      <p>Firma: <span class="rs-firmas-underline">${sigImg}</span></p>
      <p>${nombreLabel} ${escapeHtml(nombre)}</p>
      <p>${cargoLabel} ${escapeHtml(cargo)}</p>
    </div>
  `;
}

// ============================================================
// Construcción modular del HTML (Acta CCL / COPASST)
// ============================================================

/**
 * Construye el HTML completo del Acta, módulo por módulo, en el orden:
 *   Módulo 0: Encabezado + Datos generales
 *   Módulo 1: Verificación de asistencia (participantes)
 *   Módulo 2: Objetivo (CCL) / Orden del día (COPASST)
 *   Módulo 3: Desarrollo de la reunión (temas a tratar)
 *   Módulo 4: Evidencias fotográficas (4 fotos)
 *
 * Devuelve un string con el HTML listo para renderizar a PDF.
 */
export function buildActaModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission,
  isCopasst: boolean,
  isVigia: boolean = false
): string {
  const fields = template.fields;
  const data = submission.data ?? {};

  // Helpers para encontrar campos por label y por tipo
  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => {
      const lbl = normalizeText(f.label);
      return predicate(lbl);
    });

  const findFieldByType = (type: TemplateField["type"]): TemplateField | undefined =>
    fields.find((f) => f.type === type);

  const findFieldByTypeAndLabel = (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ): TemplateField | undefined =>
    fields.find((f) => f.type === type && predicate(normalizeText(f.label)));

  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };

  // ============================================================
  // Módulo 0: Encabezado + Datos generales
  // ============================================================
  const modulo0 = buildModule0GeneralData(fields, findField, getValue, data, isCopasst, isVigia);

  // ============================================================
  // Módulo 1: VERIFICACIÓN DE ASISTENCIA INTEGRANTES DEL COMITÉ
  // ============================================================
  const modulo1 = buildModule1Participants(findFieldByType, getValue);

  // ============================================================
  // Módulo 2: OBJETIVO DE LA REUNIÓN (CCL) / ORDEN DEL DÍA (COPASST)
  // ============================================================
  const modulo2 = buildModule2ObjetivoOrden(isCopasst, isVigia, findField, getValue);

  // ============================================================
  // Módulo 3: DESARROLLO DE LA REUNIÓN (TEMAS A TRATAR)
  // ============================================================
  const modulo3 = buildModule3Desarrollo(isCopasst, isVigia, findField, findFieldByType, findFieldByTypeAndLabel, getValue);

  // ============================================================
  // Módulo 4: EVIDENCIAS FOTOGRÁFICAS — fotos 10cm x 10cm en hoja aparte
  // ============================================================
  const modulo4 = buildModule4Evidencias(fields, data, { largePhotos: true });

  // El título del documento ya aparece en el encabezado de página
  // (drawHeader); el cuerpo empieza directo con la tabla de datos,
  // como en el formato original.
  return `
    <div class="rs-acta-document">
      ${modulo0}
      ${modulo1}
      ${modulo2}
      ${modulo3}
      ${modulo4}
    </div>
  `;
}

// ============================================================
// Módulo 0: Encabezado + Datos generales
// ============================================================

function buildModule0GeneralData(
  fields: TemplateField[],
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string,
  data: Record<string, string>,
  isCopasst: boolean = false,
  isVigia: boolean = false
): string {
  // Buscar cada campo por label
  // Tipo de Reunión: búsqueda robusta. Además de la etiqueta, se acepta
  // cualquier campo select cuyas opciones sean Ordinaria/Extraordinaria y,
  // si el campo hallado no trae valor, se busca el valor diligenciado en
  // TODOS los campos candidatos (cubre plantillas guardadas con el campo
  // duplicado o con otra etiqueta).
  const tipoCandidates = fields.filter((f) => {
    const lbl = normalizeText(f.label);
    if (lbl.includes("tipo") && lbl.includes("reunion")) return true;
    return (
      f.type === "select" &&
      (f.options ?? []).some((o) => /ordinaria|extraordinaria/i.test(o))
    );
  });
  const tipoReunionField = findField((l) => l.includes("tipo") && l.includes("reunion")) ?? tipoCandidates[0];
  let tipoReunion = getValue(tipoReunionField);
  if (!tipoReunion.trim()) {
    for (const c of tipoCandidates) {
      const v = (data[c.id] ?? "").trim();
      if (v) {
        tipoReunion = v;
        break;
      }
    }
  }
  if (!tipoReunion.trim() && tipoReunionField?.defaultValue) {
    tipoReunion = tipoReunionField.defaultValue;
  }
  const nActaField = findField((l) =>
    l.startsWith("n ") || l.startsWith("n°") || l === "n acta" || l.startsWith("n acta") || l.startsWith("nacta")
  );
  const fechaField = findField((l) => l === "fecha" || l.startsWith("fecha"));
  const horaInicioField = findField((l) =>
    l === "hora inicio" || l === "hora de inicio" || l.startsWith("hora inicio") || l.startsWith("horainicio")
  );
  const horaFinField = findField((l) =>
    l === "hora fin" || l === "hora de fin" || l.startsWith("hora fin") || l.startsWith("horafin")
  );
  const lugarField = findField((l) => l === "lugar" || l.startsWith("lugar"));

  const nActa = getValue(nActaField);
  const fecha = formatDateForDocx(getValue(fechaField));
  // Horas en formato 12 horas (a.m./p.m.), como pide el formato de acta.
  const horaInicio = formatTime12h(getValue(horaInicioField));
  const horaFin = formatTime12h(getValue(horaFinField));
  const lugar = getValue(lugarField);

  // Texto del comité debajo del valor (como en el formato original).
  const comiteEjemplo = isVigia
    ? "Vigía de Seguridad y Salud en el Trabajo (Vigía SST)"
    : isCopasst
    ? "Comité Paritario de Seguridad y Salud en el Trabajo (COPASST)"
    : "Comité Convivencia Laboral (CCL)";

  // Layout del formato original: bloque izquierdo con "Tipo de Reunión:"
  // (valor centrado debajo) y a la derecha los pares etiqueta/valor
  // apilados (N° acta, Fecha, Hora inicio, Hora fin, Lugar).
  const pairRow = (label: string, value: string) => `
        <tr>
          <td class="rs-acta-dato-label">${escapeHtml(label)}</td>
          <td class="rs-acta-dato-value">${escapeHtml(value) || "&nbsp;"}</td>
        </tr>
  `;

  return `
    <table class="rs-acta-datos">
      <tbody>
        <tr>
          <td class="rs-acta-tipo-reunion" rowspan="5">
            <div class="rs-acta-tipo-reunion-label">Tipo de Reunión:</div>
            <div class="rs-acta-tipo-reunion-value">${escapeHtml(tipoReunion) || "&nbsp;"}</div>
            <div class="rs-acta-tipo-reunion-comite">${escapeHtml(comiteEjemplo)}</div>
          </td>
          <td class="rs-acta-dato-label">N° acta</td>
          <td class="rs-acta-dato-value">${escapeHtml(nActa) || "&nbsp;"}</td>
        </tr>
        ${pairRow("Fecha:", fecha)}
        ${pairRow("Hora inicio:", horaInicio)}
        ${pairRow("Hora fin:", horaFin)}
        ${pairRow("Lugar:", lugar)}
      </tbody>
    </table>
  `;
}

// ============================================================
// Módulo 1: VERIFICACIÓN DE ASISTENCIA INTEGRANTES DEL COMITÉ
// ============================================================

function buildModule1Participants(
  findFieldByType: (type: TemplateField["type"]) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  // Buscar el primer campo tipo "participants"
  const participantsField = findFieldByType("participants");

  const value = getValue(participantsField);
  const rows = parseParticipants(value);

  // Marca "X" en la columna Si o No según el valor de asistencia.
  const asistMark = (v: string, wantsSi: boolean): string => {
    const n = normalizeText(v);
    if (!n) return "&nbsp;";
    const isSi = /^(si|x|s$)/.test(n);
    const isNo = /^no/.test(n);
    if (wantsSi && isSi) return "X";
    if (!wantsSi && isNo) return "X";
    return "&nbsp;";
  };

  // Construir las filas de la tabla de participantes
  let rowsHtml = "";
  if (rows.length === 0) {
    // Si no hay filas, mostrar al menos 5 filas vacías (estilo formulario)
    for (let i = 0; i < 5; i++) {
      rowsHtml += `<tr><td>${i + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
  } else {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const nombre = getRowValue(row, ["Nombres y Apellidos", "Nombre", "Nombre y Apellidos", "Nombres", "Nombre Completo"]);
      const cargo = getRowValue(row, ["Cargo"]);
      const asistio = getRowValue(row, ["Asistió", "Asistencia", "¿Asistió?"]);
      rowsHtml += `
        <tr>
          <td>${i + 1}</td>
          <td>${escapeHtml(nombre) || "&nbsp;"}</td>
          <td>${escapeHtml(cargo) || "&nbsp;"}</td>
          <td>${asistMark(asistio, true)}</td>
          <td>${asistMark(asistio, false)}</td>
        </tr>
      `;
    }
  }

  // Estructura del formato original: N° | Nombres y Apellidos | Cargo |
  // ¿Asistió? con subcolumnas Si / No.
  return `
    <h2 class="rs-section-title">1. VERIFICACIÓN DE ASISTENCIA INTEGRANTES DEL COMITÉ</h2>
    <table class="rs-participants-table">
      <thead>
        <tr>
          <th rowspan="2" style="width: 6%;">N°</th>
          <th rowspan="2" style="width: 44%;">Nombres y Apellidos</th>
          <th rowspan="2" style="width: 26%;">Cargo</th>
          <th colspan="2" style="width: 24%;">¿Asistió?</th>
        </tr>
        <tr>
          <th style="width: 12%;">Si</th>
          <th style="width: 12%;">No</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

/**
 * Devuelve el valor de una fila buscando por varios nombres de columna posibles.
 */
function getRowValue(row: Record<string, string>, possibleKeys: string[]): string {
  for (const key of possibleKeys) {
    const normKey = normalizeText(key);
    for (const rowKey of Object.keys(row)) {
      if (normalizeText(rowKey) === normKey) {
        return row[rowKey] ?? "";
      }
    }
    // Búsqueda parcial
    for (const rowKey of Object.keys(row)) {
      const nk = normalizeText(rowKey);
      if (nk.includes(normKey) || normKey.includes(nk)) {
        return row[rowKey] ?? "";
      }
    }
  }
  return "";
}

/**
 * Renderiza una celda de firma: si el valor es un data:image, mostrar la imagen;
 * si no, mostrar el texto.
 */
function renderSignatureCell(value: string): string {
  if (value.startsWith("data:image/")) {
    return `<img src="${escapeHtml(value)}" style="max-height: 50px; max-width: 150px; object-fit: contain;" alt="Firma" />`;
  }
  return escapeHtml(value) || "&nbsp;";
}

// ============================================================
// Módulo 2: OBJETIVO DE LA REUNIÓN (CCL) / ORDEN DEL DÍA (COPASST)
// ============================================================

function buildModule2ObjetivoOrden(
  isCopasst: boolean,
  isVigia: boolean,
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  // Para COPASST/VIGÍA SST: "Orden del día"; para CCL: "Objetivo de la reunión"
  const useOrden = isCopasst || isVigia;
  const objetivoField = useOrden
    ? findField((l) => l.startsWith("orden del dia") || l.startsWith("orden del d"))
    : findField((l) => (l.startsWith("objetivo") && l.includes("reunion")));
  // Si no se encuentra el campo esperado, intentar con el otro
  const finalField = objetivoField ??
    findField((l) => l.startsWith("objetivo") || l.startsWith("orden del dia"));

  const value = getValue(finalField);
  const title = useOrden ? "2. ORDEN DEL DÍA DE LA REUNIÓN" : "2. OBJETIVO DE LA REUNIÓN";

  return `
    <h2 class="rs-section-title">${escapeHtml(title)}</h2>
    <div class="rs-notepad-content rs-objetivo-list">
      ${renderNumberedMultilineText(value)}
    </div>
  `;
}

// ============================================================
// Módulo 3: DESARROLLO DE LA REUNIÓN (TEMAS A TRATAR)
// ============================================================

function buildModule3Desarrollo(
  isCopasst: boolean,
  isVigia: boolean,
  findField: (predicate: (lbl: string) => boolean) => TemplateField | undefined,
  findFieldByType: (type: TemplateField["type"]) => TemplateField | undefined,
  findFieldByTypeAndLabel: (
    type: TemplateField["type"],
    predicate: (lbl: string) => boolean
  ) => TemplateField | undefined,
  getValue: (field: TemplateField | undefined) => string
): string {
  const parts: string[] = [];

  // Título de la sección
  parts.push(`<h2 class="rs-section-title">3. DESARROLLO DE LA REUNIÓN (TEMAS A TRATAR)</h2>`);

  // 1. Verificación del quórum: + notepad "Desarrollo de la reunión"
  const desarrolloField = findField((l) => l.startsWith("desarrollo") && l.includes("reunion"));
  const desarrolloContent = getValue(desarrolloField);
  parts.push(`
    <p class="rs-desarrollo-item"><strong>1. Verificación del quórum:</strong></p>
    <div class="rs-notepad-content">${renderMultilineText(desarrolloContent)}</div>
  `);

  // 2. Lectura, revisión y aprobación del acta anterior (COPASST) o
  //    Lectura del acta anterior y verificación de compromisos (CCL)
  //    Usar el notepad "Lectura, revisión y aprobación del acta anterior"
  //    si existe; si no, usar el contenido del notepad "Desarrollo de la reunión".
  const lecturaField = findField((l) => l.startsWith("lectura") && l.includes("acta anterior"));
  const lecturaContent = getValue(lecturaField) || desarrolloContent;
  const lecturaTitle = (isCopasst || isVigia)
    ? "2. Lectura, revisión y aprobación del acta anterior:"
    : "2. Lectura del acta anterior y verificación de compromisos:";
  parts.push(`
    <p class="rs-desarrollo-item"><strong>${escapeHtml(lecturaTitle)}</strong></p>
    <div class="rs-notepad-content">${renderMultilineText(lecturaContent)}</div>
  `);

  // 3. Primera tabla de actividades (Tabla de actividades)
  //    Buscamos el campo activities-table cuyo label sea "tabla de actividades".
  const tablaActividadesField = findFieldByTypeAndLabel(
    "activities-table",
    (l) => l === "tabla de actividades"
  ) ?? findFieldByType("activities-table");
  const tablaActividadesValue = getValue(tablaActividadesField);
  if (tablaActividadesValue) {
    const tableHtml = buildActivitiesTableHtml(tablaActividadesValue);
    if (tableHtml) {
      parts.push(tableHtml);
    }
  }

  // 4. Capacitación al CCL/COPASST/VIGÍA SST: + notepad
  const capacitacionLabel = isVigia ? "capacitacion al vigia sst"
    : isCopasst ? "capacitacion al copasst"
    : "capacitacion al comite";
  const capacitacionField = findField((l) => l.startsWith(capacitacionLabel));
  const capacitacionContent = getValue(capacitacionField);
  const capacitacionTitle = isVigia ? "3. Capacitación al VIGÍA SST:"
    : isCopasst ? "3. Capacitación al COPASST:"
    : "3. Capacitación al Comité de Convivencia Laboral – CCL:";
  parts.push(`
    <p class="rs-desarrollo-item"><strong>${escapeHtml(capacitacionTitle)}</strong></p>
    <div class="rs-notepad-content">${renderMultilineText(capacitacionContent)}</div>
  `);

  // 5. Seguimiento y gestión del CCL/COPASST/VIGÍA SST: + notepad
  const seguimientoLabel = isVigia ? "seguimiento y gestion del vigia sst"
    : isCopasst ? "seguimiento y gestion del copasst"
    : "seguimiento y gestion del ccl";
  const seguimientoField = findField((l) => l.startsWith(seguimientoLabel));
  const seguimientoContent = getValue(seguimientoField);
  const seguimientoTitle = isVigia ? "4. Seguimiento y gestión del VIGÍA SST:"
    : isCopasst ? "4. Seguimiento y gestión del COPASST:"
    : "4. Seguimiento y gestión del CCL:";
  parts.push(`
    <p class="rs-desarrollo-item"><strong>${escapeHtml(seguimientoTitle)}</strong></p>
    <div class="rs-notepad-content">${renderMultilineText(seguimientoContent)}</div>
  `);

  // 6. Tabla de temas (Temas a tratar)
  const topicsField = findFieldByType("topics-table");
  const topicsValue = getValue(topicsField);
  if (topicsValue) {
    const topicsTableHtml = buildTopicsTableHtml(topicsValue);
    if (topicsTableHtml) {
      parts.push(topicsTableHtml);
    }
  }

  // 7. Proposiciones y varios: + textarea "Proposiciones y varios"
  const proposicionesField = findField((l) => l.startsWith("proposiciones y varios"));
  const proposicionesContent = getValue(proposicionesField);
  parts.push(`
    <p class="rs-desarrollo-item"><strong>5. Proposiciones y varios:</strong></p>
    <div class="rs-notepad-content">${renderMultilineText(proposicionesContent)}</div>
  `);

  // 8. Compromisos próxima reunión: + segunda tabla de actividades
  //    Buscamos el campo activities-table cuyo label empiece con "compromisos".
  const compromisosField = findFieldByTypeAndLabel(
    "activities-table",
    (l) => l.startsWith("compromisos")
  );
  const compromisosValue = getValue(compromisosField);
  if (compromisosValue) {
    const compromisosTableHtml = buildActivitiesTableHtml(compromisosValue);
    if (compromisosTableHtml) {
      parts.push(`<p class="rs-desarrollo-item"><strong>6. Compromisos próxima reunión:</strong></p>`);
      parts.push(compromisosTableHtml);
    }
  }

  // 9. Próxima Reunión: + month-year value
  const proximaReunionField = findField((l) => l === "proxima reunion" || l.startsWith("proxima reunion"));
  const proximaReunionValue = getValue(proximaReunionField);
  const proximaReunionFormatted = proximaReunionValue ? formatMonthYearForDocx(proximaReunionValue) : "";
  parts.push(`
    <p class="rs-desarrollo-item"><strong>Próxima Reunión:</strong> ${escapeHtml(proximaReunionFormatted) || "&nbsp;"}</p>
  `);

  return parts.join("\n");
}

// ============================================================
// Módulo 4: EVIDENCIAS FOTOGRÁFICAS
// ============================================================

function buildModule4Evidencias(
  fields: TemplateField[],
  data: Record<string, string>,
  opts: { largePhotos?: boolean } = {}
): string {
  // Buscar los campos "Foto 1", "Foto 2", "Foto 3", "Foto 4"
  const fotoLabels = ["Foto 1", "Foto 2", "Foto 3", "Foto 4"];
  const fotoFields: TemplateField[] = [];
  for (const fotoLabel of fotoLabels) {
    const normFoto = normalizeText(fotoLabel);
    const found = fields.find((f) => {
      const lbl = normalizeText(f.label);
      return lbl === normFoto && f.type === "image";
    });
    if (found) fotoFields.push(found);
  }

  const sectionTitle = `<h2 class="rs-section-title">4. EVIDENCIAS FOTOGRÁFICAS</h2>`;

  // Modo acta (GS-FR-06): fotos de 10cm x 10cm en una HOJA APARTE.
  // El marcador .rs-force-page-break hace que la sección empiece siempre
  // en una página nueva; el wrapper .rs-evidencias-section es inseparable.
  if (opts.largePhotos) {
    const fotoCells = fotoLabels.map((label, idx) => {
      const field = fotoFields[idx];
      const value = field ? (data[field.id] ?? "") : "";
      const imgHtml = value && value.startsWith("data:image/")
        ? `<img src="${escapeHtml(value)}" alt="${escapeHtml(label)}" style="width: 378px; height: 378px; object-fit: cover; display: block; margin: 0 auto;" />`
        : `<div class="rs-asist-photo-placeholder">FOTO ${idx + 1}</div>`;
      return `<td class="rs-asist-photo-cell">${imgHtml}</td>`;
    });
    const row1 = fotoCells.slice(0, 2).join("");
    const row2 = fotoCells.slice(2, 4).join("");

    return `
      <div class="rs-force-page-break"></div>
      <div class="rs-evidencias-section">
        ${sectionTitle}
        <table class="rs-asist-photos-table">
          <tbody>
            <tr>${row1}</tr>
            <tr>${row2}</tr>
          </tbody>
        </table>
      </div>
    `;
  }

  // Construir las celdas de fotos (grid 2x2)
  const fotoCells = fotoLabels.map((label, idx) => {
    const field = fotoFields[idx];
    const value = field ? (data[field.id] ?? "") : "";
    const imgHtml = value && value.startsWith("data:image/")
      ? `<img src="${escapeHtml(value)}" alt="${escapeHtml(label)}" style="max-width: 100%; max-height: 240px; object-fit: contain; display: block; margin: 0 auto;" />`
      : `<div class="rs-photo-placeholder">${escapeHtml(label)}</div>`;
    return `
      <td class="rs-photo-cell">
        <div class="rs-photo-label">${escapeHtml(label)}</div>
        <div class="rs-photo-image">${imgHtml}</div>
      </td>
    `;
  });

  // Distribuir en 2 filas de 2 columnas
  const row1 = fotoCells.slice(0, 2).join("");
  const row2 = fotoCells.slice(2, 4).join("");

  return `
    ${sectionTitle}
    <table class="rs-photos-table">
      <tbody>
        <tr>${row1}</tr>
        <tr>${row2}</tr>
      </tbody>
    </table>
  `;
}

// ============================================================
// Helpers para construir HTML
// ============================================================

/**
 * Escapa caracteres especiales HTML para evitar inyección.
 */
function escapeHtml(s: string): string {
  if (!s) return "";
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Renderiza texto multilínea preservando los saltos de línea.
 * Cada línea se envuelve en un <p> para mejor separación visual.
 */
/**
 * Convierte una hora a formato 12 horas con indicador a.m./p.m.
 * "08:00" → "08:00 a.m.", "14:30" → "02:30 p.m.". Si el valor ya trae
 * indicador am/pm o no es una hora reconocible, se devuelve tal cual.
 */
export function formatTime12h(value: string): string {
  const v = (value || "").trim();
  if (!v) return "";
  if (/[ap]\.?m\.?/i.test(v)) return v;
  const m = v.match(/^(\d{1,2})[:.](\d{2})(?::(\d{2}))?$/);
  if (!m) return v;
  const h = parseInt(m[1], 10);
  if (h < 0 || h > 23) return v;
  const suf = h < 12 ? "a.m." : "p.m.";
  let h12 = h % 12;
  if (h12 === 0) h12 = 12;
  const hh = String(h12).padStart(2, "0");
  return `${hh}:${m[2]} ${suf}`;
}

/**
 * Convierte el marcado **texto** en <strong>texto</strong> sobre una línea
 * ya escapada (se escapa primero y solo se insertan etiquetas).
 */
function applyBoldMarkup(escapedLine: string): string {
  return escapedLine.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

function renderMultilineText(text: string): string {
  if (!text || !text.trim()) {
    return '<p class="rs-empty">&nbsp;</p>';
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return '<p class="rs-empty">&nbsp;</p>';
  }
  return lines
    .map((line) => `<p>${applyBoldMarkup(escapeHtml(line))}</p>`)
    .join("");
}

/**
 * Igual que renderMultilineText pero numerando las líneas (1., 2., …)
 * como en la lista del documento original. Las líneas que ya comienzan
 * con un número conservan el suyo y no consumen el contador.
 */
function renderNumberedMultilineText(text: string): string {
  if (!text || !text.trim()) {
    return '<p class="rs-empty">&nbsp;</p>';
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return '<p class="rs-empty">&nbsp;</p>';
  }
  let n = 0;
  return lines
    .map((line) => {
      const own = line.trim().match(/^(\d{1,2})\s*[.)\-]\s+/);
      if (own) {
        // Línea ya numerada: conserva su número y el contador continúa
        // a partir de él para los puntos siguientes.
        n = parseInt(own[1], 10);
        return `<p>${own[1]}. ${applyBoldMarkup(escapeHtml(line.trim().slice(own[0].length)))}</p>`;
      }
      n += 1;
      return `<p>${n}. ${applyBoldMarkup(escapeHtml(line))}</p>`;
    })
    .join("");
}

/**
 * Construye una tabla HTML para un campo "activities-table".
 * Las columnas son: Actividad, Responsable, Mes de ejecución, Estado.
 */
function buildActivitiesTableHtml(value: string): string | null {
  const rows = parseActivitiesTableRows(value);
  if (rows.length === 0) return null;

  const headerCells = `
    <th style="width: 40%;">Actividad</th>
    <th style="width: 25%;">Responsable</th>
    <th style="width: 20%;">Mes de ejecución</th>
    <th style="width: 15%;">Estado</th>
  `;

  const bodyRows = rows
    .map((row) => {
      const mes = row.mesEjecucion ? formatMonthYearForDocx(row.mesEjecucion) : "";
      return `
        <tr>
          <td>${escapeHtml(row.actividad) || "&nbsp;"}</td>
          <td>${escapeHtml(row.responsable) || "&nbsp;"}</td>
          <td>${escapeHtml(mes) || "&nbsp;"}</td>
          <td>${escapeHtml(row.estado) || "&nbsp;"}</td>
        </tr>
      `;
    })
    .join("");

  return `
    <table class="rs-activities-table">
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>
  `;
}

/**
 * Construye una tabla HTML jerárquica para un campo "topics-table".
 * Cada tema se muestra como una fila con cabecera (colSpan = 3) y sus
 * aspectos como filas debajo.
 */
function buildTopicsTableHtml(value: string): string | null {
  const topics = parseTopicsTableRows(value);
  if (topics.length === 0) return null;

  const headerCells = `
    <th style="width: 50%;">Aspecto para revisar</th>
    <th style="width: 15%;">Revisado</th>
    <th style="width: 35%;">Observaciones</th>
  `;

  const bodyRows: string[] = [];
  for (const topic of topics) {
    bodyRows.push(`
      <tr class="rs-topic-header">
        <td colspan="3">Tema: ${escapeHtml(topic.tema) || "&nbsp;"}</td>
      </tr>
    `);
    for (const aspect of topic.aspectos) {
      bodyRows.push(`
        <tr>
          <td>${escapeHtml(aspect.aspecto) || "&nbsp;"}</td>
          <td>${escapeHtml(aspect.revisado) || "&nbsp;"}</td>
          <td>${escapeHtml(aspect.observaciones) || "&nbsp;"}</td>
        </tr>
      `);
    }
  }

  return `
    <table class="rs-topics-table">
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${bodyRows.join("")}</tbody>
    </table>
  `;
}

/**
 * Formatea una fecha (YYYY-MM-DD o DD/MM/YYYY o texto) para mostrar
 * en el PDF. Devuelve el valor original si no coincide con ningún
 * formato conocido.
 */
function formatDateForDocx(value: string): string {
  if (!value) return "";
  // ISO: 2026-08-15
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    const y = iso[1];
    const m = parseInt(iso[2], 10);
    const d = parseInt(iso[3], 10);
    const months = [
      "enero", "febrero", "marzo", "abril", "mayo", "junio",
      "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
    ];
    const monthName = months[m - 1] ?? iso[2];
    return `${d} de ${monthName} de ${y}`;
  }
  return value;
}

// ============================================================
// Extracción de metadatos de texto plano (para documentos modulares)
// ============================================================

/**
 * Extrae texto de un archivo almacenado como dataUrl.
 * Soporta DOCX (mammoth), XLSX (SheetJS), DOC (binario) y texto plano.
 */
async function extractTextFromDataUrl(fileDataUrl: string, fileName: string): Promise<string> {
  const name = (fileName || "").toLowerCase();
  const arrayBuffer = dataUrlToArrayBuffer(fileDataUrl);

  // DOCX: usar mammoth + leer headers/footers del ZIP (mammoth NO los
  // extrae, y ahí vive la tabla de Código/Versión/Fecha de vigencia).
  if (name.endsWith(".docx")) {
    let text = "";
    try {
      const mammoth: any = await import("mammoth");
      const result = await mammoth.extractRawText({ arrayBuffer }).catch(() =>
        mammoth.extractRawText({ buffer: arrayBuffer })
      );
      text = result?.value || "";
    } catch { /* noop */ }
    try {
      const JSZip: any = await import("jszip");
      const zip = await JSZip.loadAsync(arrayBuffer);
      const headerFiles = Object.keys(zip.files).filter(
        (n: string) => /^word\/(header|footer)\d*\.xml$/i.test(n)
      );
      for (const fname of headerFiles) {
        const xml: string = await zip.files[fname].async("string");
        // Extraer párrafo a párrafo: los runs (<w:t>) de un MISMO párrafo
        // son fragmentos del mismo texto (p.ej. "Versión: " + "0" + "3") y
        // se concatenan SIN espacios. Unir todos los runs del XML con un
        // espacio rompe valores como "03" o "22 de agosto de 2026".
        const paragraphs = xml.split(/<\/w:p>/i);
        const paragraphTexts: string[] = [];
        for (const p of paragraphs) {
          const runs = p.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [];
          const t = runs.map((m: string) => m.replace(/<[^>]+>/g, "")).join("");
          if (t.trim().length > 0) paragraphTexts.push(t.trim());
        }
        const headerText = paragraphTexts.join(" ");
        if (headerText.trim()) text += "\n" + headerText;
      }
    } catch { /* noop */ }
    return text;
  }

  // XLSX: usar SheetJS
  if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
    try {
      const XLSX: any = await import("xlsx");
      const workbook = XLSX.read(arrayBuffer, { type: "array" });
      const lines: string[] = [];
      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "" });
        for (const row of rows) {
          const cells = row.map((c: any) => String(c ?? "").trim()).filter((c: string) => c !== "");
          if (cells.length > 0) lines.push(cells.join(" | "));
        }
      }
      return lines.join("\n");
    } catch { return ""; }
  }

  // DOC (Word 97-2003): extraer texto legible del binario
  if (name.endsWith(".doc")) {
    try {
      const bytes = new Uint8Array(arrayBuffer);
      let text = "";
      let currentRun = "";
      for (let i = 0; i < bytes.length; i++) {
        const b = bytes[i];
        if ((b >= 32 && b <= 126) || b === 10 || b === 13 || (b >= 160 && b <= 255)) {
          currentRun += String.fromCharCode(b);
        } else {
          if (currentRun.length > 3) text += currentRun + "\n";
          currentRun = "";
        }
      }
      if (currentRun.length > 3) text += currentRun;
      return text;
    } catch { return ""; }
  }

  return "";
}

/**
 * Extrae código, versión y fecha de vigencia de un texto plano.
 * Busca patrones como "CÓDIGO: GS-FR-23", "VERSIÓN: 02",
 * "FECHA DE VIGENCIA: 01 de marzo de 2025".
 */
export function extractMetadataFromPlainText(text: string): { code: string; version: string; date: string } {
  const result = { code: "", version: "", date: "" };
  if (!text) return result;

  // Código: busca "Código: XXX-XX-XX" o "CÓDIGO: XXX". La extracción
  // párrafo a párrafo ya produce el valor limpio; se recortan espacios
  // de borde por seguridad.
  const codeMatch = text.match(/c[oó]digo\s*:\s*([A-Z]{1,6}[-_]?\d{0,3}[A-Z0-9\-_]*)/i);
  if (codeMatch && codeMatch[1]) result.code = codeMatch[1].replace(/\s+/g, "").trim();

  // Versión: busca "Versión: XX" o "VERSIÓN: 02". Tolerante a espacios
  // entre dígitos generados por los runs del XML ("0 3" → "03").
  const versionMatch = text.match(/versi[oó]n\s*:\s*(\d(?:[\s\d]{0,5}\d)?)/i);
  if (versionMatch && versionMatch[1]) result.version = versionMatch[1].replace(/\s+/g, "").trim();

  // Fecha de vigencia / actualización: "Fecha de vigencia: DD de MES de
  // YYYY", "Fecha de Actualización: …" y también la forma corta del acta
  // "Fecha actualización: …" (sin "de").
  const dateMatch = text.match(/fecha\s+(?:de\s+)?(?:vigencia|actualizaci[oó]n|emisi[oó]n|creaci[oó]n|elaboraci[oó]n)\s*:\s*([\d]{1,2}\s+de\s+\w+\s+de\s+\d{4}|[\d]{1,2}[\/\-][\d]{1,2}[\/\-]\d{4}|\d{4}[\/\-]\d{2}[\/\-]\d{2})/i);
  if (dateMatch && dateMatch[1]) result.date = dateMatch[1].trim().replace(/\s+/g, " ");

  return result;
}

/**
 * Genera el HTML de la tabla de metadatos (Código, Versión, Fecha de vigencia)
 * con borde verde, como se muestra en el documento original.
 */
function buildMetadataTableHtml(code: string, version: string, date: string): string {
  if (!code && !version && !date) return "";
  return `
    <table style="border: 2px solid #008000; border-collapse: collapse; margin: 0 0 16px auto; width: auto; font-size: 9pt;">
      ${code ? `<tr><td style="border: 1px solid #008000; padding: 2px 8px; background: #f0fff0;"><strong>Código:</strong> ${escapeHtml(code)}</td></tr>` : ""}
      ${version ? `<tr><td style="border: 1px solid #008000; padding: 2px 8px; background: #f0fff0;"><strong>Versión:</strong> ${escapeHtml(version)}</td></tr>` : ""}
      ${date ? `<tr><td style="border: 1px solid #008000; padding: 2px 8px; background: #f0fff0;"><strong>Fecha de vigencia:</strong> ${escapeHtml(date)}</td></tr>` : ""}
    </table>
  `;
}

// ============================================================
// Renderizado HTML → PDF (html2canvas + jsPDF)
// ============================================================

/**
 * Renderiza un HTML string a PDF multi-página A4 con html2canvas + jsPDF.
 * Si se provee headerConfig, dibuja un encabezado de 3 columnas en cada página.
 *
 * Devuelve { content: base64, dataUrl } o null si falla.
 */
// ============================================================
// ANÁLISIS DE TINTA EN EL CANVAS (px reales)
// ------------------------------------------------------------
// html2canvas re-layouta el contenido dentro de su clon con métricas
// de fuente propias, por lo que el canvas puede quedar MÁS ALTO que el
// DOM original (deriva de ~2-3%). Los breakpoints calculados con
// domToCanvasScale (canvas.height / containerRect.height del DOM
// exterior) quedan entonces sistemáticamente POR ENCIMA de su posición
// real en el canvas y el troceado corta glifos a media altura (ej: la
// última línea de la nota de constancia). Estas utilidades leen los
// píxeles reales del canvas y son inmunes a esa deriva.
// ============================================================

const INK_LUMINANCE_THRESHOLD = 200; // gris < 200 cuenta como tinta (incluye bordes antialiased)
const WHITE_LUMINANCE_THRESHOLD = 230; // fila "franca": todos los px ≥ 230

/**
 * ¿Hay tinta (algún px oscuro) en la fila y del buffer ImageData dentro
 * de la franja capturada? El buffer cubre columnas [0, imgWidth) y su
 * stride es imgWidth (ancho de la ventana, NO el ancho del canvas).
 */
function canvasRowHasInk(
  data: Uint8ClampedArray,
  imgWidth: number,
  y: number,
  yOrigin: number
): boolean {
  const off = (y - yOrigin) * imgWidth * 4;
  const span = imgWidth * 4;
  for (let i = 0; i < span; i += 4) {
    const r = data[off + i];
    const g = data[off + i + 1];
    const b = data[off + i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (lum < INK_LUMINANCE_THRESHOLD) return true;
  }
  return false;
}

/** ¿Es la fila y una fila "franca" (todo blanco) en el buffer capturado? */
function canvasRowIsWhite(
  data: Uint8ClampedArray,
  imgWidth: number,
  y: number,
  yOrigin: number
): boolean {
  const off = (y - yOrigin) * imgWidth * 4;
  const span = imgWidth * 4;
  for (let i = 0; i < span; i += 4) {
    const r = data[off + i];
    const g = data[off + i + 1];
    const b = data[off + i + 2];
    if (
      0.299 * r + 0.587 * g + 0.114 * b < WHITE_LUMINANCE_THRESHOLD
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Encuentra, alrededor de una banda aproximada (posición DOM escalada),
 * el grupo contiguo de filas con tinta del canvas. Devuelve el grupo que
 * más se solapa con la banda aproximada, o null si no hay tinta en la
 * ventana de búsqueda. Inmune a la deriva DOM→canvas.
 * - La tolerancia de hueco entre filas de tinta (24px) cubre el
 *   interlineado a escala 2 (≈15px) para que las líneas de un mismo
 *   párrafo queden en UN solo grupo.
 * - Los bordes finos de tabla (1-3px seguidos de un hueco ≥10px) se
 *   recortan del inicio del grupo para no arrastrarlos.
 */
function findInkGroupAround(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  x0: number,
  x1: number,
  approxTop: number,
  approxBottom: number,
  windowBefore = 70,
  windowAfter = 90
): { top: number; bottom: number } | null {
  const yA = Math.max(0, Math.floor(approxTop - windowBefore));
  const yB = Math.min(ctx.canvas.height - 1, Math.ceil(approxBottom + windowAfter));
  if (yB <= yA) return null;
  const imgWidth = x1 - x0;
  const img = ctx.getImageData(x0, yA, imgWidth, yB - yA + 1);
  const data = img.data;
  const inkRows: number[] = [];
  for (let y = yA; y <= yB; y++) {
    if (canvasRowHasInk(data, imgWidth, y, yA)) inkRows.push(y);
  }
  if (inkRows.length === 0) return null;
  // Agrupar filas de tinta con huecos ≤ 24px (interlineado incluido)
  const groups: number[][] = [];
  let cur: number[] = [inkRows[0]];
  for (let i = 1; i < inkRows.length; i++) {
    const y = inkRows[i];
    if (y - cur[cur.length - 1] > 24) {
      groups.push(cur);
      cur = [y];
    } else {
      cur.push(y);
    }
  }
  groups.push(cur);
  // Elegir el grupo que más se solapa con la banda aproximada
  let bestRows: number[] | null = null;
  let bestOverlap = 0;
  for (const rows of groups) {
    const top = rows[0];
    const bottom = rows[rows.length - 1];
    const overlap = Math.min(bottom, approxBottom) - Math.max(top, approxTop);
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      bestRows = rows;
    }
  }
  if (!bestRows) return null;
  // Recortar bordes finos de tabla al inicio del grupo
  let idx0 = 0;
  while (idx0 + 1 < bestRows.length && bestRows[idx0 + 1] - bestRows[idx0] <= 3) {
    idx0++;
  }
  if (idx0 > 0 && idx0 + 1 < bestRows.length && bestRows[idx0 + 1] - bestRows[idx0] >= 10) {
    idx0++; // la run inicial fina era un borde; saltar el hueco
  }
  return { top: bestRows[idx0], bottom: bestRows[bestRows.length - 1] };
}

/**
 * Repara un corte que cae sobre tinta (glifos partidos a media altura por
 * la deriva DOM→canvas): si en [yEnd-6, yEnd) hay tinta y también en
 * (yEnd, yEnd+6], busca hacia arriba una banda blanca de ≥9px dentro de
 * [yStart + minAdvance, yEnd - 7] y devuelve esa posición (el trozo de
 * contenido por debajo del nuevo corte pasa íntegro a la página
 * siguiente). Si no hay cruce de tinta o no se encuentra banda franca,
 * devuelve yEnd sin cambios.
 */
function adjustCutToWhitespace(
  ctx: CanvasRenderingContext2D | null,
  canvasWidth: number,
  x0: number,
  x1: number,
  yStart: number,
  yEnd: number,
  minAdvance = 100,
  maxLookBack = 90
): number {
  if (!ctx) return yEnd;
  if (yEnd <= yStart + minAdvance) return yEnd;
  // La ventana de lectura cubre TODO el rango de análisis:
  // [floor - 5, yEnd + 6] (banda franca incluida).
  const floor = Math.max(yStart + minAdvance, yEnd - maxLookBack);
  const yA = Math.max(0, Math.floor(Math.min(yEnd - 6, floor - 5)));
  const yB = Math.min(ctx.canvas.height - 1, Math.ceil(yEnd + 6));
  if (yB <= yA + 1) return yEnd;
  const imgWidth = x1 - x0;
  const img = ctx.getImageData(x0, yA, imgWidth, yB - yA + 1);
  const data = img.data;
  const inkAbove = (() => {
    for (let y = yEnd - 6; y < yEnd; y++) {
      if (canvasRowHasInk(data, imgWidth, y, yA)) return true;
    }
    return false;
  })();
  const inkBelow = (() => {
    for (let y = yEnd + 1; y <= yEnd + 6; y++) {
      if (canvasRowHasInk(data, imgWidth, y, yA)) return true;
    }
    return false;
  })();
  if (!inkAbove || !inkBelow) return yEnd; // el corte no parte glifos
  // Buscar la banda franca más cercana por debajo de yEnd - 7
  for (let c = yEnd - 7; c >= floor; c--) {
    let white = true;
    for (let y = c - 4; y <= c + 4 && white; y++) {
      if (y < yA || y > yB) {
        white = false;
        break;
      }
      if (!canvasRowIsWhite(data, imgWidth, y, yA)) white = false;
    }
    if (white) return c;
  }
  return yEnd; // sin banda franca disponible: cortar donde se pueda
}

async function renderHtmlToPdf(
  htmlContent: string,
  headerConfig?: HeaderConfig,
  landscape?: boolean,
  pageFormat?: "a4" | "tabloid"
): Promise<{ content: string; dataUrl: string } | null> {
  const LOG_PREFIX = "[docx-fill-pdf:render]";
  console.log(LOG_PREFIX, "creando contenedor temporal... landscape:", !!landscape, "format:", pageFormat ?? "a4");

  // Dimensiones según formato y orientación @ 96dpi
  // A4: 794px x 1123px (portrait), 1123px x 794px (landscape)
  // Tabloid: 1224px x 1584px (portrait), 1584px x 1224px (landscape)
  let containerWidth: number;
  let containerPadding: string;
  let pdfFormat: string;
  let pdfOrientation: "portrait" | "landscape";

  if (pageFormat === "tabloid") {
    // Tabloid (Ledger): 11" x 17" = 1056pt x 1632pt
    // @ 96dpi: 1056px x 1632px
    containerWidth = landscape ? 1584 : 1224;
    containerPadding = landscape ? "6px 28px 28px 28px" : "6px 40px 28px 40px";
    pdfFormat = "tabloid";
    pdfOrientation = landscape ? "landscape" : "portrait";
  } else {
    // A4 (default)
    containerWidth = landscape ? 1123 : 794;
    containerPadding = landscape ? "6px 24px 28px 24px" : "6px 36px 28px 36px";
    pdfFormat = "a4";
    pdfOrientation = landscape ? "landscape" : "portrait";
  }

  const container = document.createElement("div");
  container.id = "rs-pdf-container";
  container.style.position = "fixed";
  container.style.left = "-99999px";
  container.style.top = "0";
  container.style.width = containerWidth + "px";
  container.style.padding = containerPadding;
  container.style.background = "#ffffff";
  container.style.color = "#000000";
  container.style.fontFamily = "'Calibri', 'Arial', 'Helvetica', sans-serif";
  container.style.fontSize = "10.5pt";
  container.style.lineHeight = "1.4";
  container.style.boxSizing = "border-box";
  container.innerHTML = `
    <style>${getFormStyles()}</style>
    ${htmlContent}
  `;
  document.body.appendChild(container);
  console.log(LOG_PREFIX, "  contenedor agregado al DOM");

  try {
    // Esperar las fuentes del documento antes de renderizar: reduce la
    // deriva de layout entre el DOM exterior y el clon de html2canvas.
    try {
      if (typeof (document as any)?.fonts?.ready?.then === "function") {
        await (document as any).fonts.ready;
      }
    } catch {}
    // Renderizar el contenedor a canvas con html2canvas
    console.log(LOG_PREFIX, "importando html2canvas...");
    const html2canvasModule: any = await import("html2canvas");
    const html2canvasFn =
      html2canvasModule?.default ?? html2canvasModule?.html2canvas ?? html2canvasModule;
    if (typeof html2canvasFn !== "function") {
      console.error(
        LOG_PREFIX,
        "  html2canvas no es función después del import (module keys:",
        Object.keys(html2canvasModule ?? {}),
        ")"
      );
      return null;
    }
    console.log(LOG_PREFIX, "  html2canvas OK, renderizando container...");

    const canvas = await html2canvasFn(container, {
      scale: 2,
      useCORS: true,
      backgroundColor: "#ffffff",
      logging: false,
      windowWidth: containerWidth,
    });
    console.log(
      LOG_PREFIX,
      "  canvas listo, dimensiones:",
      canvas.width,
      "x",
      canvas.height
    );

    // Convertir canvas → PDF multi-página con jsPDF
    console.log(LOG_PREFIX, "importando jsPDF...");
    const { jsPDF } = await import("jspdf");
    console.log(LOG_PREFIX, "  jsPDF OK, creando PDF...");
    const pdf = new jsPDF({
      unit: "pt",
      format: pdfFormat,
      orientation: pdfOrientation,
      compress: true,
    });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    console.log(LOG_PREFIX, "  page size:", pageWidth, "x", pageHeight);

    const imgWidth = pageWidth;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;
    console.log(LOG_PREFIX, "  img dimensions:", imgWidth, "x", imgHeight);

    // Si hay headerConfig, reservar espacio para el HEADER (encabezado)
    const hasHeader = !!headerConfig && (
      !!headerConfig.companyName ||
      !!headerConfig.title ||
      !!headerConfig.code ||
      !!headerConfig.logoDataUrl
    );
    const headerHeight = hasHeader ? 72 : 0;
    const contentHeight = pageHeight - headerHeight;
    console.log(LOG_PREFIX, "  hasHeader:", hasHeader, "headerHeight:", headerHeight);

    const imgData = canvas.toDataURL("image/jpeg", 0.92);
    console.log(LOG_PREFIX, "  imgData length:", imgData.length);

    // Pre-cargar el logo como imagen si existe
    let logoImg: string | null = null;
    let logoFormat: "PNG" | "JPEG" = "PNG";
    if (hasHeader && headerConfig?.logoDataUrl) {
      try {
        const logoDataUrl = headerConfig.logoDataUrl;
        if (logoDataUrl.startsWith("data:image/png")) {
          logoFormat = "PNG";
        } else if (logoDataUrl.startsWith("data:image/jpeg") || logoDataUrl.startsWith("data:image/jpg")) {
          logoFormat = "JPEG";
        }
        logoImg = logoDataUrl;
      } catch (e) {
        console.warn(LOG_PREFIX, "  no se pudo procesar el logo:", e);
      }
    }

    // Función para dibujar el encabezado en la página actual
    const drawHeaderOnCurrentPage = (pageNum: number) => {
      if (!hasHeader || !headerConfig) return;
      drawHeader(pdf, headerConfig, pageWidth, pageHeight, headerHeight, logoImg, logoFormat, pageNum);
    };

    // ============================================================
    // Paginación con HEADER en cada página + SMART PAGE BREAKS
    // ============================================================
    // SISTEMA DE COORDENADAS de jsPDF:
    //   (0, 0) = esquina SUPERIOR izquierda.
    //   y crece hacia ABAJO.
    //   y = 0 → parte SUPERIOR de la página.
    //   y = pageHeight → parte INFERIOR de la página.
    //
    // El HEADER se dibuja en y = 0..headerHeight (parte SUPERIOR).
    // El área de contenido visible es y = headerHeight..pageHeight.
    //
    // SMART PAGE BREAKS (con slicing de canvas):
    // Cada página muestra EXACTAMENTE el contenido entre [yStart, yEnd]
    // del canvas, recortando un slice con un canvas temporal. Así:
    //   - Si cortamos ANTES del teórico (yEnd < theoreticalEnd), el
    //     espacio sobrante queda como blanco al final de la página
    //     y NINGÚN elemento se divide entre dos páginas.
    //   - Si un elemento es más alto que una página completa, no hay
    //     breakpoint disponible y se corta forzadamente en el teórico
    //     (única opción, caso extremo).

    const scaleFactor = imgWidth / canvas.width; // pt por px de canvas
    const pageContentCanvasPx = contentHeight / scaleFactor; // px de canvas por página
    console.log(
      LOG_PREFIX,
      "  scaleFactor (pt/px):",
      scaleFactor,
      "pageContentCanvasPx:",
      pageContentCanvasPx
    );

    // ------------------------------------------------------------
    // Recopilar breakpoints (bordes Y en px de canvas) de elementos
    // que NO deberían quedar cortados entre páginas.
    // ------------------------------------------------------------
    const UNBREAKABLE_SELECTORS = [
      "tr",
      "img",
      "p",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      ".rs-participants-section",
      ".rs-injected-img",
      ".rs-asist-soportes-section",
      ".rs-evidencias-section",
      ".rs-attendance-note",
      ".rs-seacor-qtable",
      ".rs-seacor-opt-wrap",
      ".rs-i27-qtable",
      ".rs-i27-sino",
      "table",
      "hr",
    ];
    const containerRect = container.getBoundingClientRect();
    const domToCanvasScale = canvas.height / containerRect.height;
    // Diagnóstico de deriva DOM↔canvas: si el clon de html2canvas
    // layouta más alto que el DOM exterior, esta escala ≠ 2 y los
    // breakpoints DOM quedan desalineados (los píxeles son la verdad).
    console.log(
      LOG_PREFIX,
      "  escala DOM→canvas:",
      domToCanvasScale.toFixed(4),
      "| canvas:",
      canvas.width + "x" + canvas.height,
      "| containerRect:",
      containerRect.width + "x" + containerRect.height
    );
    const breakPointsSet = new Set<number>();
    breakPointsSet.add(0);
    breakPointsSet.add(canvas.height);
    for (const sel of UNBREAKABLE_SELECTORS) {
      const els = container.querySelectorAll(sel);
      els.forEach((el) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        if (r.height === 0) return;
        const top = (r.top - containerRect.top) * domToCanvasScale;
        const bottom = (r.bottom - containerRect.top) * domToCanvasScale;
        if (top >= 0 && top <= canvas.height) breakPointsSet.add(top);
        if (bottom >= 0 && bottom <= canvas.height) breakPointsSet.add(bottom);
      });
    }
    const breakPoints = Array.from(breakPointsSet).sort((a, b) => a - b);
    console.log(
      LOG_PREFIX,
      "  breakpoints recolectados:",
      breakPoints.length,
      "elementos insecables"
    );

    // ------------------------------------------------------------
    // SALTOS DE PÁGINA FORZADOS: los elementos .rs-force-page-break
    // marcan posiciones donde DEBE empezar una nueva página (ej: la
    // sección SOPORTES del Formato de asistencia a formación va
    // siempre en una hoja aparte de la tabla de datos). Si no hay
    // marcadores, el comportamiento es idéntico al anterior.
    // ------------------------------------------------------------
    const forcedBreaks: number[] = [];
    container.querySelectorAll(".rs-force-page-break").forEach((el) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      const top = (r.top - containerRect.top) * domToCanvasScale;
      if (top > 0 && top < canvas.height) forcedBreaks.push(top);
    });
    forcedBreaks.sort((a, b) => a - b);
    console.log(
      LOG_PREFIX,
      "  saltos forzados:",
      forcedBreaks.length,
      forcedBreaks.map((f) => f.toFixed(0))
    );

    // ------------------------------------------------------------
    // KEEP-TOGETHER: bloques que NUNCA deben quedar cortados entre
    // dos páginas, aunque el corte elegido (teórico, breakpoint o
    // forzado) caiga dentro de ellos. Hoy: la nota de constancia de
    // firma digital de los formatos de asistencia (attendance-note.ts).
    //
    // La posición aproximada viene del DOM (deriva posible por el
    // re-layout del clon de html2canvas), pero se REFINA con un
    // escaneo de tinta sobre los píxeles reales del canvas, de modo
    // que el rango usado para proteger la nota es el VERDADERO.
    // ------------------------------------------------------------
    const keepTogetherRanges: Array<{ top: number; bottom: number }> = [];
    const canvasCtx = canvas.getContext
      ? (canvas.getContext("2d") as CanvasRenderingContext2D | null)
      : null;
    // Franja horizontal del contenido (sin el padding de 36px del
    // contenedor, convertido a px de canvas con la escala en X)
    const xScale = canvas.width / containerRect.width;
    const contentX0 = Math.round(36 * xScale);
    const contentX1 = Math.round(canvas.width - 36 * xScale);
    container
      .querySelectorAll(
        ".rs-attendance-note, .rs-seacor-qtable, .rs-i27-qtable, .rs-i27-sino"
      )
      .forEach((el) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        if (r.height === 0) return;
        const approxTop = (r.top - containerRect.top) * domToCanvasScale;
        const approxBottom = (r.bottom - containerRect.top) * domToCanvasScale;
        let top = approxTop;
        let bottom = approxBottom;
        if (canvasCtx) {
          const ink = findInkGroupAround(
            canvasCtx,
            canvas.width,
            contentX0,
            contentX1,
            approxTop,
            approxBottom
          );
          if (ink) {
            // Margen de seguridad ±12px: el antialiasing de los glifos puede
            // empezar varias filas antes/después del umbral de tinta.
            top = ink.top - 12;
            bottom = ink.bottom + 12;
            if (
              Math.abs(top - approxTop) > 4 ||
              Math.abs(bottom - approxBottom) > 4
            ) {
              console.log(
                LOG_PREFIX,
                `  bloque keep-together (${el.className}): rect DOM (${approxTop.toFixed(0)}-${approxBottom.toFixed(0)}) refinado por píxeles a (${top}-${bottom})`
              );
            }
          }
        }
        // Preguntas del cuestionario SEACOR (tablas con imagen): el
        // refinado por píxeles (pensado para bloques de TEXTO) puede
        // devolver un rango recortado (solo el grupo de tinta más denso)
        // y dejar el corte caer dentro del bloque (p. ej. entre el
        // enunciado y su imagen). Para estas preguntas se protege la
        // UNIÓN del rect DOM con el rango de tinta real.
        if (
          el.classList.contains("rs-seacor-qtable") ||
          el.classList.contains("rs-i27-qtable") ||
          el.classList.contains("rs-i27-sino")
        ) {
          top = Math.min(top, approxTop) - 12;
          bottom = Math.max(bottom, approxBottom) + 12;
        }
        keepTogetherRanges.push({ top, bottom });
      });
    console.log(
      LOG_PREFIX,
      "  bloques keep-together (nota + preguntas SEACOR):",
      keepTogetherRanges.length
    );

    // ------------------------------------------------------------
    // Bucle principal de paginación con cortes inteligentes + slicing
    // ------------------------------------------------------------
    const MIN_ADVANCE = 100; // px mínimo por página (evita bucle infinito)
    const MAX_PAGES = 200; // safety counter

    // Pre-crear un canvas reutilizable para los slices (mejor performance)
    const sliceCanvas = document.createElement("canvas");
    sliceCanvas.width = canvas.width;
    const sliceCtx = sliceCanvas.getContext("2d");
    if (!sliceCtx) {
      throw new Error("No se pudo obtener contexto 2D para slice de página");
    }

    let yStart = 0;
    let pageNum = 0;
    while (yStart < canvas.height && pageNum < MAX_PAGES) {
      pageNum++;
      if (pageNum > 1) pdf.addPage();

      const theoreticalEnd = yStart + pageContentCanvasPx;
      let yEnd: number;

      // SALTO FORZADO: si hay un marcador .rs-force-page-break dentro del
      // rango teórico de esta página, la página termina exactamente ahí:
      // el contenido posterior (ej: SOPORTES) empieza en una hoja nueva.
      const forcedInPage = forcedBreaks.find(
        (fb) => fb > yStart + MIN_ADVANCE && fb <= theoreticalEnd
      );

      if (forcedInPage !== undefined) {
        yEnd = forcedInPage;
      } else {
        // Buscar el breakpoint más grande en (yStart + MIN_ADVANCE, theoreticalEnd]
        let best = -1;
        for (const bp of breakPoints) {
          if (bp <= yStart + MIN_ADVANCE) continue;
          if (bp > theoreticalEnd) break;
          if (bp > best) best = bp;
        }

        if (best > 0) {
          yEnd = best;
        } else {
          yEnd = theoreticalEnd;
        }
      }

      // KEEP-TOGETHER (nota de constancia): si el fin de página elegido
      // cae DENTRO de la nota (rango VERDADERO, medido por píxeles),
      // retroceder el corte al inicio de la nota para que pase íntegra
      // a la página siguiente. El umbral de 24px evita páginas
      // degeneradas de menos de un renglón.
      for (const kt of keepTogetherRanges) {
        if (kt.top > yStart + 24 && kt.top < yEnd && kt.bottom + 2 > yEnd) {
          console.log(
            LOG_PREFIX,
            `  keep-together: corte ${yEnd.toFixed(0)} caía dentro de la nota (${kt.top.toFixed(0)}-${kt.bottom.toFixed(0)}); la nota pasa a la página ${pageNum + 1}`
          );
          yEnd = Math.max(kt.top - 4, yStart + 25);
        }
      }

      // REPARACIÓN GENERAL: si aún así el corte cae sobre tinta real
      // (glifos partidos por la deriva DOM→canvas en CUALQUIER bloque),
      // retroceder al franco blanco más cercano.
      const yEndAntesReparacion = yEnd;
      yEnd = adjustCutToWhitespace(
        canvasCtx,
        canvas.width,
        contentX0,
        contentX1,
        yStart,
        yEnd
      );
      if (yEnd !== yEndAntesReparacion) {
        console.log(
          LOG_PREFIX,
          `  reparación de corte: ${yEndAntesReparacion.toFixed(0)} → ${yEnd.toFixed(0)} (corte caía sobre glifos)`
        );
      }

      if (yEnd > canvas.height) yEnd = canvas.height;

      // Recortar el slice [yStart, yEnd] del canvas original.
      const sliceHeightPx = Math.max(1, Math.round(yEnd - yStart));
      sliceCanvas.height = sliceHeightPx;
      // Fondo blanco (por si hay transparencia)
      sliceCtx.fillStyle = "#ffffff";
      sliceCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      // Dibujar la porción correspondiente del canvas original
      sliceCtx.drawImage(
        canvas,
        0, yStart, canvas.width, sliceHeightPx,
        0, 0, sliceCanvas.width, sliceCanvas.height
      );

      const sliceData = sliceCanvas.toDataURL("image/jpeg", 0.92);
      const sliceHeightPt = sliceHeightPx * scaleFactor;
      // Colocar el slice en el área de contenido (debajo del header).
      pdf.addImage(sliceData, "JPEG", 0, headerHeight, imgWidth, sliceHeightPt);
      drawHeaderOnCurrentPage(pageNum);

      console.log(
        LOG_PREFIX,
        `  página ${pageNum}: yStart=${yStart.toFixed(0)} yEnd=${yEnd.toFixed(0)} (teórico=${theoreticalEnd.toFixed(0)}, slice=${sliceHeightPx}px)`
      );

      yStart = yEnd;
    }
    console.log(LOG_PREFIX, `  total páginas: ${pageNum}`);

    const pdfBytes = pdf.output("arraybuffer");
    const base64 = arrayBufferToBase64(pdfBytes);
    console.log(LOG_PREFIX, "  PDF generado, base64 length:", base64.length);
    return {
      content: base64,
      dataUrl: `data:application/pdf;base64,${base64}`,
    };
  } finally {
    if (container.parentNode) {
      container.parentNode.removeChild(container);
    }
  }
}

// ============================================================
// ENFOQUE LEGACY: Inyección de valores en HTML original
// ============================================================
// Estas funciones se usan SOLO para documentos que NO son Acta
// CCL/COPASST (por ejemplo, formatos de Inducción). Para los
// Actas, se usa el enfoque modular de arriba.

type CellInfo = {
  el: HTMLTableCellElement;
  rowIdx: number;
  colStart: number;
  colEnd: number; // exclusive
  rowspan: number;
};

type TableModel = {
  cells: CellInfo[]; // aplanadas, en orden
  rowCount: number;
};

type TableModels = WeakMap<HTMLTableElement, TableModel>;

type ActivityRowData = {
  actividad: string;
  responsable: string;
  mesEjecucion: string;
  estado: string;
};

type TopicAspectData = {
  aspecto: string;
  revisado: string;
  dia: string;
  observaciones: string;
  imagen?: string;
};

type TopicData = {
  tema: string;
  aspectos: TopicAspectData[];
};

type FindingRowData = {
  fecha: string;
  hallazgo: string;
  accionCorrectiva: string;
  responsable: string;
  fechaNuevaRevision: string;
};

/**
 * Para cada <table>: si todas las filas están dentro de <thead>,
 * mueve todas excepto la primera a un <tbody> nuevo.
 */
function normalizeTables(root: HTMLElement): void {
  const tables = Array.from(root.querySelectorAll("table"));
  for (const table of tables) {
    const thead = table.querySelector("thead");
    if (!thead) continue;
    const theadRows = Array.from(thead.querySelectorAll("tr"));
    if (theadRows.length <= 1) continue;

    let tbody = table.querySelector("tbody");
    if (!tbody) {
      tbody = document.createElement("tbody");
      table.appendChild(tbody);
    }
    for (let i = 1; i < theadRows.length; i++) {
      tbody.appendChild(theadRows[i]);
    }
  }
}

function buildTableModel(root: HTMLElement): TableModels {
  const models: TableModels = new WeakMap();
  const tables = Array.from(root.querySelectorAll("table"));
  for (const table of tables) {
    models.set(table, buildSingleTableModel(table));
  }
  return models;
}

function buildSingleTableModel(table: HTMLTableElement): TableModel {
  const rows = Array.from(table.querySelectorAll("tr"));
  const cells: CellInfo[] = [];
  const pending: number[] = [];

  rows.forEach((tr, rowIdx) => {
    const cellEls = Array.from(
      tr.querySelectorAll("td, th")
    ) as HTMLTableCellElement[];
    let colCursor = 0;
    for (const cell of cellEls) {
      while (pending[colCursor] > 0) {
        pending[colCursor] -= 1;
        colCursor += 1;
      }
      const cs = cell.colSpan || 1;
      const rs = cell.rowSpan || 1;
      const colStart = colCursor;
      const colEnd = colCursor + cs;
      cells.push({
        el: cell,
        rowIdx,
        colStart,
        colEnd,
        rowspan: rs,
      });
      if (rs > 1) {
        for (let c = colStart; c < colEnd; c++) {
          pending[c] = rs - 1;
        }
      }
      colCursor = colEnd;
    }
  });

  return { cells, rowCount: rows.length };
}

// ============================================================
// Inyección de valores (LEGACY)
// ============================================================

function injectFieldValue(
  root: HTMLElement,
  tableModels: TableModels,
  field: TemplateField,
  value: string
): void {
  if (field.type === "participants") {
    injectParticipants(root, tableModels, field, value);
    return;
  }

  if (field.type === "activities-table") {
    const rows = parseActivitiesTableRows(value);
    if (rows.length === 0) return;
    const replaced = replaceActivitiesTableInDoc(root, field, rows);
    if (replaced) return;
    const newTable = buildActivitiesTableElement(field, rows);
    if (newTable) {
      root.appendChild(document.createElement("hr"));
      root.appendChild(newTable);
    }
    return;
  }

  if (field.type === "topics-table") {
    const topics = parseTopicsTableRows(value);
    if (topics.length === 0) return;
    const replaced = replaceTopicsTableInDoc(root, field, topics);
    if (replaced) return;
    const newTable = buildTopicsTableElement(field, topics);
    if (newTable) {
      root.appendChild(document.createElement("hr"));
      root.appendChild(newTable);
    }
    return;
  }

  if (field.type === "findings-table") {
    // Fallback legacy: simplemente inyecta el valor como texto multilínea.
    const findings = parseFindingsTableRows(value);
    if (findings.length === 0) return;
    const lines: string[] = [];
    for (let i = 0; i < findings.length; i++) {
      const f = findings[i];
      lines.push(
        `${i + 1}. Fecha: ${formatDateForDocx(f.fecha)} | Hallazgo: ${f.hallazgo} | Acción Correctiva/Preventiva: ${f.accionCorrectiva} | Responsable: ${f.responsable} | Fecha Nueva Revisión: ${formatDateForDocx(f.fechaNuevaRevision)}`
      );
    }
    const labelMatches = findCellsMatchingLabel(root, field.label);
    if (labelMatches.length > 0) {
      for (const match of labelMatches) {
        const targetCell = findTargetCellForLabel(root, tableModels, match);
        if (!targetCell) continue;
        injectTextIntoCell(targetCell, lines.join("\n"));
        break;
      }
    }
    return;
  }

  if (field.type === "quiz") {
    const formatted = formatQuizValueForDocx(value);
    const labelMatches = findCellsMatchingLabel(root, field.label);
    if (labelMatches.length === 0) return;
    for (const match of labelMatches) {
      const targetCell = findTargetCellForLabel(root, tableModels, match);
      if (!targetCell) continue;
      injectTextIntoCell(targetCell, formatted);
      break;
    }
    return;
  }

  if (field.type === "select" && field.options && field.options.length > 0) {
    const marked = markSelectedOption(root, field, value);
    if (marked) return;
  }

  // Bloque genérico: text, textarea, date, time, number, month-year, notepad
  {
    const normLabel = normalizeText(field.label).replace(/[:;\s]+$/, "").trim();
    let displayValue = value;
    if (field.type === "month-year") {
      displayValue = formatMonthYearForDocx(value);
    }

    const allCells = Array.from(root.querySelectorAll("td, th")) as HTMLTableCellElement[];
    let injected = false;
    for (const cell of allCells) {
      if (cell.querySelector(".rs-filled-value") || cell.querySelector(".rs-injected-img")) continue;
      const tableAncestor = cell.closest("table");
      if (tableAncestor) {
        if (
          tableAncestor.getAttribute("data-rs-activities-replaced") === "true" ||
          tableAncestor.getAttribute("data-rs-topics-replaced") === "true" ||
          tableAncestor.getAttribute("data-rs-injected") === "true"
        ) {
          continue;
        }
        const firstRow = tableAncestor.querySelector("tr");
        if (firstRow) {
          const headerCells = Array.from(firstRow.querySelectorAll("td, th"));
          const headerTexts = headerCells.map((c) => normalizeText(c.textContent || "").trim());
          const isActivityTable = headerTexts.some(t => t === "actividad" || t.startsWith("actividad")) &&
            headerTexts.some(t => t === "responsable" || t.startsWith("responsable"));
          const isTopicsTable = headerTexts.some(t => t === "tema" || t.startsWith("tema")) &&
            headerTexts.some(t => t.includes("aspecto"));
          const isMainTable = headerTexts.some(t => t.includes("tipo de reunion"));
          if ((isActivityTable || isTopicsTable) && !isMainTable) {
            continue;
          }
        }
      }
      const cellText = normalizeText(cell.textContent || "").replace(/[:;\s]+$/, "").trim();
      if (!cellText) continue;
      const isExact = cellText === normLabel;
      const startsWith = normLabel.length >= 5 && cellText.startsWith(normLabel) &&
        field.type !== "notepad";
      if (!isExact && !startsWith) continue;

      const tr = cell.closest("tr");
      if (tr) {
        const rowCells = Array.from(tr.querySelectorAll("td, th")) as HTMLTableCellElement[];
        const cellIdx = rowCells.indexOf(cell);
        for (let i = cellIdx + 1; i < rowCells.length; i++) {
          const target = rowCells[i];
          const targetText = (target.textContent || "").replace(/\s/g, "");
          if (targetText.length === 0) {
            while (target.firstChild) target.removeChild(target.firstChild);
            if (field.type === "textarea" || field.type === "notepad") {
              const lines = displayValue.split(/\r?\n/);
              for (let j = 0; j < lines.length; j++) {
                if (j > 0) target.appendChild(document.createElement("br"));
                const span = document.createElement("span");
                span.textContent = lines[j];
                target.appendChild(span);
              }
            } else {
              const span = document.createElement("span");
              span.textContent = displayValue;
              target.appendChild(span);
            }
            injected = true;
            break;
          }
        }
      }
      if (!injected) {
        const currentTr = cell.closest("tr");
        if (currentTr) {
          const table = currentTr.closest("table");
          if (table) {
            const allTableRows = Array.from(table.querySelectorAll("tr"));
            const currentTrIdx = allTableRows.indexOf(currentTr);
            const isOtherSection = (rowText: string): boolean => {
              const t = normalizeText(rowText);
              if (t.includes("actividad") && t.includes("responsable")) return true;
              if (t.includes("tema") && t.includes("aspecto")) return true;
              if (t.startsWith("capacitacion al")) return true;
              if (t.startsWith("seguimiento y gestion")) return true;
              if (t.startsWith("proposiciones y varios")) return true;
              if (t.startsWith("compromisos proxima")) return true;
              if (t.startsWith("evidencias")) return true;
              return false;
            };
            const rowsToReplace: HTMLTableRowElement[] = [];
            for (let r = currentTrIdx + 1; r < allTableRows.length; r++) {
              const nextTr = allTableRows[r];
              const nextTrText = nextTr.textContent || "";
              if (!nextTrText.trim()) continue;
              if (isOtherSection(nextTrText)) break;
              rowsToReplace.push(nextTr);
            }
            if (rowsToReplace.length > 0) {
              for (const row of rowsToReplace) {
                row.parentElement?.removeChild(row);
              }
              const newTr = document.createElement("tr");
              const newTd = document.createElement("td");
              newTd.colSpan = cell.colSpan || 5;
              if (field.type === "textarea" || field.type === "notepad") {
                const lines = displayValue.split(/\r?\n/);
                for (let j = 0; j < lines.length; j++) {
                  if (j > 0) newTd.appendChild(document.createElement("br"));
                  const span = document.createElement("span");
                  span.textContent = lines[j];
                  newTd.appendChild(span);
                }
              } else {
                const span = document.createElement("span");
                span.textContent = displayValue;
                newTd.appendChild(span);
              }
              newTr.appendChild(newTd);
              currentTr.parentElement?.insertBefore(newTr, currentTr.nextSibling);
              injected = true;
            }
          }
        }
        if (!injected) {
          const br = document.createElement("br");
          cell.appendChild(br);
          if (field.type === "textarea" || field.type === "notepad") {
            const lines = displayValue.split(/\r?\n/);
            for (let j = 0; j < lines.length; j++) {
              if (j > 0) cell.appendChild(document.createElement("br"));
              const span = document.createElement("span");
              span.textContent = lines[j];
              cell.appendChild(span);
            }
          } else {
            const span = document.createElement("span");
            span.textContent = displayValue;
            cell.appendChild(span);
          }
          injected = true;
        }
      }
      break;
    }

    if (injected) {
      const allElements2 = Array.from(root.querySelectorAll("td, th, li, p, strong, b, div, span, h1, h2, h3, h4, h5, h6"));
      for (const el of allElements2) {
        if (el.querySelector(".rs-filled-value") || el.querySelector(".rs-injected-img")) continue;
        const elText2 = normalizeText(el.textContent || "").replace(/[:;\s]+$/, "").trim();
        if (!elText2) continue;
        if (elText2 === normLabel || (normLabel.length >= 5 && elText2.startsWith(normLabel))) {
          const marker = document.createElement("span");
          marker.className = "rs-filled-value";
          marker.style.display = "none";
          marker.textContent = "";
          el.appendChild(marker);
        }
      }
      return;
    }

    const allElements = Array.from(root.querySelectorAll("li, p, strong, b, div, span, h1, h2, h3, h4, h5, h6"));
    for (const el of allElements) {
      if (el.querySelector(".rs-filled-value") || el.querySelector(".rs-injected-img")) continue;
      const tableAncestor = el.closest("table");
      if (tableAncestor) {
        if (
          tableAncestor.getAttribute("data-rs-activities-replaced") === "true" ||
          tableAncestor.getAttribute("data-rs-topics-replaced") === "true" ||
          tableAncestor.getAttribute("data-rs-injected") === "true"
        ) {
          continue;
        }
      }
      const elText = normalizeText(el.textContent || "").replace(/[:;\s]+$/, "").trim();
      if (!elText) continue;
      const isExact = elText === normLabel;
      const startsWith = normLabel.length >= 5 && elText.startsWith(normLabel);
      if (!isExact && !startsWith) continue;

      let targetEl: Element = el;
      if (el.tagName === "STRONG" || el.tagName === "B") {
        const li = el.closest("li, p, td, div");
        if (li) targetEl = li;
      }
      while (targetEl.firstChild) targetEl.removeChild(targetEl.firstChild);
      if (field.type === "textarea" || field.type === "notepad") {
        const lines = displayValue.split(/\r?\n/);
        for (let j = 0; j < lines.length; j++) {
          if (j > 0) targetEl.appendChild(document.createElement("br"));
          const span = document.createElement("span");
          span.textContent = lines[j];
          targetEl.appendChild(span);
        }
      } else {
        const span = document.createElement("span");
        span.textContent = displayValue;
        targetEl.appendChild(span);
      }
      injected = true;
      break;
    }

    if (!injected) {
      console.log(
        `[docx-fill-pdf] campo "${field.label}" (type: ${field.type}): NO se encontró el label en el documento.`
      );
    }
    return;
  }
}

function parseActivitiesTableRows(value: string): ActivityRowData[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item: any) =>
        item && typeof item === "object" &&
        typeof item.actividad === "string" &&
        typeof item.responsable === "string" &&
        typeof item.mesEjecucion === "string" &&
        typeof item.estado === "string"
    ) as ActivityRowData[];
  } catch {
    return [];
  }
}

function parseTopicsTableRows(value: string): TopicData[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item: any) =>
          item && typeof item === "object" &&
          typeof item.tema === "string" &&
          Array.isArray(item.aspectos)
      )
      .map((item: any) => ({
        tema: String(item.tema ?? ""),
        aspectos: Array.isArray(item.aspectos)
          ? item.aspectos
              .filter((a: any) => a && typeof a === "object")
              .map((a: any) => ({
                aspecto: String(a.aspecto ?? ""),
                revisado: String(a.revisado ?? ""),
                dia: String(a.dia ?? ""),
                observaciones: String(a.observaciones ?? ""),
                imagen: typeof a.imagen === "string" ? a.imagen : undefined,
              }))
          : [],
      })) as TopicData[];
  } catch {
    return [];
  }
}

function parseFindingsTableRows(value: string): FindingRowData[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item: any) =>
          item && typeof item === "object" && !Array.isArray(item)
      )
      .map((item: any) => ({
        fecha: String(item.fecha ?? ""),
        hallazgo: String(item.hallazgo ?? ""),
        accionCorrectiva: String(item.accionCorrectiva ?? ""),
        responsable: String(item.responsable ?? ""),
        fechaNuevaRevision: String(item.fechaNuevaRevision ?? ""),
      })) as FindingRowData[];
  } catch {
    return [];
  }
}

function parseParticipants(value: string): Record<string, string>[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r) => r && typeof r === "object" && !Array.isArray(r)
    ) as Record<string, string>[];
  } catch {
    return [];
  }
}

function formatMonthYearForDocx(value: string): string {
  if (!value) return "";
  const m = value.match(/^(\d{4})-(\d{2})$/);
  if (!m) return value;
  const year = m[1];
  const monthNum = parseInt(m[2], 10);
  const months = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
  ];
  const monthName = months[monthNum - 1] ?? m[2];
  return `${monthName} ${year}`;
}

function replaceActivitiesTableInDoc(
  root: HTMLElement,
  field: TemplateField,
  rows: ActivityRowData[]
): boolean {
  const tables = Array.from(root.querySelectorAll("table"));
  const activityTables: HTMLTableElement[] = [];
  for (const table of tables) {
    if (table.getAttribute("data-rs-activities-replaced") === "true") continue;
    if (table.getAttribute("data-rs-injected") === "true") continue;
    let ancestor: Element | null = table.parentElement;
    let isInjected = false;
    while (ancestor && ancestor !== root) {
      if (ancestor.getAttribute && ancestor.getAttribute("data-rs-injected") === "true") {
        isInjected = true;
        break;
      }
      ancestor = ancestor.parentElement;
    }
    if (isInjected) continue;
    const firstRow = table.querySelector("tr");
    if (!firstRow) continue;
    const headerCells = Array.from(firstRow.querySelectorAll("td, th"));
    if (headerCells.length < 3) continue;
    const headerTexts = headerCells.map((c) => normalizeText(c.textContent || "").trim());
    const hasActividad = headerTexts.some(t => t === "actividad" || t.startsWith("actividad"));
    const hasResponsable = headerTexts.some(t => t === "responsable" || t.startsWith("responsable"));
    const hasEstado = headerTexts.some(t => t === "estado" || t.startsWith("estado"));
    const hasMes = headerTexts.some(t => t.includes("mes de ejecucion"));
    const hasTipoReunion = headerTexts.some(t => t.includes("tipo de reunion"));
    if (hasActividad && hasResponsable && (hasEstado || hasMes) && !hasTipoReunion) {
      activityTables.push(table);
    }
  }
  if (activityTables.length === 0) return false;
  const isCompromisosProxima = normalizeText(field.label).includes("compromisos");
  let targetTable: HTMLTableElement | null = null;
  if (isCompromisosProxima && activityTables.length >= 2) {
    targetTable = activityTables[1];
  } else if (!isCompromisosProxima) {
    targetTable = activityTables[0];
  } else {
    targetTable = activityTables[0];
  }
  if (!targetTable) return false;
  const newTable = buildActivitiesTableElement(field, rows);
  if (!newTable) return false;
  const parent = targetTable.parentElement;
  if (parent) {
    parent.insertBefore(newTable, targetTable);
    parent.removeChild(targetTable);
    newTable.setAttribute("data-rs-activities-replaced", "true");
    return true;
  }
  return false;
}

function buildActivitiesTableElement(
  _field: TemplateField,
  rows: ActivityRowData[]
): HTMLTableElement | null {
  if (rows.length === 0) return null;
  const table = document.createElement("table");
  table.className = "rs-activities-table";
  table.setAttribute("data-rs-injected", "true");
  table.style.cssText = "border-collapse: collapse; width: 100%; margin: 8px 0;";
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  const headers = ["Actividad", "Responsable", "Mes de ejecución", "Estado"];
  const widths = ["40%", "25%", "20%", "15%"];
  for (let i = 0; i < headers.length; i++) {
    const th = document.createElement("th");
    th.textContent = headers[i];
    th.style.cssText = `border: 1px solid #999; padding: 4px 8px; background: #f0f0f0; font-size: 10pt; text-align: left; width: ${widths[i]};`;
    headerRow.appendChild(th);
  }
  thead.appendChild(headerRow);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  for (const row of rows) {
    const tr = document.createElement("tr");
    const cells = [
      row.actividad,
      row.responsable,
      row.mesEjecucion ? formatMonthYearForDocx(row.mesEjecucion) : "",
      row.estado,
    ];
    for (const cellText of cells) {
      const td = document.createElement("td");
      td.textContent = cellText || "";
      td.style.cssText = "border: 1px solid #ccc; padding: 4px 8px; font-size: 10pt;";
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  return table;
}

function replaceTopicsTableInDoc(
  root: HTMLElement,
  _field: TemplateField,
  topics: TopicData[]
): boolean {
  const tables = Array.from(root.querySelectorAll("table"));
  for (const table of tables) {
    if (table.getAttribute("data-rs-topics-replaced") === "true") continue;
    if (table.getAttribute("data-rs-injected") === "true") continue;
    let ancestor: Element | null = table.parentElement;
    let isInjected = false;
    while (ancestor && ancestor !== root) {
      if (ancestor.getAttribute && ancestor.getAttribute("data-rs-injected") === "true") {
        isInjected = true;
        break;
      }
      ancestor = ancestor.parentElement;
    }
    if (isInjected) continue;
    const firstRow = table.querySelector("tr");
    if (!firstRow) continue;
    const headerCells = Array.from(firstRow.querySelectorAll("td, th"));
    if (headerCells.length < 3) continue;
    const headerTexts = headerCells.map((c) => normalizeText(c.textContent || "").trim());
    const hasTema = headerTexts.some(t => t === "tema" || t.startsWith("tema"));
    const hasAspecto = headerTexts.some(t => t.includes("aspecto"));
    const hasTipoReunion = headerTexts.some(t => t.includes("tipo de reunion"));
    if (hasTema && hasAspecto && !hasTipoReunion) {
      const newTable = buildTopicsTableElement(_field, topics);
      if (!newTable) continue;
      const parent = table.parentElement;
      if (parent) {
        parent.insertBefore(newTable, table);
        parent.removeChild(table);
        newTable.setAttribute("data-rs-topics-replaced", "true");
        return true;
      }
    }
  }
  return false;
}

function buildTopicsTableElement(
  _field: TemplateField,
  topics: TopicData[]
): HTMLTableElement | null {
  if (topics.length === 0) return null;
  const table = document.createElement("table");
  table.className = "rs-topics-table";
  table.setAttribute("data-rs-injected", "true");
  table.style.cssText = "border-collapse: collapse; width: 100%; margin: 8px 0;";
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  const headers = ["Aspecto para revisar", "Revisado", "Observaciones"];
  const widths = ["50%", "15%", "35%"];
  for (let i = 0; i < headers.length; i++) {
    const th = document.createElement("th");
    th.textContent = headers[i];
    th.style.cssText = `border: 1px solid #999; padding: 4px 8px; background: #f0f0f0; font-size: 10pt; text-align: left; width: ${widths[i]};`;
    headerRow.appendChild(th);
  }
  thead.appendChild(headerRow);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  for (const topic of topics) {
    const topicRow = document.createElement("tr");
    const topicCell = document.createElement("td");
    topicCell.colSpan = 3;
    topicCell.textContent = `Tema: ${topic.tema}`;
    topicCell.style.cssText = "border: 1px solid #999; padding: 4px 8px; background: #e8e8e8; font-size: 10pt; font-weight: bold;";
    topicRow.appendChild(topicCell);
    tbody.appendChild(topicRow);
    for (const aspect of topic.aspectos) {
      const tr = document.createElement("tr");
      const cells = [aspect.aspecto, aspect.revisado, aspect.observaciones];
      for (const cellText of cells) {
        const td = document.createElement("td");
        td.textContent = cellText || "";
        td.style.cssText = "border: 1px solid #ccc; padding: 4px 8px; font-size: 10pt;";
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
  }
  table.appendChild(tbody);
  return table;
}

function formatQuizValueForDocx(value: string): string {
  if (!value) return "";
  try {
    const answers = JSON.parse(value) as Array<{
      n: number;
      prompt: string;
      kind?: string;
      selected?: string;
      correct?: boolean;
    }>;
    if (!Array.isArray(answers) || answers.length === 0) return "";
    return answers
      .map((a) => {
        if (a.kind === "short") {
          const sel = a.selected && a.selected.trim().length > 0 ? a.selected : "(sin respuesta)";
          return `${a.n}. ${a.prompt} → "${sel}"`;
        }
        const mark = a.correct ? "CORRECTA" : "INCORRECTA";
        return `${a.n}. ${a.prompt} → ${a.selected ?? ""} [${mark}]`;
      })
      .join("\n");
  } catch {
    return value;
  }
}

function injectTextIntoCell(
  cell: HTMLTableCellElement,
  text: string
): void {
  while (cell.firstChild) cell.removeChild(cell.firstChild);
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) cell.appendChild(document.createElement("br"));
    const span = document.createElement("span");
    span.className = "rs-filled-value";
    span.textContent = lines[i];
    cell.appendChild(span);
  }
}

function markSelectedOption(
  _root: HTMLElement,
  _field: TemplateField,
  _value: string
): boolean {
  // Implementación simplificada — el enfoque legacy completo está en
  // el histórico del repositorio. Para los casos que lleguen aquí,
  // devolvemos false para que el bloque genérico maneje la inyección.
  return false;
}

function findCellsMatchingLabel(
  _root: HTMLElement,
  _label: string
): HTMLTableCellElement[] {
  return [];
}

function findTargetCellForLabel(
  _root: HTMLElement,
  _tableModels: TableModels,
  _cell: HTMLTableCellElement
): HTMLTableCellElement | null {
  return null;
}

function assignImagesToSoportesSlots(
  _root: HTMLElement,
  _tableModels: TableModels,
  _imageFields: TemplateField[],
  _submission: FormSubmission
): number {
  // Implementación simplificada — en el enfoque modular no se usa.
  // Para documentos legacy, las imágenes se manejan con el bloque
  // genérico de inyección.
  return 0;
}

function injectParticipants(
  root: HTMLElement,
  _tableModels: TableModels,
  field: TemplateField,
  value: string
): void {
  const rows = parseParticipants(value);
  if (rows.length === 0) return;
  const columns = field.columns ?? [];
  if (columns.length === 0) return;

  // Buscar la tabla de participantes existente o crear una nueva
  const tables = Array.from(root.querySelectorAll("table"));
  let foundTable: HTMLTableElement | null = null;
  let foundHeaderRow: HTMLTableRowElement | null = null;

  for (const table of tables) {
    if (table.getAttribute("data-rs-injected") === "true") continue;
    let ancestor: Element | null = table.parentElement;
    let isInjected = false;
    while (ancestor && ancestor !== root) {
      if (ancestor.getAttribute && ancestor.getAttribute("data-rs-injected") === "true") {
        isInjected = true;
        break;
      }
      ancestor = ancestor.parentElement;
    }
    if (isInjected) continue;

    const allRows = Array.from(table.querySelectorAll("tr"));
    for (let i = 0; i < allRows.length; i++) {
      const row = allRows[i];
      const cells = Array.from(row.querySelectorAll(":scope > td, :scope > th"));
      if (cells.length === 0) continue;
      const nonEmptyCells = cells.filter((c) => (c.textContent || "").trim().length > 0);
      const cellTexts = nonEmptyCells.map((c) => normalizeText(c.textContent || ""));
      let matchCount = 0;
      for (const col of columns) {
        const normCol = normalizeText(col);
        if (!normCol) continue;
        if (cellTexts.some((t) => t.length > 0 && (t.includes(normCol) || normCol.includes(t)))) {
          matchCount++;
        }
      }
      if (
        matchCount >= Math.ceil(columns.length / 2) &&
        nonEmptyCells.length >= Math.ceil(columns.length / 2) &&
        cells.length >= columns.length
      ) {
        foundTable = table;
        foundHeaderRow = row as HTMLTableRowElement;
        break;
      }
    }
    if (foundTable) break;
  }

  if (foundTable && foundHeaderRow) {
    // Reemplazar el contenido de la tabla encontrada
    let tbody = foundTable.querySelector("tbody");
    if (!tbody) {
      tbody = document.createElement("tbody");
      foundTable.appendChild(tbody);
    }
    // Limpiar tbody existente
    while (tbody.firstChild) tbody.removeChild(tbody.firstChild);
    // Agregar filas diligenciadas
    const colMap: Record<string, number> = {};
    columns.forEach((col, idx) => (colMap[col] = idx));
    rows.forEach((rowData, idx) => {
      const tr = buildParticipantRow(colMap, columns, rowData, idx + 1);
      tbody!.appendChild(tr);
    });
    return;
  }

  // Si no se encontró la tabla, crear una nueva al final
  const newTable = buildParticipantsTable(field, value);
  if (newTable) {
    root.appendChild(document.createElement("hr"));
    root.appendChild(newTable);
  }
}

function buildParticipantRow(
  colMap: Record<string, number>,
  columns: string[],
  rowData: Record<string, string>,
  _idx: number
): HTMLTableRowElement {
  const tr = document.createElement("tr");
  for (const col of columns) {
    const td = document.createElement("td");
    const normCol = normalizeText(col);
    const matchingKey = Object.keys(rowData).find((k) => {
      const nk = normalizeText(k);
      return nk === normCol || nk.includes(normCol) || normCol.includes(nk);
    });
    const value = matchingKey ? rowData[matchingKey] : "";
    if (normCol.includes("firma") && value && value.startsWith("data:image/")) {
      const img = document.createElement("img");
      img.src = value;
      img.style.maxWidth = "120px";
      img.style.maxHeight = "40px";
      td.appendChild(img);
    } else {
      td.textContent = value || "";
    }
    td.style.cssText = "border: 1px solid #ccc; padding: 4px 8px; font-size: 10pt;";
    tr.appendChild(td);
  }
  return tr;
}

function buildParticipantsTable(
  field: TemplateField,
  value: string
): HTMLTableElement | null {
  const rows = parseParticipants(value);
  if (rows.length === 0) return null;
  const columns = field.columns ?? [];
  if (columns.length === 0) return null;

  const table = document.createElement("table");
  table.className = "rs-participants-table";
  table.setAttribute("data-rs-injected", "true");

  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const col of columns) {
    const th = document.createElement("th");
    th.textContent = col;
    headerRow.appendChild(th);
  }
  thead.appendChild(headerRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  const colMap: Record<string, number> = {};
  columns.forEach((col, idx) => (colMap[col] = idx));
  rows.forEach((rowData, idx) => {
    const tr = buildParticipantRow(colMap, columns, rowData, idx + 1);
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);

  return table;
}

// ============================================================
// CSS tipo formulario profesional
// ============================================================

export function getFormStyles(): string {
  return `
    * { box-sizing: border-box; }
    body, div, p, span, td, th, h1, h2, h3, h4, h5, h6, li {
      font-family: 'Calibri', 'Arial', 'Helvetica', sans-serif;
    }

    /* Documento Acta — GS-FR-06: todo el cuerpo del acta en Arial 11pt
       (requisito del formato). Los selectores van prefijados para ganarle
       a la regla global de Calibri y a los tamaños por defecto. */
    /* Firmas de Reunión: espejo del documento original — una tabla sin
       bordes con franjas grises en etiquetas y título, y el área de
       firmas como párrafos (dos firmantes por línea). El original NO
       lleva el marco negro del acta, así que se anula. */
    .rs-acta-document.rs-firmas-document {
      border: none;
      padding: 0;
    }
    .rs-firmas-document .rs-firmas-main {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 11pt;
    }
    .rs-firmas-document .rs-firmas-main td {
      border: 1px solid #000000;
      padding: 4px 6px;
      vertical-align: middle;
      text-align: left;
      color: #000000;
    }
    .rs-firmas-document .rs-firmas-lbl {
      background-color: #d9d9d9;
      font-weight: bold;
    }
    .rs-firmas-document .rs-firmas-main .rs-firmas-title {
      background-color: #d9d9d9;
      font-weight: bold;
      text-align: center;
      padding: 6px;
    }
    .rs-firmas-document .rs-firmas-signcell {
      padding: 10px 14px 18px 14px;
    }
    .rs-firmas-document .rs-firmas-group-title {
      font-weight: bold;
      margin: 0 0 6px 0;
    }
    .rs-firmas-document .rs-firmas-group-title-gap {
      margin-top: 18px;
    }
    .rs-firmas-document .rs-firmas-row {
      display: flex;
      align-items: flex-end;
      margin: 0 0 12px 0;
    }
    .rs-firmas-document .rs-firmas-signer {
      width: 50%;
      padding-left: 30px;
      padding-right: 10px;
    }
    .rs-firmas-document .rs-firmas-signer p {
      margin: 0;
      line-height: 1.35;
      color: #000000;
    }
    /* Línea "Firma:" — la firma capturada se dibuja SOBRE la línea que
       va al frente de la palabra (span subrayado como contenedor). */
    .rs-firmas-document .rs-firmas-underline {
      position: relative;
      display: inline-block;
      width: 150px;
      height: 44px;
      border-bottom: 1px solid #000000;
      vertical-align: bottom;
    }
    .rs-firmas-document .rs-firmas-sig {
      position: absolute;
      left: 0;
      bottom: 0;
      max-height: 44px;
      max-width: 150px;
      display: block;
    }
    .rs-acta-document { padding: 0; font-size: 11pt; }
    .rs-acta-document,
    .rs-acta-document p,
    .rs-acta-document div,
    .rs-acta-document span,
    .rs-acta-document td,
    .rs-acta-document th,
    .rs-acta-document li,
    .rs-acta-document h1,
    .rs-acta-document h2,
    .rs-acta-document h3,
    .rs-acta-document h4,
    .rs-acta-document h5,
    .rs-acta-document h6 {
      font-family: Arial, 'Helvetica', sans-serif;
    }
    .rs-acta-document p,
    .rs-acta-document li,
    .rs-acta-document .rs-notepad-content,
    .rs-acta-document .rs-notepad-content p,
    .rs-acta-document .rs-desarrollo-item,
    .rs-acta-document .rs-acta-datos td,
    .rs-acta-document .rs-participants-table td,
    .rs-acta-document .rs-participants-table th,
    .rs-acta-document .rs-activities-table td,
    .rs-acta-document .rs-activities-table th,
    .rs-acta-document .rs-topics-table td,
    .rs-acta-document .rs-topics-table th,
    .rs-acta-document .rs-section-title {
      font-size: 11pt;
    }

    /* Acta GS-FR-06: documento encerrado en borde negro; títulos de
       sección centrados en franja gris (como el formato original);
       bordes de tabla en negro (sin azules). */
    .rs-acta-document {
      padding: 6px;
      border: 2px solid #000000;
    }
    .rs-acta-document .rs-section-title {
      text-align: center;
      background-color: #D9D9D9;
      color: #000000;
      border: 1px solid #000000;
      padding: 3px 6px;
      margin: 10px 0 6px 0;
    }
    .rs-acta-document table td,
    .rs-acta-document table th {
      border-color: #000000;
    }
    .rs-acta-document th,
    .rs-acta-document thead tr:first-child td,
    .rs-acta-document thead tr:first-child th,
    .rs-acta-document .rs-topics-table .rs-topic-header td {
      background-color: #D9D9D9;
      color: #000000;
    }
    .rs-acta-document tbody tr:nth-child(even) td {
      background-color: #ffffff;
    }
    .rs-acta-document tbody tr:nth-child(even) td {
      background-color: #ffffff;
    }
    /* Acta: sin franjas zebra — el sombreado de filas pares se ve a través
       de la celda "Tipo de Reunión" (rowspan transparente) como franjas
       sobre el texto; se deja transparente y la celda en blanco. */
    .rs-acta-document tbody tr:nth-child(even) {
      background-color: transparent;
    }
    .rs-acta-document .rs-acta-tipo-reunion {
      background-color: #ffffff;
    }
    .rs-acta-document .rs-acta-tipo-reunion-comite {
      font-weight: bold;
      font-size: 10.5pt;
      line-height: 1.35;
      margin-top: 10px;
    }
    /* Acta: textos de las secciones justificados (como el original, jc=both). */
    .rs-acta-document p,
    .rs-acta-document .rs-notepad-content {
      text-align: justify;
    }
    /* Enumeración del objetivo / orden del día como el original: número
       colgado a la izquierda y líneas continuas alineadas. */
    .rs-acta-document .rs-objetivo-list p {
      padding-left: 20px;
      text-indent: -20px;
    }

    /* ============================================================
       Socialización de infografía: diseño espejo del documento
       original (bordes negros y franjas grises #D9D9D9 etiquetas /
       #BFBFBF cabecera de participantes).
       ============================================================ */
    .rs-info-document table {
      border-collapse: collapse;
      margin: 10px 0;
    }
    .rs-info-document td,
    .rs-info-document th {
      border: 1px solid #000000;
      color: #000000;
    }
    .rs-info-document .rs-info-label {
      background-color: #d9d9d9;
      font-weight: bold;
      text-align: left;
      font-size: 10pt;
    }
    .rs-info-document .rs-info-stripe {
      background-color: #d9d9d9;
      font-weight: bold;
      text-align: center;
      text-transform: uppercase;
      font-size: 10.5pt;
      padding: 7px 8px;
    }
    .rs-info-document .rs-info-cell {
      text-align: left;
      font-size: 10pt;
    }
    .rs-info-document .rs-info-objetivo p {
      text-align: justify;
    }
    .rs-info-document .rs-info-photo-cell {
      text-align: center;
      padding: 10px;
    }
    .rs-info-document .rs-participants-table th {
      background-color: #bfbfbf;
      color: #000000;
      border: 1px solid #000000;
    }
    .rs-info-document .rs-participants-table td {
      border: 1px solid #000000;
    }
    /* Acta: sin azules — subtítulos y acentos de notepads en negro/gris. */
    .rs-acta-document h2,
    .rs-acta-document h3,
    .rs-acta-document h4,
    .rs-acta-document .rs-desarrollo-item strong {
      color: #000000;
    }
    .rs-acta-document .rs-notepad-content {
      border-left-color: #9c9c9c;
      background-color: #ffffff;
    }

    /* Título principal */
    .rs-main-title {
      font-size: 14pt;
      color: #1a3a5c;
      text-align: center;
      margin: 6px 0 12px 0;
      font-weight: bold;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      line-height: 1.3;
    }

    /* Títulos de sección */
    .rs-section-title {
      font-size: 11.5pt;
      color: #1a3a5c;
      margin: 14px 0 6px 0;
      font-weight: bold;
      text-transform: uppercase;
      letter-spacing: 0.3px;
      padding-bottom: 2px;
      border-bottom: 1.5px solid #1a3a5c;
    }

    /* Encabezados generales */
    h1 {
      font-size: 15pt;
      color: #1a3a5c;
      text-align: center;
      margin: 6px 0 10px 0;
      font-weight: bold;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    h2 { font-size: 13pt; color: #1a3a5c; margin: 12px 0 6px 0; font-weight: bold; }
    h3 { font-size: 11.5pt; color: #1a3a5c; margin: 10px 0 4px 0; font-weight: bold; }
    h4, h5, h6 { font-size: 10.5pt; color: #2a4a6c; margin: 8px 0 4px 0; font-weight: bold; }
    p { margin: 4px 0; line-height: 1.45; }

    /* Tablas: estilo formulario con bordes azules */
    table {
      border-collapse: collapse;
      width: 100%;
      margin: 0 0 8px 0;
      font-size: 10pt;
    }
    td, th {
      border: 1px solid #4a90e2;
      padding: 6px 8px;
      vertical-align: middle;
      word-wrap: break-word;
      text-align: center;
    }
    th {
      background-color: #dce6f1;
      color: #1a3a5c;
      font-weight: bold;
      text-align: center;
      text-transform: uppercase;
      font-size: 9.5pt;
      letter-spacing: 0.3px;
    }
    thead tr:first-child td,
    thead tr:first-child th {
      background-color: #dce6f1;
      color: #1a3a5c;
      font-weight: bold;
      text-align: center;
      text-transform: uppercase;
    }
    tbody tr:nth-child(even) {
      background-color: #f5f9ff;
    }

    /* Tabla de datos generales */
    .rs-general-data td { font-size: 10pt; text-align: center; }
    .rs-general-data th { font-size: 9pt; }

    /* Tabla de participantes */
    .rs-participants-table td { font-size: 10pt; text-align: left; }
    .rs-participants-table td:nth-child(1) { text-align: center; width: 6%; }
    .rs-participants-table td:nth-child(3) { text-align: center; }
    .rs-participants-table td:nth-child(4) { text-align: center; }
    .rs-participants-table td:nth-child(5) { text-align: center; }

    /* Contenido de notepads (texto multilínea) */
    .rs-notepad-content {
      margin: 4px 0 8px 0;
      padding: 6px 10px;
      background-color: #fafbfc;
      border-left: 3px solid #4a90e2;
      font-size: 10pt;
      line-height: 1.5;
    }
    .rs-notepad-content p { margin: 2px 0; }
    .rs-notepad-content .rs-empty { color: #999; }

    /* Items del desarrollo */
    .rs-desarrollo-item {
      margin: 10px 0 4px 0;
      font-size: 10.5pt;
    }
    .rs-desarrollo-item strong { color: #1a3a5c; }

    /* Tabla de actividades */
    .rs-activities-table td { font-size: 9.5pt; text-align: left; }
    .rs-activities-table th { font-size: 9pt; }

    /* Tabla de temas */
    .rs-topics-table td { font-size: 9.5pt; text-align: left; }
    .rs-topics-table th { font-size: 9pt; }
    .rs-topics-table .rs-topic-header td {
      background-color: #dce6f1;
      color: #1a3a5c;
      font-weight: bold;
    }

    /* Tabla de fotos (evidencias) */
    .rs-photos-table {
      border: none;
      margin: 8px 0;
    }
    .rs-photos-table td {
      border: 1px solid #4a90e2;
      padding: 8px;
      width: 50%;
      vertical-align: top;
      text-align: center;
      background-color: #fafbfc;
    }
    .rs-photo-cell { height: 200px; }
    .rs-photo-label {
      font-size: 9pt;
      color: #1a3a5c;
      font-weight: bold;
      margin-bottom: 6px;
      text-transform: uppercase;
    }
    .rs-photo-image {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 150px;
    }
    .rs-photo-placeholder {
      color: #999;
      font-size: 9pt;
      font-style: italic;
      padding: 40px 0;
    }

    /* ====== Formato de asistencia a formación ====== */
    /* Replica el formato original: etiquetas con fondo azul claro
       (DAE7F6), texto negro, bordes negros de 1px. */
    .rs-asist-document { padding: 0; }
    .rs-asist-table td {
      border: 1px solid #000000;
      background-color: #ffffff;
      padding: 5px 8px;
      font-size: 10pt;
      color: #000000;
      text-align: center;
      vertical-align: middle;
    }
    .rs-asist-table .rs-asist-label {
      background-color: #dae7f6;
      color: #000000;
      font-weight: bold;
      text-transform: uppercase;
      text-align: center;
      font-size: 9.5pt;
    }
    .rs-asist-table .rs-asist-value {
      text-align: center;
      min-height: 24px;
    }
    .rs-asist-table .rs-asist-objetivo {
      text-align: left;
      min-height: 60px;
    }
    .rs-asist-participants td { text-align: left; }
    /* Firmas de este formato (responsable y asistentes): recuadro fijo
       de 1,40cm x 4,50cm (53x170px ≈ 1cm=38px a la escala 794px→595pt
       de A4; la imagen se ajusta sin deformarse). */
    .rs-asist-sig {
      width: 170px;
      max-width: 100%;
      height: 53px;
      object-fit: contain;
      display: block;
      margin: 0 auto;
    }
    .rs-asist-participants td:nth-child(1) { text-align: center; }
    .rs-asist-participants thead th {
      background-color: #dae7f6;
      color: #000000;
      border: 1px solid #000000;
      font-weight: bold;
      text-transform: uppercase;
      font-size: 9.5pt;
    }
    /* Título SOPORTES: NO es un campo de formulario, es un título
       del documento original. */
    .rs-asist-soportes-title {
      font-size: 12pt;
      color: #000000;
      font-weight: bold;
      text-transform: uppercase;
      text-align: center;
      margin: 18px 0 8px 0;
      letter-spacing: 1px;
    }
    /* Fotos de soportes: todas en una misma hoja, 10cm x 10cm
       (378px ≈ 10cm a la escala del contenedor A4 de 794px). La tabla
       escapa el padding del contenedor (márgenes negativos) para que
       quepan dos columnas de 10cm en el ancho de la hoja. */
    .rs-asist-photos-table {
      border: none;
      margin: 8px -36px 4px -36px;
      width: calc(100% + 72px);
    }
    .rs-asist-photos-table td.rs-asist-photo-cell {
      border: 1px solid #000000;
      width: 50%;
      padding: 6px;
      text-align: center;
      vertical-align: middle;
      background-color: #ffffff;
    }
    .rs-asist-photo-placeholder {
      width: 378px;
      height: 378px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #999;
      font-size: 10pt;
      font-weight: bold;
    }

    /* ============================================================
       INDUCCIÓN SEACOR — cuestionario: tabla de encabezado
       (RESPONSABLE / FIRMA / FECHA / CALIFICACIÓN), preguntas una
       debajo de la otra con imagen a la derecha, opciones con
       casilla X y opción con imagen, tabla de participantes y Nota.
       ============================================================ */
    .rs-seacor-document { padding: 0; color: #000000; }
    .rs-seacor-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }
    .rs-seacor-table td,
    .rs-seacor-table th {
      border: 1px solid #000000;
      padding: 5px 8px;
      font-size: 10.5pt;
      vertical-align: middle;
      color: #000000;
    }
    .rs-seacor-header th {
      text-align: center;
      font-weight: bold;
    }
    .rs-seacor-header td { text-align: center; }
    .rs-seacor-calif { font-weight: bold; }
    .rs-seacor-instruction {
      text-align: center;
      font-weight: bold;
      font-size: 11pt;
      margin: 14px 0 10px 0;
    }
    .rs-seacor-questions { width: 100%; }
    /* Cada pregunta es una TABLA de 2 filas: fila 1 = enunciado con
       franja GRIS (igual al gris de los encabezados del documento);
       fila 2 = col 1 respuestas + col 2 imagen centrada (solo si hay
       imagen; sin imagen la tabla queda de una sola columna). */
    .rs-seacor-qtable {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      margin: 0 0 8px 0;
    }
    .rs-seacor-qtable td { border: 1px solid #000000; }
    .rs-seacor-qhead {
      background-color: #d9d9d9;
      font-weight: bold;
      font-size: 10.5pt;
      text-align: left;
      padding: 4px 6px;
    }
    .rs-seacor-qbody {
      vertical-align: top;
      padding: 5px 6px 5px 10px;
    }
    .rs-seacor-qimgcell {
      width: 200px;
      vertical-align: middle;
      text-align: center;
      padding: 5px 6px;
    }
    .rs-seacor-qimgcell img {
      max-width: 188px;
      max-height: 120px;
      object-fit: contain;
      display: inline-block;
    }
    .rs-seacor-options { margin-left: 10px; }
    .rs-seacor-opt-wrap { margin: 0 0 4px 0; }
    .rs-seacor-opt {
      display: flex;
      /* CENTRADO vertical: el texto queda EXACTAMENTE al frente de su
         recuadro. Antes era align-items: flex-start + margin-top: 2px en
         el recuadro y el texto se veía un poco hacia arriba. */
      align-items: center;
      gap: 7px;
      font-size: 10.5pt;
      margin: 0;
      text-align: left;
    }
    .rs-seacor-box {
      flex: 0 0 auto;
      width: 15px;
      height: 15px;
      border: 1.4px solid #000000;
      display: block;
      padding: 0;
    }
    /* Marca X del recuadro: DOS GRADIENTES DIAGONALES CRUZADOS (CSS puro).
       html2canvas rasteriza los linear-gradient de forma geométrica, así la
       X queda SIEMPRE centrada dentro de su recuadro — ni el glifo de texto
       "X" (se desalineaba abajo-izquierda por la línea base de la fuente)
       ni un SVG en url() (html2canvas no lo cargaba) dependen del render. */
    .rs-seacor-box-x {
      background-image:
        linear-gradient(45deg, transparent 40%, #000000 40%, #000000 60%, transparent 60%),
        linear-gradient(-45deg, transparent 40%, #000000 40%, #000000 60%, transparent 60%);
      background-size: 66% 66%;
      background-position: center;
      background-repeat: no-repeat;
    }
    .rs-seacor-opt-label { flex: 1 1 auto; min-width: 0; }
    .rs-seacor-opt-img {
      max-height: 72px;
      max-width: 140px;
      display: block;
      margin: 2px 0 4px 24px;
      object-fit: contain;
    }
    .rs-seacor-short-answer {
      margin: 2px 0 2px 18px;
      font-size: 10.5pt;
      text-align: left;
    }
    .rs-seacor-short-line {
      display: inline-block;
      min-width: 300px;
      min-height: 18px;
      border-bottom: 1px solid #000000;
      /* padding-bottom: 4px separa la parte baja de los glifos de la línea
         para que la respuesta quede SOBRE la línea y no parezca tachada
         (html2canvas dibuja el borde pegado al fondo del texto si no hay
         espacio entre el texto y el borde). */
      padding: 0 6px 4px 6px;
      font-weight: bold;
      vertical-align: bottom;
    }
    .rs-seacor-participants { margin-top: 16px; }
    .rs-seacor-participants .rs-seacor-part-title {
      text-align: center;
      font-weight: bold;
      background-color: #d9d9d9;
    }
    .rs-seacor-participants th {
      text-align: center;
      font-weight: bold;
      background-color: #d9d9d9;
    }
    .rs-seacor-participants td { height: 34px; text-align: left; }

    /* Marcador de salto de página forzado: invisible, altura 0.
       renderHtmlToPdf detecta su posición Y y termina la página ahí. */
    .rs-force-page-break {
      height: 0;
      margin: 0;
      padding: 0;
      border: none;
      visibility: hidden;
    }

    /* Acta GS-FR-06: tabla de datos de la reunión, layout del original:
       bloque "Tipo de Reunión" a la izquierda y pares etiqueta/valor
       apilados a la derecha (N° acta, Fecha, Hora inicio, Hora fin, Lugar). */
    .rs-acta-datos {
      width: 100%;
      border-collapse: collapse;
      margin: 4px 0 14px 0;
    }
    .rs-acta-datos td {
      border: 1px solid #000000;
      padding: 5px 8px;
      vertical-align: middle;
    }
    .rs-acta-tipo-reunion {
      width: 34%;
      text-align: center;
    }
    .rs-acta-tipo-reunion-label {
      font-weight: bold;
      margin-bottom: 12px;
    }
    .rs-acta-tipo-reunion-value {
      padding: 0 6px;
    }
    .rs-acta-dato-label {
      width: 20%;
      white-space: nowrap;
    }
    .rs-acta-dato-value {
      width: 46%;
    }

    /* Valores inyectados (legacy) */
    .rs-filled-value {
      background-color: transparent;
      border: none;
      padding: 0;
      font-weight: 500;
      color: #1a1a1a;
    }
    .rs-injected-img { display: inline-block; text-align: center; width: 100%; }
    .rs-injected-img img {
      border: none;
      border-radius: 0;
      background: transparent;
      padding: 0;
    }

    .rs-option-selected {
      background-color: transparent !important;
      color: #1a3a5c !important;
      font-weight: bold !important;
    }

    img { max-width: 100%; height: auto; }
    ul, ol { margin: 4px 0 8px 0; padding-left: 22px; }
    li { margin: 2px 0; }

    td:empty::before { content: "\\00a0"; }
  `;
}

// ============================================================
// Extracción de metadatos del DOCX (código, versión, fecha, título)
// ============================================================

type DocxMetadata = { code: string; version: string; date: string; title: string };

/**
 * Extrae los valores de "Código", "Versión", "Fecha de Actualización" y
 * el "Título" del documento DOCX.
 */
async function extractDocxMetadataFull(
  fileDataUrl: string,
  root: HTMLElement
): Promise<DocxMetadata> {
  const fromBody = extractDocxMetadataFromBody(root);
  const result: DocxMetadata = {
    code: fromBody.code,
    version: fromBody.version,
    date: fromBody.date,
    title: "",
  };

  try {
    const fromHeader = await extractDocxMetadataFromHeaders(fileDataUrl);
    if (fromHeader.code) result.code = fromHeader.code;
    if (fromHeader.version) result.version = fromHeader.version;
    if (fromHeader.date) result.date = fromHeader.date;
    if (fromHeader.title) result.title = fromHeader.title;
  } catch (e) {
    console.warn("[docx-fill-pdf] no se pudieron leer los headers del DOCX:", e);
  }

  return result;
}

/**
 * Lee el DOCX (data URL) como ZIP usando JSZip, busca todos los
 * archivos `word/header*.xml` y extrae el texto plano de ellos.
 */
export async function extractDocxMetadataFromHeaders(
  fileDataUrl: string
): Promise<DocxMetadata> {
  const JSZipMod: any = await import("jszip");
  // Interop CJS/ESM: en node el constructor vive en `.default`.
  const JSZip = JSZipMod.default ?? JSZipMod;
  const zip = await JSZip.loadAsync(dataUrlToArrayBuffer(fileDataUrl));

  const headerFiles = Object.keys(zip.files).filter(
    (name: string) => /^word\/header\d*\.xml$/i.test(name)
  );
  if (headerFiles.length === 0) {
    return { code: "", version: "", date: "", title: "" };
  }

  let allText = "";
  for (const fname of headerFiles) {
    const xml = await zip.files[fname].async("string");
    const paragraphs = xml.split(/<\/w:p>/i);
    const paragraphTexts: string[] = [];
    for (const p of paragraphs) {
      const textMatches = p.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [];
      const t = textMatches
        .map((m: string) => m.replace(/<w:t[^>]*>/, "").replace(/<\/w:t>/, ""))
        .join("");
      if (t.trim().length > 0) paragraphTexts.push(t);
    }
    allText += " " + paragraphTexts.join(" ");
  }

  allText = allText.replace(/\s+/g, " ").trim();
  console.log("[docx-fill-pdf] header text:", allText);

  return parseMetadataFromText(allText);
}

/**
 * Dado un texto plano, extrae cada campo (Código, Versión, Fecha, Título)
 * usando regex.
 */
function parseMetadataFromText(text: string): DocxMetadata {
  const result: DocxMetadata = { code: "", version: "", date: "", title: "" };
  if (!text) return result;

  const codeMatch = text.match(
    /c[oó]digo\s*:\s*([A-Z]{1,6}(?:[-_][A-Z0-9]{1,4}){0,4})/i
  );
  if (codeMatch && codeMatch[1]) {
    result.code = codeMatch[1].trim();
  }

  const versionMatch = text.match(/versi[oó]n\s*:\s*(\d{1,3})/i);
  if (versionMatch && versionMatch[1]) {
    result.version = versionMatch[1].trim();
  }

  const dateMatch = text.match(
    /fecha(?:\s+de)?(?:\s+(?:actualizaci[oó]n|vigencia|emisi[oó]n|creaci[oó]n|elaboraci[oó]n))?\s*:\s*([^\n]{4,40}?)(?=\s+(?:versi[oó]n|c[oó]digo|formato|acta)\b|$)/i
  );
  if (dateMatch && dateMatch[1]) {
    result.date = dateMatch[1].trim();
  }

  // Título: palabras en MAYÚSCULAS separadas por espacios/­/­-. Usar
  // [A-ZÁÉÍÓÚÑ]+ por palabra (no una clase de caracteres que incluya
  // espacios) para no capturar fragmentos mixtos: en "…ACTA DE REUNIÓN
  // Versión: 03" la clase antigua paraba en "ACTA DE REUNIÓN V".
  const titleMatch = text.match(
    /(formato\s+(?:de\s+)?[A-ZÁÉÍÓÚÑ]+(?:[\s\/\-]+[A-ZÁÉÍÓÚÑ]+)*|acta\s+de\s+[A-ZÁÉÍÓÚÑ]+(?:[\s\/\-]+[A-ZÁÉÍÓÚÑ]+)*)/i
  );
  if (titleMatch && titleMatch[1]) {
    let t = titleMatch[1].trim();
    t = t.replace(/\s+(?:versi[oó]n|c[oó]digo|fecha)\b.*$/i, "").trim();
    result.title = t;
  }

  return result;
}

/**
 * Extrae los valores de "Código", "Versión" y "Fecha de Actualización"
 * del HTML generado por mammoth al convertir el DOCX (cuerpo del doc).
 */
function extractDocxMetadataFromBody(root: HTMLElement): { code: string; version: string; date: string } {
  const result = { code: "", version: "", date: "" };
  const cells = Array.from(root.querySelectorAll("td, th")) as HTMLTableCellElement[];

  const patterns: Array<{ key: keyof typeof result; label: RegExp; valueInSameCell: RegExp; labelTest: RegExp }> = [
    {
      key: "code",
      label: /c[oó]digo\s*:\s*/i,
      labelTest: /c[oó]digo\s*:?\s*/i,
      valueInSameCell: /c[oó]digo\s*:\s*([A-Z]{1,6}[-_]?\d{0,3}[A-Z0-9-_]*)/i,
    },
    {
      key: "version",
      label: /versi[oó]n\s*:\s*/i,
      labelTest: /versi[oó]n\s*:?\s*/i,
      valueInSameCell: /versi[oó]n\s*:\s*(\d{1,3})/i,
    },
    {
      key: "date",
      label: /fecha\s*(de\s*actualizaci[oó]n)?\s*:\s*/i,
      labelTest: /fecha\s*(de\s*actualizaci[oó]n)?\s*:?\s*/i,
      valueInSameCell: /fecha\s*(de\s*actualizaci[oó]n)?\s*:\s*([\d]{1,2}\s+de\s+\w+\s+de\s+\d{4}|[\d]{1,2}[\/\-][\d]{1,2}[\/\-]\d{4}|\d{4}-\d{2}-\d{2})/i,
    },
  ];

  for (const { key, label, valueInSameCell, labelTest } of patterns) {
    let found = false;
    for (let i = 0; i < cells.length && !found; i++) {
      const cell = cells[i];
      const text = (cell.textContent || "").trim();

      const matchSame = text.match(valueInSameCell);
      if (matchSame && matchSame[1]) {
        result[key] = matchSame[1].trim();
        found = true;
        continue;
      }

      if (label.test(text)) {
        const remainder = text.replace(labelTest, "").trim();
        if (remainder && remainder.length <= 50) {
          result[key] = remainder;
          found = true;
          continue;
        }
        if (i + 1 < cells.length) {
          const nextCell = cells[i + 1];
          const nextText = (nextCell.textContent || "").trim();
          if (nextText && nextText.length <= 50 && !labelTest.test(nextText)) {
            result[key] = nextText;
            found = true;
            continue;
          }
        }
      }
    }
  }

  return result;
}

// ============================================================
// Encabezado (header de 3 columnas) — parte SUPERIOR de cada página
// ============================================================

function drawHeader(
  pdf: any,
  config: HeaderConfig,
  pageWidth: number,
  pageHeight: number,
  headerHeight: number,
  logoImg: string | null,
  logoFormat: "PNG" | "JPEG",
  _pageNum: number
): void {
  const margin = 32;
  const headerTop = 0;
  const headerBottom = headerHeight;
  // Caja del encabezado estilo tabla (como el formato original DOCX):
  // borde negro exterior + separadores verticales entre columnas.
  const boxTop = headerTop + 6;
  const boxBottom = headerBottom - 2;

  pdf.setFillColor(255, 255, 255);
  pdf.rect(0, headerTop, pageWidth, headerHeight, "F");

  // Proporciones de las 3 columnas según la tabla del formato original
  // (2690 / 5335 / 2735 twips ≈ 25% / 49.6% / 25.4%).
  const innerWidth = pageWidth - 2 * margin;
  const col1Width = innerWidth * 0.25;
  const col2Width = innerWidth * 0.496;
  const col1End = margin + col1Width;
  const col2End = col1End + col2Width;

  if (logoImg) {
    try {
      // Dibujar el logo con su proporción natural (en el formato original
      // es horizontal), limitado a la altura y al ancho de la columna.
      const maxLogoH = 40;
      const maxLogoW = col1Width - 10;
      let logoW = maxLogoH;
      let logoH = maxLogoH;
      try {
        const props = pdf.getImageProperties(logoImg);
        if (props?.width && props?.height) {
          const ratio = props.width / props.height;
          logoH = maxLogoH;
          logoW = logoH * ratio;
          if (logoW > maxLogoW) {
            logoW = maxLogoW;
            logoH = logoW / ratio;
          }
        }
      } catch {
        /* getImageProperties no disponible: fallback cuadrado */
      }
      const logoX = margin + (col1Width - logoW) / 2;
      const logoY = headerTop + (headerHeight - logoH) / 2;
      pdf.addImage(logoImg, logoFormat, logoX, logoY, logoW, logoH);
    } catch (e) {
      console.warn("[docx-fill-pdf] error dibujando logo:", e);
    }
  }

  const title = (config.title || "").trim().toUpperCase();
  if (title) {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(13);
    pdf.setTextColor(0, 0, 0);
    const titleLines = pdf.splitTextToSize(title, col2Width - 16);
    const col2Center = (col1End + col2End) / 2;
    const lineHeight = 14;
    const totalH = titleLines.length * lineHeight;
    const fontHeight = 10;
    const startY =
      headerTop +
      (headerHeight - totalH) / 2 +
      (lineHeight + fontHeight) / 2 -
      4;
    titleLines.forEach((line: string, i: number) => {
      const w = pdf.getTextWidth(line);
      pdf.text(line, col2Center - w / 2, startY + i * lineHeight);
    });
  }

  // Metadatos (Código / Versión / Fecha de Actualización) centrados
  // dentro de la columna derecha, como en el formato original (jc=center).
  const col3Center = (col2End + pageWidth - margin) / 2;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.setTextColor(60, 60, 60);

  const drawCenteredMeta = (label: string, value: string | null, y: number) => {
    if (value) {
      pdf.setFont("helvetica", "bold");
      const labelW = pdf.getTextWidth(label);
      pdf.setFont("helvetica", "normal");
      const valueW = pdf.getTextWidth(" " + value);
      const startX = col3Center - (labelW + valueW) / 2;
      pdf.setFont("helvetica", "bold");
      pdf.text(label, startX, y);
      pdf.setFont("helvetica", "normal");
      pdf.text(" " + value, startX + labelW, y);
    } else {
      pdf.setFont("helvetica", "bold");
      const labelW = pdf.getTextWidth(label);
      pdf.text(label, col3Center - labelW / 2, y);
    }
  };

  // Altura del bloque de metadatos para centrarlo verticalmente.
  const metaBlockH =
    (config.code ? 1 : 0) * 10.5 +
    (config.version ? 1 : 0) * 10.5 +
    (config.date ? 2 : 0) * 10.5;
  let textY3 = boxTop + (boxBottom - boxTop - metaBlockH) / 2 + 8;

  if (config.code) {
    drawCenteredMeta("Código:", config.code, textY3);
    textY3 += 10.5;
  }
  if (config.version) {
    drawCenteredMeta("Versión:", config.version, textY3);
    textY3 += 10.5;
  }
  if (config.date) {
    drawCenteredMeta("Fecha de Actualización:", null, textY3);
    textY3 += 10.5;
    pdf.setFont("helvetica", "normal");
    const dateW = pdf.getTextWidth(config.date);
    pdf.text(config.date, col3Center - dateW / 2, textY3);
  }

  // Bordes tipo tabla (como el original: single, negro, 0.5pt).
  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.7);
  pdf.rect(margin, boxTop, innerWidth, boxBottom - boxTop);
  pdf.line(col1End, boxTop, col1End, boxBottom);
  pdf.line(col2End, boxTop, col2End, boxBottom);
}

// ============================================================
// Utilidades
// ============================================================

function normalizeText(s: string): string {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[:：.\-_*]+$/g, "")
    .replace(/[_\s]+/g, " ")
    .trim();
}

function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const idx = dataUrl.indexOf(",");
  const base64 = idx >= 0 ? dataUrl.substring(idx + 1) : dataUrl;
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let s = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    s += String.fromCharCode.apply(null, Array.from(chunk));
  }
  return btoa(s);
}
