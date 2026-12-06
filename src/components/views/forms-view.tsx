"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@/lib/store";
import { normalizeActaFields, getCurrentMonthValue, getNextMonthValue } from "@/lib/template-parser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Card } from "@/components/ui/card";
import { SharedDataBanner } from "@/components/ui/shared-data-banner";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  FileStack,
  FileText,
  CheckCircle2,
  CloudUpload,
  ChevronLeft,
  ExternalLink,
  Info,
  History,
  Building2,
  Plus,
  Trash2,
  Users,
  Edit3,
  X,
  Image as ImageIcon,
  ClipboardList,
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
} from "lucide-react";
import { toast } from "sonner";
import type { DocumentTemplate, FormSubmission, Folder, TemplateField, HeaderConfig } from "@/lib/types";
import { FolderGrid } from "@/components/folder-grid";
import { getIcon } from "@/lib/icons";
import {
  requestAccessToken,
  uploadFileToDrive,
  pickDriveFolder,
} from "@/lib/drive";
import { buildSubmissionFileName } from "@/lib/pdf-generator";
import { generateFilledPdf } from "@/lib/pdf-overlay";
import { SignaturePad } from "@/components/signature-pad";
import { ImageUploader } from "@/components/image-uploader";
import {
  isQuizTemplate,
  computeQuizScore,
  defaultQuizParticipantColumns,
  isShortAnswerAccepted,
} from "@/lib/quiz";
import { convertToJpegDataUrl } from "@/lib/image-convert";
import type { QuizQuestion } from "@/lib/types";

/**
 * Parsea el valor de un campo "participants" (JSON string) a un array
 * de objetos. Devuelve [] si el valor está vacío o es inválido.
 */
function parseParticipantsValue(value: string): Record<string, string>[] {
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

/** Serializa un array de participantes a JSON string (para almacenar en FormSubmission.data). */
function serializeParticipants(rows: Record<string, string>[]): string {
  return JSON.stringify(rows);
}

/**
 * Detecta si una columna de la tabla de participantes es una columna de
 * numeración automática (ej: "N°", "N", "No", "No.", "Número", "Núm",
 * "Ítem", "Item", "#", "Num"). Estas columnas se rellenan automáticamente
 * con el número de fila (1, 2, 3...) y NO deben ser editables.
 */
function isAutoNumberColumn(col: string): boolean {
  const c = col.trim().toLowerCase();
  if (!c) return false;
  // Coincidencias exactas
  const exact = ["n°", "n", "no", "no.", "núm", "num", "número", "numero", "ítem", "item", "#", "nro", "nro."];
  if (exact.includes(c)) return true;
  // Que empiece con "n°" o "nro" o "num" seguido de espacios/símbolos
  if (/^(n°|nro|núm|num)[\s._-]*$/.test(c)) return true;
  return false;
}

/**
 * Dado un array de filas y la lista de columnas, devuelve una copia donde
 * todas las columnas tipo "N°" contienen el número de la fila (1-indexed).
 * Si ninguna columna es de numeración, devuelve las filas sin cambios.
 */
function normalizeAutoNumberColumns(
  rows: Record<string, string>[],
  columns: string[]
): Record<string, string>[] {
  const numCols = columns.filter(isAutoNumberColumn);
  if (numCols.length === 0) return rows;
  return rows.map((r, i) => {
    const next = { ...r };
    for (const col of numCols) next[col] = String(i + 1);
    return next;
  });
}

export function FormsView() {
  const templates = useStore((s) => s.templates);
  const submissions = useStore((s) => s.submissions);
  const folders = useStore((s) => s.folders);
  const addFolder = useStore((s) => s.addFolder);
  const updateFolder = useStore((s) => s.updateFolder);
  const removeFolder = useStore((s) => s.removeFolder);

  const [activeTemplate, setActiveTemplate] = useState<DocumentTemplate | null>(null);
  const [expandedFolderId, setExpandedFolderId] = useState<string | null>(null);

  const recentSubmissions = useMemo(
    () => submissions.slice(0, 5),
    [submissions]
  );

  // Formularios (envíos) y documentos por carpeta
  const { submissionsByFolder, templatesByFolder, looseTemplates } = useMemo(() => {
    const subs: Record<string, FormSubmission[]> = {};
    const tpls: Record<string, DocumentTemplate[]> = {};
    const loose: DocumentTemplate[] = [];
    for (const s of submissions) {
      if (s.folderId) (subs[s.folderId] ??= []).push(s);
    }
    for (const t of templates) {
      if (t.folderId) (tpls[t.folderId] ??= []).push(t);
      else loose.push(t);
    }
    return { submissionsByFolder: subs, templatesByFolder: tpls, looseTemplates: loose };
  }, [templates, submissions]);

  // Badge del tile: total de elementos (formularios creados + documentos)
  const folderCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const f of folders) {
      counts[f.id] =
        (submissionsByFolder[f.id]?.length ?? 0) +
        (templatesByFolder[f.id]?.length ?? 0);
    }
    return counts;
  }, [folders, submissionsByFolder, templatesByFolder]);

  // Tile de documento para diligenciar (reutilizado dentro de las carpetas
  // desplegadas y en la sección "Sin carpeta")
  const renderTemplateTile = (t: DocumentTemplate) => {
    const Icon = getIcon(t.icon);
    return (
      <button
        key={t.id}
        onClick={() => setActiveTemplate(t)}
        className="flex flex-col items-center gap-1.5 group"
      >
        <div className="size-16 rounded-2xl bg-brand-gradient flex items-center justify-center shadow-md group-hover:scale-105 group-active:scale-95 transition-transform">
          <Icon className="size-7 text-white" />
        </div>
        <span className="text-[11px] text-center text-brand-ink line-clamp-2 leading-tight font-medium w-full">
          {t.name}
        </span>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <header className="px-1">
        <h2 className="text-xl font-bold text-brand-ink">Formularios</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Toca una carpeta para ver sus documentos y los formularios creados.
          Los campos vinculados a empresa o actividad se mostrarán como listas
          desplegables.
        </p>
      </header>

      <SharedDataBanner entity="formularios" />

      {templates.length === 0 && folders.length === 0 ? (
        <EmptyState />
      ) : (
        <>
          {/* ===== Carpetas de organización (diseño de la imagen) ===== */}
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground font-semibold mb-2 px-1">
              Documentos disponibles
            </p>
            <FolderGrid
              folders={folders}
              counts={folderCounts}
              isLocked={(id) =>
                (submissionsByFolder[id]?.length ?? 0) > 0 ||
                (templatesByFolder[id]?.length ?? 0) > 0
              }
              expandedId={expandedFolderId}
              onToggle={(id) => setExpandedFolderId((cur) => (cur === id ? null : id))}
              onAdd={async (name) => {
                const created = await addFolder(name);
                if (!created) {
                  toast.error("No se pudo crear la carpeta");
                  return false;
                }
                toast.success("Carpeta creada");
                return true;
              }}
              onRename={async (id, name) => {
                const ok = await updateFolder(id, name);
                if (!ok) {
                  toast.error("No se pudo modificar la carpeta");
                  return false;
                }
                toast.success("Carpeta modificada");
                return true;
              }}
              onDelete={async (id) => {
                const ok = await removeFolder(id);
                if (!ok) {
                  toast.error("No se pudo eliminar la carpeta");
                  return false;
                }
                if (expandedFolderId === id) setExpandedFolderId(null);
                return true;
              }}
              renderItems={(folderId) => {
                const folderSubs = submissionsByFolder[folderId] ?? [];
                const folderTpls = templatesByFolder[folderId] ?? [];
                return (
                  <div className="space-y-4">
                    {/* Documentos de la carpeta (para diligenciar) */}
                    {folderTpls.length > 0 && (
                      <div>
                        <p className="text-xs uppercase tracking-wide text-muted-foreground font-semibold mb-2 px-1">
                          Documentos de la carpeta
                        </p>
                        <div className="grid grid-cols-4 gap-3">
                          {folderTpls.map(renderTemplateTile)}
                        </div>
                      </div>
                    )}
                    {/* Formularios creados en la carpeta */}
                    <div>
                      <div className="flex items-center gap-2 mb-2 px-1">
                        <History className="size-4 text-[#105090]" />
                        <p className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">
                          Formularios creados
                        </p>
                      </div>
                      {folderSubs.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-4">
                          Aún no hay formularios diligenciados en esta carpeta.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {folderSubs.map((s) => (
                            <RecentSubmissionRow key={s.id} submission={s} />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              }}
              itemsEmptyLabel="No hay documentos ni formularios en esta carpeta"
            />
          </div>

          {/* Documentos sin carpeta (migrados antes de las carpetas) */}
          {looseTemplates.length > 0 && (
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground font-semibold mb-2 px-1">
                Sin carpeta
              </p>
              <div className="grid grid-cols-4 gap-3">
                {looseTemplates.map(renderTemplateTile)}
              </div>
            </div>
          )}

          {/* Envíos recientes */}
          {recentSubmissions.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2 px-1">
                <History className="size-4 text-[#105090]" />
                <p className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">
                  Envíos recientes
                </p>
              </div>
              <div className="space-y-2">
                {recentSubmissions.map((s) => (
                  <RecentSubmissionRow key={s.id} submission={s} />
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {activeTemplate && (
        <FormFillSheet
          template={activeTemplate}
          open={!!activeTemplate}
          onOpenChange={(v) => !v && setActiveTemplate(null)}
        />
      )}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="text-center py-12 px-4 rounded-xl border-2 border-dashed border-[#C9D6E5] bg-white/50">
      <FileStack className="size-12 mx-auto text-[#7090D0] mb-3" />
      <p className="font-medium text-brand-ink">No hay plantillas</p>
      <p className="text-sm text-muted-foreground mt-1">
        Primero sube documentos en la pestaña <b>Plantillas</b> para poder
        diligenciarlos aquí.
      </p>
    </div>
  );
}

function RecentSubmissionRow({ submission }: { submission: FormSubmission }) {
  const isDrive = submission.status === "saved-drive";
  return (
    <Card className="p-3 flex items-center gap-3">
      <div
        className={`size-9 rounded-lg flex items-center justify-center shrink-0 ${
          isDrive
            ? "bg-green-100 text-green-700"
            : submission.status === "error"
            ? "bg-red-100 text-red-700"
            : "bg-brand-gradient-soft text-[#105090]"
        }`}
      >
        {isDrive ? (
          <CheckCircle2 className="size-5" />
        ) : submission.status === "error" ? (
          <Info className="size-5" />
        ) : (
          <FileText className="size-5" />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate">
          {submission.templateName}
        </p>
        <p className="text-xs text-muted-foreground">
          {new Date(submission.createdAt).toLocaleString("es-CO")}
          {submission.driveFolderName && ` · ${submission.driveFolderName}`}
        </p>
      </div>
      {isDrive && submission.driveFileUrl && (
        <a
          href={submission.driveFileUrl}
          target="_blank"
          rel="noreferrer"
          className="text-[#1050B0] hover:text-[#105090]"
        >
          <ExternalLink className="size-4" />
        </a>
      )}
    </Card>
  );
}

// ============================================================
// Sheet para diligenciar el formulario de una plantilla
// ============================================================
function FormFillSheet({
  template,
  open,
  onOpenChange,
}: {
  template: DocumentTemplate;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const companies = useStore((s) => s.companies);
  const activities = useStore((s) => s.activities);
  const driveConfig = useStore((s) => s.driveConfig);
  const addSubmission = useStore((s) => s.addSubmission);
  const updateSubmission = useStore((s) => s.updateSubmission);

  // Actas (GS-FR-06): normaliza en memoria los campos de plantillas ya
  // guardadas para que las mejoras nuevas apliquen sin re-subir el DOCX
  // (columna "Asistió" como lista SI/NO, responsables por defecto del
  // formato original en las tablas de actividades).
  const normalizedFields = useMemo(
    () => normalizeActaFields(template.fields),
    [template.fields]
  );

  const [values, setValues] = useState<Record<string, string>>({});
  // Empresa seleccionada para el encabezado del PDF (independiente de los
  // campos de la plantilla — siempre se puede escoger)
  const [headerCompanyName, setHeaderCompanyName] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState("");

  // Al abrir el sheet, inicializamos los valores con los `defaultValue`
  // de cada campo. Esto carga automáticamente el texto pre-rellenado del
  // DOCX en campos tipo "notepad" y la opción por defecto en selects.
  // Para campos compuestos (activities-table, topics-table, image-gallery),
  // NO copiamos el defaultValue aquí porque esos componentes tienen su
  // propia lógica de inicialización.
  // IMPORTANTE: solo seteamos defaultValue si la clave NO existe ya,
  // para no sobrescribir valores editados.
  useEffect(() => {
    if (!open) return;
    setValues((prev) => {
      const next = { ...prev };
      for (const f of normalizedFields) {
        if (!f.defaultValue) continue;
        if (
          f.type === "activities-table" ||
          f.type === "topics-table" ||
          f.type === "image-gallery"
        ) {
          continue;
        }
        if (!(f.id in next) || !next[f.id]) {
          next[f.id] = f.defaultValue;
        }
      }
      // Acta: "Próxima Reunión" (mes/año) por defecto = mes siguiente al
      // actual, calculado dinámicamente al abrir el formulario.
      for (const f of normalizedFields) {
        if (f.type !== "month-year") continue;
        const lbl = f.label
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "");
        if (!/proxima\s+reunion/.test(lbl)) continue;
        if (!(f.id in next) || !next[f.id]) {
          next[f.id] = getNextMonthValue();
        }
      }
      return next;
    });
    setHeaderCompanyName("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, template.id]);

  const Icon = getIcon(template.icon);

  // ¿La plantilla es un cuestionario (inducción/reinducción)?
  const isQuiz = isQuizTemplate(template.name);
  // Campo de tipo quiz (si existe)
  const quizField = normalizedFields.find((f) => f.type === "quiz");
  // Campo "Calificación" (cualquier etiqueta que coincida)
  const calificacionField = normalizedFields.find((f) =>
    /calificacion/i.test(
      f.label.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    )
  );

  /**
   * Calcula el porcentaje de aciertos del cuestionario a partir de
   * los valores actuales del formulario y lo escribe en el campo
   * "Calificación" (si existe). Se llama cada vez que cambia una
   * respuesta del quiz.
   */
  function recomputeScore(nextValues: Record<string, string>) {
    if (!quizField || !calificacionField) return;
    const questions: QuizQuestion[] = quizField.questions ?? [];
    if (questions.length === 0) return;
    const answers: Record<number, number | string> = {};
    for (let i = 0; i < questions.length; i++) {
      const raw = nextValues[`${quizField.id}__q${i}`];
      if (raw !== undefined && raw !== "") {
        // Si la pregunta es "short", el valor es texto libre.
        if (questions[i].kind === "short") {
          answers[i] = raw;
        } else {
          // Para opción múltiple o Sí/No, el valor es el índice.
          const n = parseInt(raw, 10);
          if (!isNaN(n)) answers[i] = n;
        }
      }
    }
    const { correct, total, percent, earned, totalWeight } = computeQuizScore(questions, answers);
    // Ej: "100% (100/100 pts)" — suma de las valoraciones de las preguntas
    // correctas contra la suma total de valoraciones (→ 100% con todo bien).
    const fmtPts = (n: number) => {
      const rounded = Math.round(n * 10) / 10;
      return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    };
    const scoreText = `${percent}% (${fmtPts(earned)}/${fmtPts(totalWeight)} pts, ${correct}/${total})`;
    return scoreText;
  }

  function setValue(fieldId: string, value: string) {
    setValues((v) => {
      const next = { ...v, [fieldId]: value };
      // Si cambió una respuesta del quiz, recalcular la calificación
      if (quizField && calificacionField && fieldId.startsWith(`${quizField.id}__q`)) {
        const score = recomputeScore(next);
        if (score !== undefined) {
          next[calificacionField.id] = score;
        }
      }
      return next;
    });
  }

  function resetForm() {
    // Inicializar valores con `defaultValue` de cada campo (útil para
    // campos tipo notepad, select con opción por defecto, etc.).
    const initial: Record<string, string> = {};
    for (const f of normalizedFields) {
      if (f.defaultValue) {
        initial[f.id] = f.defaultValue;
      }
    }
    setValues(initial);
    setHeaderCompanyName("");
  }

  function validate(): string | null {
    for (const f of normalizedFields) {
      if (!f.required) continue;
      const raw = values[f.id] ?? "";
      if (f.type === "participants") {
        const rows = parseParticipantsValue(raw);
        if (rows.length === 0) {
          return `El campo "${f.label}" requiere al menos un participante`;
        }
        continue;
      }
      if (f.type === "quiz") {
        const qs = f.questions ?? [];
        if (qs.length === 0) {
          return `El campo "${f.label}" no tiene preguntas definidas`;
        }
        for (let i = 0; i < qs.length; i++) {
          const ans = values[`${f.id}__q${i}`];
          if (ans === undefined || ans === "") {
            return `Responde la pregunta ${i + 1} del cuestionario`;
          }
        }
        continue;
      }
      // El campo "Calificación" es auto-calculado, no validar
      if (calificacionField && f.id === calificacionField.id) continue;
      if (f.type === "image" || f.type === "signature") {
        // Para imágenes/firmas el valor es un data URL; basta con
        // comprobar que no esté vacío y empiece con "data:image".
        if (!raw || !raw.startsWith("data:image")) {
          return `El campo "${f.label}" es obligatorio`;
        }
        continue;
      }
      if (!raw.trim()) {
        return `El campo "${f.label}" es obligatorio`;
      }
    }
    return null;
  }

  async function handleSave() {
    const error = validate();
    if (error) {
      toast.error(error);
      return;
    }

    // Construir el payload de datos. Para los campos tipo "quiz",
    // serializamos las respuestas como un JSON legible en values[fieldId]
    // (además de las claves __q0, __q1 que usa el renderer). Cada entrada
    // lleva el índice elegido (selectedIdx), si fue correcta y la imagen
    // subida al diligenciar (si la hay) — el PDF de Inducción SEACOR lee
    // de aquí las marcas X y las imágenes por pregunta.
    const finalData: Record<string, string> = { ...values };
    if (quizField) {
      const qs = quizField.questions ?? [];
      const answers: Array<{
        n: number;
        prompt: string;
        kind?: string;
        selected?: string;
        selectedIdx?: number | null;
        correct?: boolean;
        image?: string;
      }> = [];
      for (let i = 0; i < qs.length; i++) {
        const raw = values[`${quizField.id}__q${i}`];
        const fillImage = values[`${quizField.id}__img${i}`];
        const image =
          fillImage && fillImage.startsWith("data:image/")
            ? fillImage
            : undefined;
        if (qs[i].kind === "short") {
          // Respuesta corta: el valor es texto libre. Se evalúa contra las
          // respuestas aceptadas de la pregunta (sin tildes ni mayúsculas).
          const answered = raw !== undefined && raw !== "";
          if (!answered && !image) continue;
          answers.push({
            n: i + 1,
            prompt: qs[i].prompt,
            kind: "short",
            selected: answered ? raw : "",
            correct: answered ? isShortAnswerAccepted(qs[i], raw) : false,
            image,
          });
        } else {
          // Opción múltiple o Sí/No: el valor es el índice.
          const answered = raw !== undefined && raw !== "";
          const idx = answered ? parseInt(raw, 10) : NaN;
          if (!answered && !image) continue;
          answers.push({
            n: i + 1,
            prompt: qs[i].prompt,
            kind: qs[i].kind === "yesno" ? "yesno" : "multiple",
            selected: answered ? (qs[i].options[idx] ?? "") : "",
            selectedIdx: answered && !isNaN(idx) ? idx : null,
            correct: answered && !isNaN(idx) ? idx === qs[i].correctIndex : false,
            image,
          });
        }
      }
      finalData[quizField.id] = JSON.stringify(answers);
    }

    const submission = await addSubmission({
      templateId: template.id,
      templateName: template.name,
      data: finalData,
    });

    if (!submission) {
      toast.error("No se pudo guardar el envío (error de red o sesión)");
      return;
    }

    setSaving(true);
    setProgress(10);
    setProgressLabel("Generando documento…");

    try {
      // Determinar la empresa seleccionada:
      // 1) Si el formulario tiene un campo tipo "company" diligenciado, usar ese.
      // 2) Si no, usar la empresa del selector de encabezado.
      const companyField = normalizedFields.find(
        (f) => f.type === "company" && (values[f.id] ?? "").trim()
      );
      const selectedCompanyName =
        (companyField ? values[companyField.id] : "") ||
        headerCompanyName ||
        "";
      const selectedCompany = selectedCompanyName
        ? companies.find((c) => c.name === selectedCompanyName) ?? null
        : null;

      // Construir headerConfig para el PDF: usa el logo de la
      // empresa seleccionada + el título de la plantilla.
      // Los valores de código/versión/fecha se extraen del DOCX
      // original dentro de generateFilledPdfFromDocx (no se
      // proveen placeholders aquí).
      const headerConfig: HeaderConfig = {
        logoDataUrl: selectedCompany?.logoDataUrl ?? null,
        title: template.name,
        // code, version, date: se extraen del DOCX original
      };

      // Generar PDF que PRESERVA el diseño del documento original:
      // se clona el PDF original y se superponen los valores en sus posiciones.
      // No se guarda copia del documento original.
      const { content: pdfBase64 } = await generateFilledPdf(template, submission, headerConfig);

      setProgress(40);
      setProgressLabel("Conectando con Google…");

      // Verificar configuración de Drive (credenciales globales del admin)
      if (!driveConfig.clientId) {
        throw new Error(
          "Google Drive no está configurado. Pide al administrador que configure el Client ID en Ajustes."
        );
      }
      if (!driveConfig.apiKey) {
        throw new Error(
          "Google Drive no tiene API Key. Pide al administrador que la configure en Ajustes."
        );
      }

      // Solicitar token OAuth (interactivo, primera vez pide consentimiento).
      // Funciona para admin y gestor — ambos usan las credenciales globales.
      setProgress(50);
      setProgressLabel("Autenticando…");
      const accessToken = await requestAccessToken(
        driveConfig.clientId,
        true
      );

      // Permitir al usuario (admin o gestor) SELECCIONAR la carpeta de
      // destino en Drive mediante el Google Picker. Se usa el Picker en
      // cada guardado para que el usuario decida dónde organizar el PDF.
      setProgress(60);
      setProgressLabel("Selecciona la carpeta de destino…");
      const pickedFolder = await pickDriveFolder({
        apiKey: driveConfig.apiKey,
        clientId: driveConfig.clientId,
        accessToken,
      });

      // Si el usuario canceló el picker, abortar la subida sin error
      // (no marcamos el envío como error, simplemente no se sube).
      if (!pickedFolder) {
        toast.info("Subida cancelada", {
          description: "No se seleccionó ninguna carpeta de Drive.",
        });
        await updateSubmission(submission.id, {
          status: "saved-locally",
        });
        return;
      }

      // Carpeta elegida por el usuario (admin o gestor) en el Picker.
      const targetFolder = {
        id: pickedFolder.id,
        name: pickedFolder.name,
      };

      // Subir el PDF generado a la carpeta elegida por el usuario.
      // Si el template tiene un campo "Nombre del informe" (típico de
      // Si el template tiene un campo con `customPdfName: true` o con
      // label "nombre del informe" (típico de "Informe de actividades"),
      // lo usamos como nombre base del PDF.
      setProgress(80);
      setProgressLabel("Subiendo formulario…");
      const customNameField = normalizedFields.find((f) => {
        if (f.customPdfName) return true;
        const lbl = f.label
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9\s]/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        return lbl === "nombre del informe" || lbl === "nombre del documento";
      });
      const customName = customNameField
        ? (submission.data[customNameField.id] ?? "").trim()
        : "";
      const fileName = buildSubmissionFileName(template, customName || undefined);
      const uploaded = await uploadFileToDrive(
        accessToken,
        {
          name: fileName,
          mimeType: "application/pdf",
          content: pdfBase64,
          isBase64: true,
        },
        targetFolder.id
      );

      setProgress(100);
      setProgressLabel("¡Guardado!");

      await updateSubmission(submission.id, {
        status: "saved-drive",
        driveFileId: uploaded.id,
        driveFileUrl: uploaded.webViewLink,
        driveFolderId: targetFolder.id,
        driveFolderName: targetFolder.name,
      });

      toast.success("Formulario guardado en Google Drive", {
        description: `Carpeta: ${targetFolder.name}`,
        action: uploaded.webViewLink
          ? {
              label: "Abrir",
              onClick: () => window.open(uploaded.webViewLink, "_blank"),
            }
          : undefined,
      });

      resetForm();
      onOpenChange(false);
    } catch (e: any) {
      console.error(e);
      await updateSubmission(submission.id, {
        status: "error",
        errorMessage: e?.message ?? String(e),
      });
      toast.error("No se pudo guardar en Drive", {
        description: e?.message ?? "Error desconocido",
      });
    } finally {
      setSaving(false);
      setTimeout(() => {
        setProgress(0);
        setProgressLabel("");
      }, 1500);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="h-[92vh] max-w-md mx-auto rounded-t-2xl p-0 flex flex-col"
      >
        <SheetHeader className="px-4 py-3 border-b border-[#C9D6E5] bg-brand-gradient text-white">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
              <Icon className="size-5" />
            </div>
            <div className="flex-1 min-w-0 text-left">
              <SheetTitle className="text-white text-base truncate">
                {template.name}
              </SheetTitle>
              <SheetDescription className="text-white/80 text-xs">
                Diligencia el formulario y guárdalo en Drive
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {template.description && (
            <div className="rounded-lg bg-brand-gradient-soft p-3 text-sm">
              {template.description}
            </div>
          )}

          {/* Drive status */}
          <DriveStatusBanner />

          {/* Selector de empresa para el encabezado del PDF */}
          <div className="rounded-lg border border-[#C9D6E5] bg-white p-3 space-y-2">
            <Label className="text-sm font-medium flex items-center gap-1.5">
              <Building2 className="size-4 text-[#105090]" />
              Empresa para el encabezado
              <span className="text-xs text-muted-foreground font-normal">
                (su logo aparecerá en el PDF)
              </span>
            </Label>
            <Select
              value={headerCompanyName}
              onValueChange={setHeaderCompanyName}
            >
              <SelectTrigger>
                <SelectValue
                  placeholder={
                    companies.length === 0
                      ? "No hay empresas registradas"
                      : "Selecciona una empresa…"
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {companies.map((c) => (
                  <SelectItem key={c.id} value={c.name}>
                    <span className="flex items-center gap-2">
                      {c.logoDataUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={c.logoDataUrl}
                          alt=""
                          className="size-5 object-contain"
                        />
                      )}
                      {c.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {headerCompanyName &&
              companies.find((c) => c.name === headerCompanyName)
                ?.logoDataUrl && (
                <div className="flex items-center gap-2 rounded-md bg-brand-gradient-soft p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={
                      companies.find((c) => c.name === headerCompanyName)
                        ?.logoDataUrl ?? ""
                    }
                    alt="Logo"
                    className="h-8 w-auto object-contain"
                  />
                  <span className="text-xs text-muted-foreground">
                    Logo listo para incluir en el encabezado del PDF
                  </span>
                </div>
              )}
          </div>

          {normalizedFields.map((field) => {
            // El campo "Calificación" se renderiza como read-only
            // con el porcentaje calculado en vivo.
            if (calificacionField && field.id === calificacionField.id) {
              return (
                <CalificacionField
                  key={field.id}
                  field={field}
                  value={values[field.id] ?? ""}
                />
              );
            }
            // El campo "quiz" tiene un renderer dedicado que maneja
            // múltiples respuestas (una por pregunta).
            if (field.type === "quiz") {
              return (
                <QuizRenderer
                  key={field.id}
                  field={field}
                  values={values}
                  setValue={setValue}
                />
              );
            }
            return (
              <FieldRenderer
                key={field.id}
                field={field}
                value={values[field.id] ?? ""}
                onChange={(v) => setValue(field.id, v)}
                companies={companies}
                activities={activities}
                templateName={template.name}
              />
            );
          })}
        </div>

        <div className="border-t border-[#C9D6E5] p-3 bg-white space-y-2">
          {saving && (
            <div className="space-y-1">
              <Progress value={progress} className="h-2" />
              <p className="text-xs text-center text-muted-foreground">
                {progressLabel}
              </p>
            </div>
          )}
          <div className="flex gap-2">
            <Button
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={saving}
              className="flex-1"
            >
              Cancelar
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving}
              className="flex-1 bg-brand-gradient text-white"
            >
              <CloudUpload className="size-4" />
              {saving ? "Guardando…" : "Guardar en Drive"}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function DriveStatusBanner() {
  const driveConfig = useStore((s) => s.driveConfig);
  // Para guardar en Drive se requiere: Client ID + API Key (credenciales
  // globales configuradas por el admin). La carpeta de destino la elige
  // el usuario (admin o gestor) AL MOMENTO DE GUARDAR mediante el Picker.
  if (driveConfig.clientId && driveConfig.apiKey) {
    return (
      <div className="rounded-lg bg-green-50 border border-green-200 p-3 flex items-start gap-2">
        <CheckCircle2 className="size-4 text-green-700 shrink-0 mt-0.5" />
        <div className="flex-1 text-xs">
          <p className="font-semibold text-green-900">Drive configurado</p>
          <p className="text-green-800">
            Al guardar, podrás elegir la carpeta de destino en Drive.
            {driveConfig.userEmail && (
              <> · Cuenta: {driveConfig.userEmail}</>
            )}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 flex items-start gap-2">
      <Info className="size-4 text-amber-700 shrink-0 mt-0.5" />
      <div className="flex-1 text-xs">
        <p className="font-semibold text-amber-900">
          Drive sin configurar
        </p>
        <p className="text-amber-800">
          Pide al <b>administrador</b> que configure Google Drive en la
          pestaña <b>Ajustes</b> (Client ID y API Key). Mientras tanto, no
          se podrán guardar PDFs en Drive.
        </p>
      </div>
    </div>
  );
}

// ============================================================
// Renderiza un campo según su tipo
// ============================================================
function FieldRenderer({
  field,
  value,
  onChange,
  companies,
  activities,
  templateName,
}: {
  field: TemplateField;
  value: string;
  onChange: (v: string) => void;
  companies: { id: string; name: string; logoDataUrl: string | null }[];
  activities: { id: string; name: string; color?: string }[];
  templateName?: string;
}) {
  const label = (
    <Label className="text-sm font-medium flex items-center gap-1">
      {field.label}
      {field.required && <span className="text-destructive">*</span>}
    </Label>
  );

  const content = () => {
    switch (field.type) {
      case "textarea":
        return (
          <Textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={field.placeholder}
            rows={3}
          />
        );
      case "number":
        return (
          <Input
            type="number"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={field.placeholder ?? "0"}
            inputMode="numeric"
          />
        );
      case "date":
        return (
          <Input
            type="date"
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        );
      case "month-year":
        // Usamos un input tipo "month" nativo de HTML, que muestra
        // un selector de mes y año (formato YYYY-MM).
        return (
          <Input
            type="month"
            value={value || ""}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Selecciona mes y año"
          />
        );
      case "time":
        return (
          <Input
            type="time"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            inputMode="numeric"
          />
        );
      case "email":
        return (
          <Input
            type="email"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={field.placeholder ?? "correo@ejemplo.com"}
            inputMode="email"
          />
        );
      case "tel":
        return (
          <Input
            type="tel"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={field.placeholder ?? "+57 …"}
            inputMode="tel"
          />
        );
      case "select":
        return (
          <Select value={value} onValueChange={onChange}>
            <SelectTrigger>
              <SelectValue placeholder="Selecciona…" />
            </SelectTrigger>
            <SelectContent>
              {field.options?.map((opt) => (
                <SelectItem key={opt} value={opt}>
                  {opt}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      case "company":
        return (
          <Select value={value} onValueChange={onChange}>
            <SelectTrigger>
              <SelectValue
                placeholder={
                  companies.length === 0
                    ? "No hay empresas registradas"
                    : "Selecciona una empresa…"
                }
              />
            </SelectTrigger>
            <SelectContent>
              {companies.map((c) => (
                <SelectItem key={c.id} value={c.name}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      case "activity":
        return (
          <Select value={value} onValueChange={onChange}>
            <SelectTrigger>
              <SelectValue
                placeholder={
                  activities.length === 0
                    ? "No hay actividades registradas"
                    : "Selecciona una actividad…"
                }
              />
            </SelectTrigger>
            <SelectContent>
              {activities.map((a) => (
                <SelectItem key={a.id} value={a.name}>
                  {a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      case "signature":
        return (
          <SignaturePad value={value} onChange={onChange} />
        );
      case "image":
        return (
          <ImageUploader value={value} onChange={onChange} />
        );
      case "image-gallery":
        return (
          <ImageGalleryUploader
            value={value}
            onChange={onChange}
            maxImages={field.maxImages ?? 4}
          />
        );
      case "notepad":
        return (
          <NotepadField
            field={field}
            value={value}
            onChange={onChange}
          />
        );
      case "rich-text":
        return (
          <RichTextField
            field={field}
            value={value}
            onChange={onChange}
          />
        );
      case "participants":
        return (
          <ParticipantsEditor
            columns={field.columns ?? []}
            value={value}
            onChange={onChange}
            required={field.required}
            columnSelects={field.participantColumnSelects}
          />
        );
      case "activities-table":
        return (
          <ActivitiesTableEditor
            value={value}
            onChange={onChange}
            defaultRows={field.defaultValue}
            templateName={templateName}
            monthDefault={
              /compromisos/i.test(field.label) ? "next" : "current"
            }
          />
        );
      case "topics-table":
        return (
          <TopicsTableEditor
            value={value}
            onChange={onChange}
            defaultRows={field.defaultValue}
            revisadoOptions={field.topicRevisadoOptions}
            hasDia={field.topicHasDia}
            multiDia={field.topicMultiDia}
            hasImages={field.topicHasImages}
          />
        );
      case "findings-table":
        return (
          <FindingsTableEditor
            value={value}
            onChange={onChange}
            defaultRows={field.defaultValue}
          />
        );
      case "epp-inspection-table":
        return (
          <EppInspectionTableEditor
            value={value}
            onChange={onChange}
            defaultRows={field.defaultValue}
            eppCategories={field.eppCategories}
          />
        );
      default:
        return (
          <Input
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={field.placeholder}
          />
        );
    }
  };

  return (
    <div className="space-y-1.5">
      {label}
      {content()}
    </div>
  );
}

// ============================================================
// Editor de tabla de participantes
// ============================================================
function ParticipantsEditor({
  columns,
  value,
  onChange,
  required,
  columnSelects,
}: {
  columns: string[];
  value: string;
  onChange: (v: string) => void;
  required: boolean;
  /**
   * Columnas que se diligencian con lista desplegable en lugar de texto
   * libre. La clave es el nombre de la columna. Ej: { "Asistió": ["SI","NO"] }.
   */
  columnSelects?: Record<string, string[]>;
}) {
  const rows = parseParticipantsValue(value);

  // Si las filas cargadas tienen columnas "N°" desactualizadas (por ejemplo
  // datos viejos o filas eliminadas), las normalizamos una sola vez para que
  // coincidan con su posición actual.
  useEffect(() => {
    const normalized = normalizeAutoNumberColumns(rows, columns);
    const asJson = JSON.stringify(normalized);
    if (asJson !== value) {
      onChange(asJson);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, columns]);

  function commit(newRows: Record<string, string>[]) {
    // Re-numera SIEMPRE las columnas tipo "N°" antes de guardar, así el
    // número de cada participante refleja su posición real en la lista.
    const normalized = normalizeAutoNumberColumns(newRows, columns);
    onChange(serializeParticipants(normalized));
  }

  function addRow() {
    const newRow: Record<string, string> = {};
    for (const col of columns) {
      // Las columnas "N°" las inicializa commit() con el número correcto;
      // el resto arranca vacía.
      newRow[col] = "";
    }
    commit([...rows, newRow]);
  }

  function removeRow(idx: number) {
    commit(rows.filter((_, i) => i !== idx));
  }

  function setCell(idx: number, col: string, cellValue: string) {
    // Las columnas "N°" no son editables: ignoramos cualquier intento
    // de modificarlas manualmente.
    if (isAutoNumberColumn(col)) return;
    const next = rows.map((r, i) =>
      i === idx ? { ...r, [col]: cellValue } : r
    );
    commit(next);
  }

  if (columns.length === 0) {
    return (
      <p className="text-xs text-amber-700 bg-amber-50 rounded px-2 py-2">
        Esta tabla de participantes no tiene columnas definidas. Edita la
        plantilla para agregarlas.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {rows.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Aún no hay participantes. Toca{" "}
          <b>&quot;Añadir participante&quot;</b> para agregar el primero.
        </p>
      )}

      {rows.map((row, idx) => (
        <div
          key={idx}
          className="rounded-md border border-[#C9D6E5] bg-white p-2 space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1">
              <Users className="size-3" />
              Participante {idx + 1}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-destructive"
              onClick={() => removeRow(idx)}
              aria-label={`Eliminar participante ${idx + 1}`}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
          <div className="space-y-1.5">
            {columns.map((col) => {
              const isSignature =
                /firma|rubrica|rúbrica|signature/i.test(col);
              const isNumberCol = isAutoNumberColumn(col);
              const selectOptions = columnSelects?.[col];
              const cellVal = row[col] ?? "";
              return (
                <div key={col} className="space-y-0.5">
                  <Label className="text-[11px] text-muted-foreground">
                    {col}
                    {isNumberCol && (
                      <span className="ml-1 text-[10px] font-normal text-muted-foreground/70">
                        (automático)
                      </span>
                    )}
                  </Label>
                  {isNumberCol ? (
                    <Input
                      value={String(idx + 1)}
                      readOnly
                      disabled
                      aria-readonly="true"
                      className="h-8 text-xs bg-muted/60 text-muted-foreground font-semibold cursor-not-allowed border-dashed"
                    />
                  ) : isSignature ? (
                    <SignaturePad
                      value={cellVal}
                      onChange={(v) => setCell(idx, col, v)}
                    />
                  ) : selectOptions && selectOptions.length > 0 ? (
                    <Select
                      value={cellVal}
                      onValueChange={(v) => setCell(idx, col, v)}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder={`Selecciona ${col}…`} />
                      </SelectTrigger>
                      <SelectContent>
                        {selectOptions.map((opt) => (
                          <SelectItem key={opt} value={opt}>
                            {opt}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      value={cellVal}
                      onChange={(e) => setCell(idx, col, e.target.value)}
                      placeholder={col}
                      className="h-8 text-xs"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="w-full h-9 border border-dashed border-[#7090D0] text-[#105090]"
        onClick={addRow}
      >
        <Plus className="size-4" />
        Añadir participante
      </Button>

      {required && rows.length === 0 && (
        <p className="text-xs text-destructive">
          Se requiere al menos un participante.
        </p>
      )}
    </div>
  );
}

/**
 * Carga una imagen que acompaña a una pregunta del cuestionario
 * (se muestra al lado derecho de la pregunta y queda igual en el PDF).
 * Se guarda en values[`${field.id}__img${qIdx}`] como data URL
 * (comprimida a JPEG máx. 600px para no inflar el envío).
 */
async function uploadQuestionImage(
  field: TemplateField,
  qIdx: number,
  setValue: (fieldId: string, value: string) => void
) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.onchange = () => {
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      toast.error("La imagen no debe superar 8 MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const raw = reader.result as string;
      const compressed = await convertToJpegDataUrl(raw, 600);
      setValue(`${field.id}__img${qIdx}`, compressed ?? raw);
      toast.success(`Imagen asociada a la pregunta ${qIdx + 1}`);
    };
    reader.onerror = () => toast.error("No se pudo leer la imagen");
    reader.readAsDataURL(file);
  };
  input.click();
}

// ============================================================
// Renderer del cuestionario (campo tipo "quiz")
// ============================================================
function QuizRenderer({
  field,
  values,
  setValue,
}: {
  field: TemplateField;
  values: Record<string, string>;
  setValue: (fieldId: string, value: string) => void;
}) {
  const questions = field.questions ?? [];
  if (questions.length === 0) {
    return (
      <div className="space-y-1.5">
        <Label className="text-sm font-medium">{field.label}</Label>
        <p className="text-xs text-amber-700 bg-amber-50 rounded px-2 py-2">
          Este cuestionario no tiene preguntas definidas. Edita la plantilla
          para agregarlas.
        </p>
      </div>
    );
  }

  const LETTERS = "abcdefghij";
  let answeredCount = 0;
  for (let i = 0; i < questions.length; i++) {
    if (values[`${field.id}__q${i}`] !== undefined && values[`${field.id}__q${i}`] !== "") {
      answeredCount++;
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-medium flex items-center gap-1.5">
          <Users className="size-4 text-[#105090]" />
          {field.label}
          {field.required && <span className="text-destructive">*</span>}
        </Label>
        <Badge variant="secondary" className="text-xs">
          {answeredCount}/{questions.length} respondidas
        </Badge>
      </div>
      <div className="space-y-2">
        {questions.map((q, qIdx) => {
          const answerKey = `${field.id}__q${qIdx}`;
          const imageKey = `${field.id}__img${qIdx}`;
          const currentAns = values[answerKey];
          const selectedIdx = currentAns !== undefined && currentAns !== "" && q.kind !== "short"
            ? parseInt(currentAns, 10)
            : -1;
          // Imagen que acompaña a la pregunta: la subida AL DILIGENCIAR
          // tiene prioridad sobre la precargada en la plantilla.
          const fillImage = values[imageKey];
          const shownImage =
            fillImage && fillImage.startsWith("data:image/")
              ? fillImage
              : q.image && q.image.startsWith("data:image/")
                ? q.image
                : "";
          // Validación en vivo de la respuesta corta contra las
          // respuestas válidas de la pregunta.
          const shortValid =
            q.kind === "short" && currentAns
              ? isShortAnswerAccepted(q, currentAns)
              : false;
          return (
            <div
              key={qIdx}
              className="rounded-md border border-[#C9D6E5] bg-white p-2.5"
            >
              <div className="flex items-start gap-2.5">
                {/* Columna principal: pregunta + opciones / respuesta corta */}
                <div className="flex-1 min-w-0 space-y-1.5">
                  <p className="text-sm font-medium flex items-start gap-1.5">
                    <span className="text-[#105090] font-bold shrink-0">
                      {qIdx + 1}.
                    </span>
                    <span className="flex-1">{q.prompt}</span>
                    {q.kind === "short" && (
                      <span className="text-[10px] font-normal text-muted-foreground bg-brand-gradient-soft px-1.5 py-0.5 rounded shrink-0">
                        Respuesta corta
                      </span>
                    )}
                    {q.kind === "yesno" && (
                      <span className="text-[10px] font-normal text-muted-foreground bg-amber-100 px-1.5 py-0.5 rounded shrink-0">
                        Sí / No
                      </span>
                    )}
                    {typeof q.valuation === "number" && q.valuation > 0 && (
                      <span className="text-[10px] font-normal text-muted-foreground bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded shrink-0">
                        {q.valuation} pts
                      </span>
                    )}
                  </p>
                  {q.kind === "short" ? (
                    // Pregunta de respuesta corta: input de texto + validación
                    // contra las respuestas válidas (sin tildes ni mayúsculas)
                    <div className="pl-5 space-y-1">
                      <textarea
                        value={currentAns ?? ""}
                        onChange={(e) => setValue(answerKey, e.target.value)}
                        placeholder="Escribe tu respuesta…"
                        rows={2}
                        className="w-full text-sm rounded-md border border-[#C9D6E5] bg-white px-2 py-1.5 focus:outline-none focus:border-[#105090] resize-y"
                      />
                      {(q.acceptedAnswers?.length ?? 0) > 0 && (
                        <div className="flex items-center gap-1 flex-wrap text-[11px]">
                          {shortValid ? (
                            <span className="text-green-700 font-medium flex items-center gap-1">
                              <CheckCircle2 className="size-3" />
                              Respuesta válida
                            </span>
                          ) : currentAns ? (
                            <span className="text-amber-700">
                              No coincide con las respuestas válidas
                            </span>
                          ) : (
                            <span className="text-muted-foreground">
                              Válidas: {q.acceptedAnswers!.join(", ")}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    // Pregunta de opción múltiple o Sí/No: botones de selección
                    <div className="space-y-1 pl-5">
                      {q.options.map((opt, optIdx) => {
                        const isSelected = selectedIdx === optIdx;
                        const optImg = q.optionImages?.[optIdx];
                        return (
                          <div key={optIdx} className="space-y-0.5">
                            <button
                              type="button"
                              onClick={() => setValue(answerKey, String(optIdx))}
                              className={`w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-md border text-sm transition-colors ${
                                isSelected
                                  ? "bg-[#105090] text-white border-[#105090]"
                                  : "bg-white text-foreground border-[#C9D6E5] hover:border-[#105090] hover:bg-brand-gradient-soft"
                              }`}
                            >
                              <span
                                className={`size-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                                  isSelected
                                    ? "bg-white text-[#105090]"
                                    : "bg-brand-gradient-soft text-[#105090]"
                                }`}
                              >
                                {q.kind === "yesno" ? (optIdx === 0 ? "✓" : "✗") : LETTERS[optIdx]}
                              </span>
                              <span className="flex-1">{opt}</span>
                            </button>
                            {/* Imagen de la opción (ej: fotos de EPP de la
                                pregunta 9), cargada desde el editor */}
                            {optImg && optImg.startsWith("data:image/") && (
                              <img
                                src={optImg}
                                alt={`Imagen de la opción ${LETTERS[optIdx] ?? optIdx + 1}`}
                                className="ml-8 rounded border border-[#C9D6E5] max-h-24 max-w-[180px] object-contain bg-gray-50"
                                loading="lazy"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                {/* Columna derecha: imagen que acompaña a la pregunta.
                    Queda al lado derecho de la pregunta también en el PDF. */}
                <div className="w-[128px] shrink-0 flex flex-col items-stretch gap-1">
                  {shownImage && (
                    <img
                      src={shownImage}
                      alt={`Imagen de la pregunta ${qIdx + 1}`}
                      className="rounded border border-[#C9D6E5] w-full max-h-32 object-contain bg-gray-50"
                      loading="lazy"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => uploadQuestionImage(field, qIdx, setValue)}
                    className="text-[11px] text-[#105090] border border-[#C9D6E5] rounded px-1.5 py-1 hover:bg-brand-gradient-soft flex items-center justify-center gap-1"
                    title="Cargar una imagen que acompaña a esta pregunta (queda a la derecha en el PDF)"
                  >
                    <ImageIcon className="size-3" />
                    {fillImage ? "Cambiar imagen" : "Cargar imagen"}
                  </button>
                  {fillImage && fillImage.startsWith("data:image/") && (
                    <button
                      type="button"
                      onClick={() => setValue(imageKey, "")}
                      className="text-[11px] text-destructive border border-[#C9D6E5] rounded px-1.5 py-1 hover:bg-red-50 flex items-center justify-center gap-1"
                    >
                      <X className="size-3" />
                      Quitar
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================
// Campo "Calificación" (read-only, auto-calculado)
// ============================================================
function CalificacionField({
  field,
  value,
}: {
  field: TemplateField;
  value: string;
}) {
  // Extraer el porcentaje del valor (formato "75% (3/4)") si existe
  const percentMatch = value.match(/^(\d+)%/);
  const percent = percentMatch ? parseInt(percentMatch[1], 10) : 0;
  const hasValue = value.trim().length > 0;

  return (
    <div className="space-y-1.5">
      <Label className="text-sm font-medium flex items-center gap-1">
        {field.label}
        <Badge
          variant="secondary"
          className="text-[10px] bg-blue-50 text-blue-700 border border-blue-200 ml-1"
        >
          Automático
        </Badge>
      </Label>
      <div
        className={`rounded-md border-2 p-3 ${
          hasValue
            ? percent >= 70
              ? "border-green-300 bg-green-50"
              : percent >= 50
              ? "border-amber-300 bg-amber-50"
              : "border-red-300 bg-red-50"
            : "border-[#C9D6E5] bg-muted/30"
        }`}
      >
        {hasValue ? (
          <div className="flex items-center justify-between">
            <div>
              <p className="text-2xl font-bold text-brand-ink">
                {percent}%
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {value.replace(/^\d+%\s*/, "")}
              </p>
            </div>
            <div className="text-right">
              {percent >= 70 ? (
                <CheckCircle2 className="size-8 text-green-600" />
              ) : (
                <p className="text-xs font-medium text-muted-foreground">
                  {percent >= 50 ? "En recuperación" : "Reprobado"}
                </p>
              )}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground text-center">
            Responde las preguntas del cuestionario para ver tu calificación
          </p>
        )}
      </div>
      <Input type="hidden" value={value} readOnly />
    </div>
  );
}

// ============================================================
// Campo tipo "notepad" — texto pre-rellenado editable en modal
// ============================================================
// Muestra el texto del documento (defaultValue) en un área de solo
// lectura, con un botón "Editar" que abre un modal tipo bloc de
// notas para editar el contenido.
function NotepadField({
  field,
  value,
  onChange,
}: {
  field: TemplateField;
  value: string;
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Sincroniza el draft cuando se abre el modal
  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  const handleSave = () => {
    onChange(draft);
    setOpen(false);
    toast.success("Texto actualizado");
  };

  const handleCancel = () => {
    setDraft(value);
    setOpen(false);
  };

  // Aplica negrita al texto seleccionado (o inserta un ejemplo) usando
  // el marcado **texto**, que el PDF del documento renderiza en negrita.
  const wrapBold = () => {
    const ta = textareaRef.current;
    const { selectionStart, selectionEnd } = ta ?? { selectionStart: draft.length, selectionEnd: draft.length };
    const selected = draft.slice(selectionStart, selectionEnd);
    const alreadyBold = selected.length > 4 && selected.startsWith("**") && selected.endsWith("**");
    const inner = alreadyBold ? selected.slice(2, -2) : selected || "texto en negrita";
    const replacement = alreadyBold ? inner : `**${inner}**`;
    setDraft(draft.slice(0, selectionStart) + replacement + draft.slice(selectionEnd));
    requestAnimationFrame(() => {
      if (!ta) return;
      ta.focus();
      const start = selectionStart + (alreadyBold ? 0 : 2);
      ta.setSelectionRange(start, start + inner.length);
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
      e.preventDefault();
      wrapBold();
    }
  };

  // Si no hay valor todavía, usar defaultValue (texto del DOCX)
  const displayText = value || field.defaultValue || "";

  // Previsualización con el marcado **negrita** ya renderizado.
  const previewHtml = displayText
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
    .map((line) => {
      const esc = line
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
      const bold = esc.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      return `<p style="margin:2px 0">${bold}</p>`;
    })
    .join("");

  return (
    <div className="space-y-2">
      {/* Vista previa del texto (solo lectura) */}
      <div className="rounded-md border border-[#C9D6E5] bg-gray-50/60 p-2.5 max-h-48 overflow-y-auto">
        {displayText ? (
          <div
            className="text-xs whitespace-pre-wrap font-sans text-foreground/90 [&_strong]:font-bold"
            dangerouslySetInnerHTML={{ __html: previewHtml }}
          />
        ) : (
          <p className="text-xs text-muted-foreground italic">
            Sin contenido. Pulsa &quot;Editar&quot; para añadir texto.
          </p>
        )}
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-8 text-xs"
        onClick={() => setOpen(true)}
      >
        <Edit3 className="size-3.5" />
        Editar texto
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Edit3 className="size-4 text-[#105090]" />
              {field.label}
            </DialogTitle>
            <DialogDescription>
              Edita el contenido del bloque de notas. Usa saltos de línea para
              separar párrafos o puntos. Selecciona texto y pulsa
              &quot;Negrita&quot; (o Ctrl+B) para resaltarlo en el documento.
              Los cambios se aplican al cerrar.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 flex-1 min-h-0 overflow-hidden">
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 w-8 p-0 font-bold"
                title="Negrita (Ctrl+B) — selecciona el texto a resaltar"
                onClick={wrapBold}
              >
                <Bold className="size-3.5" />
              </Button>
              <span className="text-xs text-muted-foreground">
                Marcado: <code>**texto**</code> se muestra en negrita en el PDF.
              </span>
            </div>
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
              className="w-full h-[52vh] min-h-[260px] rounded-md border border-[#C9D6E5] bg-white p-3 text-sm font-mono leading-relaxed focus:outline-none focus:border-[#105090] resize-none"
              placeholder="Escribe aquí el contenido…"
            />
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={handleCancel}>
              Cancelar
            </Button>
            <Button type="button" onClick={handleSave}>
              Guardar cambios
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ============================================================
// Campo tipo "rich-text" — texto con formato (negrita, color, etc.)
// ============================================================
function RichTextField({
  field,
  value,
  onChange,
}: {
  field: TemplateField;
  value: string;
  onChange: (v: string) => void;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  // HTML inicial (usar value o defaultValue del campo)
  const initialHtml = value || field.defaultValue || "";

  const exec = (command: string, val?: string) => {
    document.execCommand(command, false, val);
    if (editorRef.current) {
      onChange(editorRef.current.innerHTML);
    }
  };

  return (
    <div className="space-y-2">
      {/* Vista previa */}
      <div
        className="rounded-md border border-[#C9D6E5] bg-gray-50/60 p-2.5 max-h-48 overflow-y-auto text-xs"
        dangerouslySetInnerHTML={{ __html: initialHtml }}
      />
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-8 text-xs"
        onClick={() => setOpen(true)}
      >
        <Edit3 className="size-3.5" />
        Editar texto con formato
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Edit3 className="size-4 text-[#105090]" />
              {field.label}
            </DialogTitle>
            <DialogDescription>
              Edita el contenido con formato. Usa la barra de herramientas para negrita, color, etc.
            </DialogDescription>
          </DialogHeader>
          {/* Barra de herramientas */}
          <div className="flex flex-wrap gap-1 p-2 border-b border-[#C9D6E5] bg-gray-50 rounded-t-md">
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs font-bold" onClick={() => exec("bold")}>
              <Bold className="size-3.5" />N
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs italic" onClick={() => exec("italic")}>
              <Italic className="size-3.5" />I
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs underline" onClick={() => exec("underline")}>
              <Underline className="size-3.5" />S
            </Button>
            <div className="w-px h-6 bg-[#C9D6E5] mx-1" />
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => exec("justifyLeft")}>
              <AlignLeft className="size-3.5" />
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => exec("justifyCenter")}>
              <AlignCenter className="size-3.5" />
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => exec("justifyRight")}>
              <AlignRight className="size-3.5" />
            </Button>
            <div className="w-px h-6 bg-[#C9D6E5] mx-1" />
            <input
              type="color"
              className="h-7 w-8 rounded border border-[#C9D6E5] cursor-pointer"
              onChange={(e) => exec("foreColor", e.target.value)}
              title="Color de texto"
            />
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => exec("insertUnorderedList")}>
              Lista
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => exec("insertOrderedList")}>
              N°
            </Button>
            <div className="w-px h-6 bg-[#C9D6E5] mx-1" />
            <select
              className="h-7 text-xs rounded border border-[#C9D6E5] px-1"
              onChange={(e) => exec("fontSize", e.target.value)}
              defaultValue=""
            >
              <option value="" disabled>Tamaño</option>
              <option value="2">Pequeño</option>
              <option value="3">Normal</option>
              <option value="5">Grande</option>
              <option value="7">Muy grande</option>
            </select>
          </div>
          {/* Editor contentEditable */}
          <div className="flex-1 min-h-0 overflow-hidden">
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              className="w-full h-[50vh] min-h-[280px] rounded-md border border-[#C9D6E5] bg-white p-3 text-sm leading-relaxed focus:outline-none focus:border-[#105090] overflow-y-auto"
              dangerouslySetInnerHTML={{ __html: initialHtml }}
              onInput={(e) => onChange((e.target as HTMLDivElement).innerHTML)}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cerrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ============================================================
// Campo tipo "image-gallery" — múltiples fotos (hasta N)
// ============================================================
// Permite al usuario subir varias imágenes (por defecto 4). Se guardan
// como un JSON array de data URLs en el valor del campo.
function ImageGalleryUploader({
  value,
  onChange,
  maxImages = 4,
}: {
  value: string;
  onChange: (v: string) => void;
  maxImages?: number;
}) {
  // El valor se serializa como JSON array de data URLs.
  const images: string[] = useMemo(() => {
    if (!value) return [];
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed.filter((v) => typeof v === "string" && v.startsWith("data:image/"));
      }
    } catch {
      /* noop */
    }
    // Si el valor no es JSON, probar si es una sola data URL
    if (value.startsWith("data:image/")) return [value];
    return [];
  }, [value]);

  function serialize(list: string[]) {
    onChange(list.length > 0 ? JSON.stringify(list) : "");
  }

  function handleAdd() {
    if (images.length >= maxImages) {
      toast.info(`Ya alcanzaste el máximo de ${maxImages} fotos`);
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        toast.error("La imagen no debe superar 5 MB");
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const next = [...images, reader.result as string];
        serialize(next);
        toast.success(`Foto ${next.length} de ${maxImages} añadida`);
      };
      reader.onerror = () => toast.error("No se pudo leer la imagen");
      reader.readAsDataURL(file);
    };
    input.click();
  }

  function handleRemove(idx: number) {
    const next = images.filter((_, i) => i !== idx);
    serialize(next);
    toast.success("Foto eliminada");
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {Array.from({ length: maxImages }).map((_, i) => {
          const img = images[i];
          if (img) {
            return (
              <div
                key={i}
                className="relative aspect-square rounded-md border border-[#C9D6E5] bg-gray-50 overflow-hidden group"
              >
                <img
                  src={img}
                  alt={`Foto ${i + 1}`}
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
                <button
                  type="button"
                  onClick={() => handleRemove(i)}
                  className="absolute top-1 right-1 size-6 rounded-full bg-white/90 hover:bg-white text-destructive border border-[#C9D6E5] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                  aria-label={`Eliminar foto ${i + 1}`}
                  title="Eliminar foto"
                >
                  <X className="size-3.5" />
                </button>
                <span className="absolute bottom-1 left-1 text-[10px] font-medium bg-white/80 px-1.5 py-0.5 rounded">
                  Foto {i + 1}
                </span>
              </div>
            );
          }
          // Slot vacío: si es el siguiente a la última foto, mostrar botón
          // para añadir; si no, mostrar placeholder.
          if (i === images.length) {
            return (
              <button
                key={i}
                type="button"
                onClick={handleAdd}
                className="aspect-square rounded-md border-2 border-dashed border-[#7090D0] bg-brand-gradient-soft/30 hover:bg-brand-gradient-soft flex flex-col items-center justify-center gap-1 text-[#105090] transition-colors"
                aria-label="Añadir foto"
              >
                <ImageIcon className="size-5" />
                <span className="text-[10px] font-medium">Añadir foto</span>
                <span className="text-[10px] text-muted-foreground">
                  {i + 1} / {maxImages}
                </span>
              </button>
            );
          }
          // Slot vacío y bloqueado (no se puede añadir hasta llenar el anterior)
          return (
            <div
              key={i}
              className="aspect-square rounded-md border border-dashed border-[#C9D6E5] bg-gray-50/50 flex flex-col items-center justify-center gap-1 text-muted-foreground/50"
            >
              <ImageIcon className="size-5" />
              <span className="text-[10px]">{i + 1} / {maxImages}</span>
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {images.length} de {maxImages} fotos subidas
        </span>
        {images.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 text-destructive"
            onClick={() => {
              serialize([]);
              toast.success("Galería vaciada");
            }}
          >
            <Trash2 className="size-3" />
            Vaciar galería
          </Button>
        )}
      </div>
    </div>
  );
}

// ============================================================
// Tabla de actividades (campo tipo "activities-table")
// ============================================================
// Tabla con columnas: Actividad (select con opciones predefinidas),
// Responsable (texto), Mes de ejecución (mes/año), Estado (Abierta/Cerrada).
// Permite agregar/quitar filas. El valor se serializa como JSON.
type ActivityRow = {
  actividad: string;
  responsable: string;
  mesEjecucion: string; // YYYY-MM
  estado: string; // "Abierta" | "Cerrada"
};

// Actividades por defecto para CCL y COPASST. El componente determina
// cuáles usar dinámicamente a partir de las actividades que ya están
// en las filas pre-rellenadas (defaultValue del campo).
const CCL_ACTIVITIES = [
  "Próxima reunión del CCL",
  "Seguimiento a la vigencia de los integrantes del CCL",
  "Capacitación al CCL",
  "Seguimiento a los casos de acoso laboral",
  "Proponer acciones preventivas",
];
const COPASST_ACTIVITIES = [
  "Próxima reunión del COPASST",
  "Seguimiento a la vigencia de los integrantes del Comité",
  "Capacitación al COPASST",
  "Registro de indicadores 0312 – Vigencia 2026",
  "Seguimiento a las acciones preventivas",
];
const VIGIA_ACTIVITIES = [
  "Próxima reunión del VIGÍA SST",
  "Seguimiento a la vigencia de los integrantes del Comité",
  "Capacitación al VIGÍA SST",
  "Registro de indicadores 0312 – Vigencia 2026",
  "Seguimiento a las acciones preventivas",
];

// Detecta si un nombre/etiqueta corresponde a VIGÍA SST.
function isVigiaSstName(s: string): boolean {
  return /vig[ií]a\s+sst/i.test(s) || /vigia\s+de\s+seguridad/i.test(s) || /\bvigia\b/i.test(s);
}
// Detecta si un nombre/etiqueta corresponde a COPASST.
function isCopasstName(s: string): boolean {
  return /copasst/i.test(s) || /comite\s+paritario/i.test(s);
}

function ActivitiesTableEditor({
  value,
  onChange,
  defaultRows,
  templateName,
  monthDefault = "current",
}: {
  value: string;
  onChange: (v: string) => void;
  defaultRows?: string;
  templateName?: string;
  /**
   * Mes de ejecución por defecto para las filas sin mes:
   *  - "current": mes y año actuales (Tabla de actividades).
   *  - "next": mes siguiente al actual (Compromisos próxima reunión).
   * Se calcula dinámicamente al inicializar el formulario.
   */
  monthDefault?: "current" | "next";
}) {
  const defaultMes =
    monthDefault === "next" ? getNextMonthValue() : getCurrentMonthValue();
  // Parsear el valor actual; si está vacío, usar defaultRows; si no, []
  // Validación estricta: cada item debe tener actividad/responsable/
  // mesEjecucion/estado como strings.
  const rows: ActivityRow[] = useMemo(() => {
    const parseSafe = (src: string): ActivityRow[] => {
      if (!src) return [];
      try {
        const parsed = JSON.parse(src);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
          (item) =>
            item &&
            typeof item === "object" &&
            !Array.isArray(item) &&
            typeof (item as any).actividad === "string" &&
            typeof (item as any).responsable === "string" &&
            typeof (item as any).mesEjecucion === "string" &&
            typeof (item as any).estado === "string"
        ) as ActivityRow[];
      } catch {
        /* noop */
      }
      return [];
    };
    const fromValue = parseSafe(value);
    if (fromValue.length > 0) return fromValue;
    return parseSafe(defaultRows ?? "");
  }, [value, defaultRows]);

  // Determinar qué lista de actividades usar en el dropdown.
  // Prioridad de detección:
  //   1. Nombre de la plantilla (VIGÍA SST > COPASST > CCL)
  //   2. Contenido de las filas (VIGÍA SST > COPASST > CCL)
  // Esto permite que aunque el template tuviera actividades CCL
  // pre-cargadas (por un parser anterior), se detecten y reemplacen
  // correctamente cuando la plantilla es VIGÍA SST.
  const detectedType = useMemo<"vigia" | "copasst" | "ccl">(() => {
    if (templateName && isVigiaSstName(templateName)) return "vigia";
    if (templateName && isCopasstName(templateName)) return "copasst";
    const allText = rows.map((r) => r.actividad).join(" ");
    if (isVigiaSstName(allText)) return "vigia";
    if (isCopasstName(allText)) return "copasst";
    return "ccl";
  }, [templateName, rows]);

  const availableActivities =
    detectedType === "vigia"
      ? VIGIA_ACTIVITIES
      : detectedType === "copasst"
      ? COPASST_ACTIVITIES
      : CCL_ACTIVITIES;

  // Si el valor está vacío pero hay defaultRows, inicializar el valor
  // una sola vez. ADEMÁS, si la plantilla es VIGÍA SST pero las filas
  // contienen actividades de CCL/COPASST (template anteriormente parseado
  // sin detección VIGÍA), reemplazar por las actividades VIGÍA correctas.
  useEffect(() => {
    // Caso A: sin valor → usar defaultRows tal cual, pero prellenando el
    // mes de ejecución vacío con el mes por defecto (mes actual para la
    // Tabla de actividades, mes siguiente para Compromisos próxima reunión).
    if (!value && defaultRows && rows.length > 0) {
      const withMes = rows.map((r) => ({
        ...r,
        mesEjecucion: r.mesEjecucion || defaultMes,
      }));
      onChange(JSON.stringify(withMes));
      return;
    }
    // Caso B: VIGÍA SST detectado pero filas actuales son CCL/COPASST
    // → migrar a actividades VIGÍA (preservando responsable/mes/estado).
    if (detectedType === "vigia" && rows.length > 0) {
      const needsMigration = rows.some((r) => {
        const a = r.actividad.toLowerCase();
        return (
          a.includes("ccl") ||
          a.includes("copasst") ||
          a.includes("comite paritario")
        );
      });
      if (needsMigration) {
        const migrated = rows.map((r, idx) => ({
          ...r,
          actividad: VIGIA_ACTIVITIES[idx % VIGIA_ACTIVITIES.length],
        }));
        onChange(JSON.stringify(migrated));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function commit(newRows: ActivityRow[]) {
    onChange(newRows.length > 0 ? JSON.stringify(newRows) : "");
  }

  function updateRow(idx: number, patch: Partial<ActivityRow>) {
    const next = rows.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    commit(next);
  }

  function addRow() {
    commit([
      ...rows,
      {
        actividad: availableActivities[0],
        responsable: "",
        mesEjecucion: defaultMes,
        estado: "Abierta",
      },
    ]);
  }

  function removeRow(idx: number) {
    commit(rows.filter((_, i) => i !== idx));
  }

  return (
    <div className="space-y-2">
      {rows.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Aún no hay actividades. Toca <b>&quot;Añadir actividad&quot;</b> para agregar la primera.
        </p>
      )}
      {rows.map((row, idx) => (
        <div
          key={idx}
          className="rounded-md border border-[#C9D6E5] bg-white p-2 space-y-1.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1">
              <ClipboardList className="size-3" />
              Actividad {idx + 1}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-destructive"
              onClick={() => removeRow(idx)}
              aria-label={`Eliminar actividad ${idx + 1}`}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
          {/* Fila 1: Actividad (select) */}
          <div className="space-y-0.5">
            <Label className="text-[11px] text-muted-foreground">Actividad</Label>
            <Select
              value={row.actividad}
              onValueChange={(v) => updateRow(idx, { actividad: v })}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="Selecciona la actividad…" />
              </SelectTrigger>
              <SelectContent>
                {availableActivities.map((a) => (
                  <SelectItem key={a} value={a}>
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {/* Fila 2: Responsable (texto) */}
          <div className="space-y-0.5">
            <Label className="text-[11px] text-muted-foreground">Responsable</Label>
            <Input
              value={row.responsable}
              onChange={(e) => updateRow(idx, { responsable: e.target.value })}
              placeholder="Nombre del responsable"
              className="h-8 text-xs"
            />
          </div>
          {/* Fila 3: Mes de ejecución + Estado (en grid) */}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-0.5">
              <Label className="text-[11px] text-muted-foreground">Mes de ejecución</Label>
              <Input
                type="month"
                value={row.mesEjecucion}
                onChange={(e) => updateRow(idx, { mesEjecucion: e.target.value })}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-0.5">
              <Label className="text-[11px] text-muted-foreground">Estado</Label>
              <Select
                value={row.estado}
                onValueChange={(v) => updateRow(idx, { estado: v })}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="Estado…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Abierta">Abierta</SelectItem>
                  <SelectItem value="Cerrada">Cerrada</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="w-full h-8 border border-dashed border-[#7090D0] text-[#105090]"
        onClick={addRow}
      >
        <Plus className="size-3.5" />
        Añadir actividad
      </Button>
    </div>
  );
}

// ============================================================
// Tabla de temas a tratar (campo tipo "topics-table")
// ============================================================
// Estructura jerárquica: Tema → Aspectos → (Revisado + Día + Observaciones).
// Cada aspecto tiene: revisado (Sí/No/N/A/E/S/...), día (Lun-Sáb, opcional)
// y observaciones (texto libre).
type TopicAspect = {
  aspecto: string;
  revisado: string;
  dia: string;
  observaciones: string;
  imagen?: string; // data URL de imagen (para herramientas)
};
type Topic = {
  tema: string;
  aspectos: TopicAspect[];
};

function TopicsTableEditor({
  value,
  onChange,
  defaultRows,
  revisadoOptions,
  hasDia,
  multiDia,
  hasImages,
}: {
  value: string;
  onChange: (v: string) => void;
  defaultRows?: string;
  /** Opciones del select "Revisado". Default: ["Sí", "No"]. */
  revisadoOptions?: string[];
  /** Si true, muestra el select "Día" (Lunes-Sábado) por cada aspecto. */
  hasDia?: boolean;
  /** Si true, muestra checkboxes para selección múltiple de días. */
  multiDia?: boolean;
  /** Si true, muestra imagen por aspecto con botón para cambiarla. */
  hasImages?: boolean;
}) {
  const topics: Topic[] = useMemo(() => {
    const src = value || defaultRows;
    if (!src) return [];
    try {
      const parsed = JSON.parse(src);
      if (Array.isArray(parsed)) {
        // Filtrar elementos que no tienen `aspectos` (pueden ser datos
        // de activities-table que se colaron por error) y normalizar
        // para asegurar que cada topic tenga `aspectos` como array.
        return parsed
          .filter(
            (item) =>
              item &&
              typeof item === "object" &&
              !Array.isArray(item) &&
              typeof (item as any).tema === "string" &&
              Array.isArray((item as any).aspectos)
          )
          .map((item: any) => ({
            tema: String(item.tema ?? ""),
            aspectos: Array.isArray(item.aspectos)
              ? item.aspectos.filter((a: any) => a && typeof a === "object").map((a: any) => ({
                  aspecto: String(a.aspecto ?? ""),
                  revisado: String(a.revisado ?? ""),
                  dia: String(a.dia ?? ""),
                  observaciones: String(a.observaciones ?? ""),
                  imagen: typeof a.imagen === "string" ? a.imagen : undefined,
                }))
              : [],
          })) as Topic[];
      }
    } catch {
      /* noop */
    }
    return [];
  }, [value, defaultRows]);

  // Opciones por defecto para "Revisado" si no se pasan personalizadas.
  const effectiveRevisadoOptions = revisadoOptions ?? ["Sí", "No"];
  const diasSemana = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

  // Si el valor está vacío pero hay defaultRows, inicializar el valor
  // una sola vez.
  useEffect(() => {
    if (!value && defaultRows && topics.length > 0) {
      onChange(JSON.stringify(topics));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function commit(newTopics: Topic[]) {
    onChange(newTopics.length > 0 ? JSON.stringify(newTopics) : "");
  }

  function updateAspect(topicIdx: number, aspectIdx: number, patch: Partial<TopicAspect>) {
    const next = topics.map((t, i) => {
      if (i !== topicIdx) return t;
      return {
        ...t,
        aspectos: t.aspectos.map((a, j) => (j === aspectIdx ? { ...a, ...patch } : a)),
      };
    });
    commit(next);
  }

  function addAspect(topicIdx: number) {
    const next = topics.map((t, i) =>
      i === topicIdx
        ? { ...t, aspectos: [...t.aspectos, { aspecto: "", revisado: "", dia: "", observaciones: "" }] }
        : t
    );
    commit(next);
  }

  function removeAspect(topicIdx: number, aspectIdx: number) {
    const next = topics.map((t, i) =>
      i === topicIdx
        ? { ...t, aspectos: t.aspectos.filter((_, j) => j !== aspectIdx) }
        : t
    );
    commit(next);
  }

  function addTopic() {
    commit([...topics, { tema: "", aspectos: [{ aspecto: "", revisado: "", dia: "", observaciones: "" }] }]);
  }

  function removeTopic(topicIdx: number) {
    commit(topics.filter((_, i) => i !== topicIdx));
  }

  function updateTopicName(topicIdx: number, name: string) {
    const next = topics.map((t, i) => (i === topicIdx ? { ...t, tema: name } : t));
    commit(next);
  }

  return (
    <div className="space-y-3">
      {topics.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Aún no hay temas. Toca <b>&quot;Añadir tema&quot;</b> para agregar el primero.
        </p>
      )}

      {topics.map((topic, tIdx) => (
        <div
          key={tIdx}
          className="rounded-md border border-[#105090]/30 bg-brand-gradient-soft/20 overflow-hidden"
        >
          {/* Cabecera del tema */}
          <div className="bg-[#105090]/10 px-3 py-2 flex items-center gap-2">
            <span className="text-[11px] font-semibold text-[#105090] uppercase tracking-wide shrink-0">
              Tema {tIdx + 1}
            </span>
            <Input
              value={topic.tema}
              onChange={(e) => updateTopicName(tIdx, e.target.value)}
              placeholder="Nombre del tema…"
              className="h-7 text-sm font-semibold border-transparent bg-white/70 flex-1"
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-destructive shrink-0"
              onClick={() => removeTopic(tIdx)}
              aria-label={`Eliminar tema ${tIdx + 1}`}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>

          {/* Aspectos del tema */}
          <div className="p-2 space-y-2">
            {topic.aspectos.length === 0 && (
              <p className="text-xs text-muted-foreground italic">
                Sin aspectos. Toca &quot;Añadir aspecto&quot; para agregar uno.
              </p>
            )}
            {topic.aspectos.map((aspect, aIdx) => (
              <div
                key={aIdx}
                className="rounded-md border border-[#C9D6E5] bg-white p-2 space-y-1.5"
              >
                <div className="flex items-start gap-2">
                  <span className="text-[10px] font-semibold text-muted-foreground/70 mt-2 shrink-0">
                    {aIdx + 1}.
                  </span>
                  <Textarea
                    value={aspect.aspecto}
                    onChange={(e) => updateAspect(tIdx, aIdx, { aspecto: e.target.value })}
                    placeholder="Aspecto a revisar…"
                    rows={2}
                    className="text-xs flex-1 resize-y"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-1.5 text-destructive shrink-0"
                    onClick={() => removeAspect(tIdx, aIdx)}
                    aria-label={`Eliminar aspecto ${aIdx + 1}`}
                  >
                    <X className="size-3" />
                  </Button>
                </div>
                {/* Imagen de la herramienta (si hasImages) */}
                {hasImages && (
                  <div className="flex items-center gap-2 pl-4 mb-1">
                    {aspect.imagen ? (
                      <img
                        src={aspect.imagen}
                        alt={aspect.aspecto}
                        className="w-16 h-16 object-contain rounded border border-[#C9D6E5]"
                      />
                    ) : (
                      <div className="w-16 h-16 flex items-center justify-center rounded border border-dashed border-[#C9D6E5] text-[10px] text-muted-foreground text-center">
                        Sin imagen
                      </div>
                    )}
                    <label className="cursor-pointer text-[11px] text-[#105090] hover:underline">
                      Cambiar imagen
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = () => {
                            updateAspect(tIdx, aIdx, { imagen: reader.result as string });
                          };
                          reader.readAsDataURL(file);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                )}
                {/* Revisado + Día + Observaciones */}
                <div className={`grid gap-2 pl-4 ${(hasDia || multiDia) ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 sm:grid-cols-2"}`}>
                  <div className="space-y-0.5">
                    <Label className="text-[11px] text-muted-foreground">Revisado</Label>
                    <Select
                      value={aspect.revisado}
                      onValueChange={(v) => updateAspect(tIdx, aIdx, { revisado: v })}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Selecciona…" />
                      </SelectTrigger>
                      <SelectContent>
                        {effectiveRevisadoOptions.map((opt) => (
                          <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-0.5">
                    <Label className="text-[11px] text-muted-foreground">Observaciones</Label>
                    <Input
                      value={aspect.observaciones}
                      onChange={(e) => updateAspect(tIdx, aIdx, { observaciones: e.target.value })}
                      placeholder="Observaciones…"
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
                {/* Multi-día: checkboxes para Lunes-Sábado */}
                {multiDia && (
                  <div className="pl-4 mt-1">
                    <Label className="text-[11px] text-muted-foreground">Días de inspección</Label>
                    <div className="flex flex-wrap gap-2 mt-1">
                      {diasSemana.map((d) => {
                        const selectedDays = aspect.dia ? aspect.dia.split(", ").filter(s => s.trim()) : [];
                        const isChecked = selectedDays.includes(d);
                        return (
                          <label key={d} className="flex items-center gap-1 text-[11px] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                let days = aspect.dia ? aspect.dia.split(", ").filter(s => s.trim()) : [];
                                if (e.target.checked) {
                                  if (!days.includes(d)) days.push(d);
                                } else {
                                  days = days.filter(x => x !== d);
                                }
                                // Maintain order Lunes-Sábado
                                days = diasSemana.filter(ds => days.includes(ds));
                                updateAspect(tIdx, aIdx, { dia: days.join(", ") });
                              }}
                              className="size-3"
                            />
                            {d.slice(0, 3)}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
                {/* Single día: select normal */}
                {hasDia && !multiDia && (
                  <div className="pl-4 mt-1">
                    <div className="space-y-0.5">
                      <Label className="text-[11px] text-muted-foreground">Día</Label>
                      <Select
                        value={aspect.dia}
                        onValueChange={(v) => updateAspect(tIdx, aIdx, { dia: v })}
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue placeholder="Día…" />
                        </SelectTrigger>
                        <SelectContent>
                          {diasSemana.map((d) => (
                            <SelectItem key={d} value={d}>{d}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
              </div>
            ))}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs text-[#105090]"
              onClick={() => addAspect(tIdx)}
            >
              <Plus className="size-3" />
              Añadir aspecto
            </Button>
          </div>
        </div>
      ))}

      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="w-full h-8 border border-dashed border-[#7090D0] text-[#105090]"
        onClick={addTopic}
      >
        <Plus className="size-3.5" />
        Añadir tema
      </Button>
    </div>
  );
}

// ============================================================
// Tabla de hallazgos (campo tipo "findings-table")
// ============================================================
// Estructura: filas con FECHA (date), HALLAZGO (textarea),
// ACCIÓN CORRECTIVA/PREVENTIVA (textarea), RESPONSABLE (text),
// FECHA NUEVA REVISIÓN (date).
type FindingRow = {
  fecha: string; // YYYY-MM-DD
  hallazgo: string;
  accionCorrectiva: string;
  responsable: string;
  fechaNuevaRevision: string; // YYYY-MM-DD
};

function FindingsTableEditor({
  value,
  onChange,
  defaultRows,
}: {
  value: string;
  onChange: (v: string) => void;
  defaultRows?: string;
}) {
  const rows: FindingRow[] = useMemo(() => {
    const parseSafe = (src: string): FindingRow[] => {
      if (!src) return [];
      try {
        const parsed = JSON.parse(src);
        if (!Array.isArray(parsed)) return [];
        return parsed
          .filter(
            (item) =>
              item &&
              typeof item === "object" &&
              !Array.isArray(item)
          )
          .map((item: any) => ({
            fecha: String(item.fecha ?? ""),
            hallazgo: String(item.hallazgo ?? ""),
            accionCorrectiva: String(item.accionCorrectiva ?? ""),
            responsable: String(item.responsable ?? ""),
            fechaNuevaRevision: String(item.fechaNuevaRevision ?? ""),
          })) as FindingRow[];
      } catch {
        /* noop */
      }
      return [];
    };
    const fromValue = parseSafe(value);
    if (fromValue.length > 0) return fromValue;
    return parseSafe(defaultRows ?? "");
  }, [value, defaultRows]);

  // Si el valor está vacío pero hay defaultRows, inicializar el valor
  // una sola vez.
  useEffect(() => {
    if (!value && defaultRows && rows.length > 0) {
      onChange(JSON.stringify(rows));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function commit(newRows: FindingRow[]) {
    onChange(newRows.length > 0 ? JSON.stringify(newRows) : "");
  }

  function updateRow(idx: number, patch: Partial<FindingRow>) {
    const next = rows.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    commit(next);
  }

  function addRow() {
    commit([
      ...rows,
      { fecha: "", hallazgo: "", accionCorrectiva: "", responsable: "", fechaNuevaRevision: "" },
    ]);
  }

  function removeRow(idx: number) {
    commit(rows.filter((_, i) => i !== idx));
  }

  return (
    <div className="space-y-2">
      {rows.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Aún no hay hallazgos. Toca <b>&quot;Añadir hallazgo&quot;</b> para agregar el primero.
        </p>
      )}
      {rows.map((row, idx) => (
        <div
          key={idx}
          className="rounded-md border border-[#C9D6E5] bg-white p-2 space-y-1.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1">
              <ClipboardList className="size-3" />
              Hallazgo {idx + 1}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-destructive"
              onClick={() => removeRow(idx)}
              aria-label={`Eliminar hallazgo ${idx + 1}`}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
          {/* Fila 1: Fecha + Responsable */}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-0.5">
              <Label className="text-[11px] text-muted-foreground">Fecha</Label>
              <Input
                type="date"
                value={row.fecha}
                onChange={(e) => updateRow(idx, { fecha: e.target.value })}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-0.5">
              <Label className="text-[11px] text-muted-foreground">Responsable</Label>
              <Input
                value={row.responsable}
                onChange={(e) => updateRow(idx, { responsable: e.target.value })}
                placeholder="Nombre del responsable"
                className="h-8 text-xs"
              />
            </div>
          </div>
          {/* Fila 2: Hallazgo (textarea) */}
          <div className="space-y-0.5">
            <Label className="text-[11px] text-muted-foreground">Hallazgo</Label>
            <Textarea
              value={row.hallazgo}
              onChange={(e) => updateRow(idx, { hallazgo: e.target.value })}
              placeholder="Describa el hallazgo…"
              rows={2}
              className="text-xs resize-y"
            />
          </div>
          {/* Fila 3: Acción correctiva/preventiva (textarea) */}
          <div className="space-y-0.5">
            <Label className="text-[11px] text-muted-foreground">Acción Correctiva/Preventiva</Label>
            <Textarea
              value={row.accionCorrectiva}
              onChange={(e) => updateRow(idx, { accionCorrectiva: e.target.value })}
              placeholder="Describa la acción correctiva o preventiva…"
              rows={2}
              className="text-xs resize-y"
            />
          </div>
          {/* Fila 4: Fecha nueva revisión */}
          <div className="space-y-0.5">
            <Label className="text-[11px] text-muted-foreground">Fecha Nueva Revisión</Label>
            <Input
              type="date"
              value={row.fechaNuevaRevision}
              onChange={(e) => updateRow(idx, { fechaNuevaRevision: e.target.value })}
              className="h-8 text-xs"
            />
          </div>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="w-full h-8 border border-dashed border-[#7090D0] text-[#105090]"
        onClick={addRow}
      >
        <Plus className="size-3.5" />
        Añadir hallazgo
      </Button>
    </div>
  );
}

// ============================================================
// Tabla de inspección EPP (campo tipo "epp-inspection-table")
// ============================================================
type EppWorkerRow = {
  nombre: string;
  cedula: string;
  cargo: string;
  elementos: { [categoria: string]: string };
  observaciones: string;
};

function EppInspectionTableEditor({
  value,
  onChange,
  defaultRows,
  eppCategories,
}: {
  value: string;
  onChange: (v: string) => void;
  defaultRows?: string;
  eppCategories?: string[];
}) {
  const rows: EppWorkerRow[] = useMemo(() => {
    const parseSafe = (src: string): EppWorkerRow[] => {
      if (!src) return [];
      try {
        const parsed = JSON.parse(src);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
          (item) => item && typeof item === "object" && !Array.isArray(item)
        ).map((item: any) => ({
          nombre: String(item.nombre ?? ""),
          cedula: String(item.cedula ?? ""),
          cargo: String(item.cargo ?? ""),
          elementos: typeof item.elementos === "object" && !Array.isArray(item.elementos) ? item.elementos : {},
          observaciones: String(item.observaciones ?? ""),
        })) as EppWorkerRow[];
      } catch { return []; }
    };
    const fromValue = parseSafe(value);
    if (fromValue.length > 0) return fromValue;
    return parseSafe(defaultRows ?? "");
  }, [value, defaultRows]);

  const categories = eppCategories ?? [];

  useEffect(() => {
    if (!value && defaultRows && rows.length > 0) {
      onChange(JSON.stringify(rows));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function commit(newRows: EppWorkerRow[]) {
    onChange(newRows.length > 0 ? JSON.stringify(newRows) : "");
  }
  function updateRow(idx: number, patch: Partial<EppWorkerRow>) {
    commit(rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }
  function updateElemento(idx: number, cat: string, val: string) {
    commit(rows.map((r, i) => i === idx ? { ...r, elementos: { ...r.elementos, [cat]: val } } : r));
  }
  function addRow() {
    commit([...rows, { nombre: "", cedula: "", cargo: "", elementos: {}, observaciones: "" }]);
  }
  function removeRow(idx: number) {
    commit(rows.filter((_, i) => i !== idx));
  }

  return (
    <div className="space-y-2">
      {rows.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Aún no hay trabajadores. Toca <b>&quot;Añadir trabajador&quot;</b> para agregar el primero.
        </p>
      )}
      {rows.map((row, idx) => (
        <div key={idx} className="rounded-md border border-[#C9D6E5] bg-white p-2 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1">
              <ClipboardList className="size-3" />
              Trabajador {idx + 1}
            </span>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-destructive" onClick={() => removeRow(idx)} aria-label={`Eliminar trabajador ${idx + 1}`}>
              <Trash2 className="size-3.5" />
            </Button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-0.5">
              <Label className="text-[11px] text-muted-foreground">Nombre del trabajador</Label>
              <Input value={row.nombre} onChange={(e) => updateRow(idx, { nombre: e.target.value })} placeholder="Nombre completo" className="h-8 text-xs" />
            </div>
            <div className="space-y-0.5">
              <Label className="text-[11px] text-muted-foreground">Cédula</Label>
              <Input value={row.cedula} onChange={(e) => updateRow(idx, { cedula: e.target.value })} placeholder="N° de cédula" className="h-8 text-xs" />
            </div>
            <div className="space-y-0.5">
              <Label className="text-[11px] text-muted-foreground">Cargo</Label>
              <Input value={row.cargo} onChange={(e) => updateRow(idx, { cargo: e.target.value })} placeholder="Cargo" className="h-8 text-xs" />
            </div>
          </div>
          {categories.length > 0 && (
            <div className="space-y-1.5">
              {categories.map((cat) => {
                const colonIdx = cat.indexOf(":");
                const categoria = colonIdx >= 0 ? cat.slice(0, colonIdx).trim() : cat;
                const item = colonIdx >= 0 ? cat.slice(colonIdx + 1).trim() : "";
                return (
                  <div key={cat} className="grid grid-cols-3 gap-2 items-center">
                    <span className="text-[10px] font-semibold text-[#105090] uppercase">{categoria}</span>
                    <span className="text-[10px] text-muted-foreground">{item}</span>
                    <Input value={row.elementos?.[cat] ?? ""} onChange={(e) => updateElemento(idx, cat, e.target.value)} placeholder="¿Tipo? / Descripción" className="h-7 text-xs" />
                  </div>
                );
              })}
            </div>
          )}
          <div className="space-y-0.5">
            <Label className="text-[11px] text-muted-foreground">Observaciones</Label>
            <Input value={row.observaciones} onChange={(e) => updateRow(idx, { observaciones: e.target.value })} placeholder="Observaciones del trabajador" className="h-8 text-xs" />
          </div>
        </div>
      ))}
      <Button type="button" size="sm" variant="secondary" className="w-full h-8 border border-dashed border-[#7090D0] text-[#105090]" onClick={addRow}>
        <Plus className="size-3.5" />
        Añadir trabajador
      </Button>
    </div>
  );
}
