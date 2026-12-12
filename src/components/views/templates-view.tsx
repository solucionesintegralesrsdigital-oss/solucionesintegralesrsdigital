"use client";

import { useEffect, useMemo, useState } from "react";
import { v4 as uuid } from "uuid";
import { useStore } from "@/lib/store";
import { parseTemplateFields } from "@/lib/template-parser";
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
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SharedDataBanner } from "@/components/ui/shared-data-banner";
import {
  FileUp,
  Plus,
  Trash2,
  Pencil,
  FileText,
  GripVertical,
  X,
  Building2,
  ClipboardList,
  ChevronDown,
  Hash,
  Calendar,
  Clock,
  Mail,
  Phone,
  Type,
  AlignLeft,
  Pen,
  Wand2,
  Loader2,
  RefreshCw,
  Sparkles,
  Users,
  Image as ImageIcon,
  HelpCircle,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import type { DocumentTemplate, FieldType, Folder, TemplateField, QuizQuestion } from "@/lib/types";
import { FolderGrid } from "@/components/folder-grid";
import { TEMPLATE_ICON_OPTIONS, getIcon } from "@/lib/icons";
import {
  isQuizTemplate,
  buildQuizField,
  buildCalificacionField,
  defaultQuizParticipantColumns,
  buildExtraFieldsFromText,
  isInduccionSeacorName,
  buildSeacorQuizField,
  buildSeacorExtraFields,
} from "@/lib/quiz";
import {
  isInduccion2027Name,
  buildInduccion2027QuizField,
  buildInduccion2027ExtraFields,
} from "@/lib/induccion2027";

const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Texto corto",
  textarea: "Texto largo",
  notepad: "Bloc de notas (texto editable)",
  "rich-text": "Texto con formato (negrita, color, etc.)",
  number: "Número",
  date: "Fecha",
  "month-year": "Mes y año",
  time: "Hora / Tiempo",
  email: "Correo electrónico",
  tel: "Teléfono",
  select: "Lista de opciones",
  company: "Empresa (lista desplegable)",
  activity: "Actividad (lista desplegable)",
  signature: "Firma (lápiz óptico o digital)",
  image: "Imagen / Foto (cámara o galería)",
  "image-gallery": "Galería de fotos (varias imágenes)",
  participants: "Tabla de participantes",
  "activities-table": "Tabla de actividades (Acta CCL)",
  "topics-table": "Tabla de temas a tratar (CCL)",
  "findings-table": "Tabla de hallazgos (Preoperacional)",
  "epp-inspection-table": "Tabla de inspección EPP",
  quiz: "Cuestionario (quiz)",
};

const FIELD_TYPE_ICONS: Record<FieldType, React.ElementType> = {
  text: Type,
  textarea: AlignLeft,
  notepad: AlignLeft,
  "rich-text": AlignLeft,
  number: Hash,
  date: Calendar,
  "month-year": Calendar,
  time: Clock,
  email: Mail,
  tel: Phone,
  select: ChevronDown,
  company: Building2,
  activity: ClipboardList,
  signature: Pen,
  image: ImageIcon,
  "image-gallery": ImageIcon,
  participants: Users,
  "activities-table": ClipboardList,
  "topics-table": ClipboardList,
  "findings-table": ClipboardList,
  "epp-inspection-table": ClipboardList,
  quiz: HelpCircle,
};

export function TemplatesView() {
  const templates = useStore((s) => s.templates);
  const folders = useStore((s) => s.folders);
  const addFolder = useStore((s) => s.addFolder);
  const updateFolder = useStore((s) => s.updateFolder);
  const removeFolder = useStore((s) => s.removeFolder);
  const addTemplate = useStore((s) => s.addTemplate);
  const updateTemplate = useStore((s) => s.updateTemplate);
  const removeTemplate = useStore((s) => s.removeTemplate);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<DocumentTemplate | null>(null);
  const [expandedFolderId, setExpandedFolderId] = useState<string | null>(null);

  // Plantillas por carpeta y sin carpeta
  const templatesByFolder = useMemo(() => {
    const map: Record<string, DocumentTemplate[]> = {};
    const loose: DocumentTemplate[] = [];
    for (const t of templates) {
      if (t.folderId) {
        (map[t.folderId] ??= []).push(t);
      } else {
        loose.push(t);
      }
    }
    return { map, loose };
  }, [templates]);

  const folderCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const f of folders) counts[f.id] = (templatesByFolder.map[f.id] ?? []).length;
    return counts;
  }, [folders, templatesByFolder]);

  // Tarjeta de plantilla (se usa dentro de cada carpeta desplegada y en
  // la sección "Sin carpeta").
  const renderTemplateCard = (t: DocumentTemplate) => {
    const Icon = getIcon(t.icon);
    return (
      <Card
        key={t.id}
        className="p-4 flex items-start gap-3 border-l-4 border-l-[#1050B0]"
      >
        <div className="size-12 rounded-lg bg-brand-gradient flex items-center justify-center shrink-0">
          <Icon className="size-6 text-white" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-semibold truncate">{t.name}</p>
            <Badge variant="secondary" className="text-xs">
              {t.fields.length} campos
            </Badge>
            {isQuizTemplate(t.name) && (
              <Badge
                variant="secondary"
                className="text-xs bg-amber-100 text-amber-900 border border-amber-200 gap-1"
              >
                <HelpCircle className="size-3" />
                Cuestionario
              </Badge>
            )}
          </div>
          {t.description && (
            <p className="text-sm text-muted-foreground line-clamp-2 mt-0.5">
              {t.description}
            </p>
          )}
          <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1 truncate">
            <FileText className="size-3" />
            {t.fileName} ·{" "}
            {(t.fileSize / 1024).toFixed(0)} KB
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-2"
            onClick={() => {
              setEditing(t);
              setOpen(true);
            }}
          >
            <Pencil className="size-4" />
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                className="h-8 px-2 text-destructive hover:text-destructive"
              >
                <Trash2 className="size-4" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  ¿Eliminar plantilla?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Se eliminará <b>{t.name}</b> y todos los envíos
                  asociados. Esta acción no se puede deshacer.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  onClick={async () => {
                    const ok = await removeTemplate(t.id);
                    if (ok) {
                      toast.success("Plantilla eliminada");
                    } else {
                      toast.error("No se pudo eliminar la plantilla");
                    }
                  }}
                  className="bg-destructive text-white hover:bg-destructive/90"
                >
                  Eliminar
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-4">
      <header className="px-1">
        <h2 className="text-xl font-bold text-brand-ink">Plantillas</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Sube el archivo de cada documento y define los campos del formulario
          asociado. Los campos vinculados a empresa o actividad aparecerán
          como listas desplegables al diligenciar.
        </p>
      </header>

      <SharedDataBanner entity="plantillas" />

      {/* ===== Carpetas de organización (diseño de la imagen) ===== */}
      <FolderGrid
        folders={folders}
        counts={folderCounts}
        isLocked={(id) => {
          const hasTemplates = (templatesByFolder.map[id]?.length ?? 0) > 0;
          // En plantillas basta con mirar las plantillas; el servidor
          // también valida los formularios (heredan la carpeta).
          return hasTemplates;
        }}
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
        renderItems={(folderId) => (
          <div className="space-y-3">
            {(templatesByFolder.map[folderId] ?? []).map(renderTemplateCard)}
          </div>
        )}
        itemsEmptyLabel="No hay plantillas en esta carpeta"
      />

      <Button
        onClick={() => {
          setEditing(null);
          setOpen(true);
        }}
        className="w-full bg-brand-gradient text-white shadow-md"
        size="lg"
      >
        <Plus className="size-5" />
        Subir nueva plantilla
      </Button>

      {/* ===== Plantillas sin carpeta ===== */}
      {templatesByFolder.loose.length > 0 ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 px-1">
            <FileText className="size-4 text-muted-foreground" />
            <p className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">
              Sin carpeta
            </p>
            <Badge variant="secondary" className="text-xs">
              {templatesByFolder.loose.length}
            </Badge>
          </div>
          {templatesByFolder.loose.map(renderTemplateCard)}
        </div>
      ) : (
        templates.length === 0 && <EmptyState />
      )}

      <TemplateDialog
        open={open}
        onOpenChange={setOpen}
        editing={editing}
        folders={folders}
        onSubmit={async (values) => {
          if (editing) {
            const ok = await updateTemplate(editing.id, values);
            if (ok) {
              toast.success("Plantilla actualizada");
              setOpen(false);
            } else {
              toast.error("No se pudo actualizar la plantilla");
            }
          } else {
            const created = await addTemplate(values);
            if (created) {
              toast.success("Plantilla registrada");
              setOpen(false);
            } else {
              toast.error("No se pudo registrar la plantilla");
            }
          }
        }}
      />
    </div>
  );
}

function EmptyState() {
  return (
    <div className="text-center py-12 px-4 rounded-xl border-2 border-dashed border-[#C9D6E5] bg-white/50">
      <FileUp className="size-12 mx-auto text-[#7090D0] mb-3" />
      <p className="font-medium text-brand-ink">Sin plantillas registradas</p>
      <p className="text-sm text-muted-foreground mt-1">
        Sube tu primer documento para generar formularios.
      </p>
    </div>
  );
}

// ============================================================
// Dialog para crear/editar plantilla
// ============================================================
function TemplateDialog({
  open,
  onOpenChange,
  editing,
  folders,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editing: DocumentTemplate | null;
  folders: Folder[];
  onSubmit: (values: {
    name: string;
    description: string;
    icon: string;
    fileName: string;
    fileDataUrl: string;
    fileSize: number;
    mimeType: string;
    folderId?: string;
    fields: TemplateField[];
  }) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState("file-text");
  const [folderId, setFolderId] = useState<string>("");
  const [fileInfo, setFileInfo] = useState<{
    name: string;
    dataUrl: string;
    size: number;
    mimeType: string;
    file?: File;
  } | null>(null);
  const [fields, setFields] = useState<TemplateField[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseSource, setParseSource] = useState<string>("");
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);

  function syncFromEditing() {
    if (editing) {
      setName(editing.name);
      setDescription(editing.description);
      setIcon(editing.icon);
      setFolderId(editing.folderId ?? "");
      setFileInfo({
        name: editing.fileName,
        dataUrl: editing.fileDataUrl,
        size: editing.fileSize,
        mimeType: editing.mimeType,
      });
      setFields(editing.fields.map((f) => ({ ...f })));
      setParseSource("");
      setParseWarnings([]);
    } else {
      setName("");
      setDescription("");
      setIcon("file-text");
      setFolderId("");
      setFileInfo(null);
      setFields([]);
      setParseSource("");
      setParseWarnings([]);
    }
    setFileError(null);
    setParsing(false);
  }

  // Sincroniza el formulario cuando se abre el diálogo o cambia el registro
  // a editar. El callback onOpenChange de Radix NO se dispara cuando el
  // padre llama a setOpen(true) programáticamente, por eso usamos useEffect.
  useEffect(() => {
    if (open) syncFromEditing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing]);

  // Ejecuta el parser sobre el File seleccionado y rellena `fields`
  async function runAutoDetect(file: File) {
    setParsing(true);
    setParseWarnings([]);
    setParseSource("");
    try {
      const result = await parseTemplateFields(file);
      setParseSource(result.source);
      setParseWarnings(result.warnings);

      // Si el nombre de la plantilla contiene "inducción" o "reinducción",
      // extraemos las preguntas del texto y construimos un campo tipo "quiz".
      // Las imágenes se asocian manualmente después desde el editor con el
      // botón "Asociar imagen" en cada pregunta.
      // También añadimos un campo "Calificación" (auto-calculado), campos
      // sueltos para RESPONSABLE / FIRMA / FECHA si los detectamos en el
      // documento, y la tabla de PARTICIPANTES siempre al final.
      const isQuiz = isQuizTemplate(name || file.name);
      if (isQuiz) {
        // Formato oficial "Inducción SEACOR": usar el cuestionario
        // CANÓNICO (13 preguntas con la opción correcta marcada, tipo de
        // pregunta y valoración por pregunta que suman 100 pts) en lugar
        // del parser genérico, que no puede saber cuál opción es la
        // correcta. También trae los campos complementarios (RESPONSABLE
        // con el texto por defecto, FIRMA, FECHA, CALIFICACIÓN y
        // PARTICIPANTES con NOMBRES Y APELLIDOS / CÉDULA / FIRMA).
        const isSeacor = isInduccionSeacorName(name || file.name);
        // Formato oficial "Inducción 2027": cuestionario canónico propio
        // (32 preguntas valoradas en 6 secciones que suman 100 pts +
        // listas SI/NO de constancia) con campos complementarios.
        const isI27 = isInduccion2027Name(name || file.name);
        // Incluir las preguntas "Mencione" dentro del cuestionario
        // (como preguntas de respuesta corta evaluadas para la calificación).
        const quizField = isSeacor
          ? buildSeacorQuizField("Cuestionario")
          : isI27
            ? buildInduccion2027QuizField("Cuestionario")
            : buildQuizField(result.extractedText, "Cuestionario");
        // Detectar campos sueltos (responsable, firma, fecha) en el texto.
        const extraFields = isSeacor
          ? buildSeacorExtraFields()
          : isI27
            ? buildInduccion2027ExtraFields()
            : buildExtraFieldsFromText(result.extractedText);
        setFields((prev) => {
          // Filtrar campos previos que sean cabeceras de tabla de
          // participantes (NOMBRES Y APELLIDOS, CÉDULA, FIRMA, etc.)
          // detectados como campos de texto por el parser general.
          // Estos NO deben aparecer como campos sueltos en el formulario.
          const PARTICIPANT_HEADER_RE =
            /^(nombres?\s+y\s+apellidos?|nombre\s+completo|nombre|apellido[s]?|c[eé]dula|documento|identificaci[oó]n|cargo|rol|empresa|dependencia|area|área|email|correo|tel[eé]fono|celular|contacto|firma|r[úu]brica|asistencia|observaciones|n\s*°|n[oó]|núm)$/i;
          let next = prev.filter(
            (f) =>
              !(
                (f.type === "text" || f.type === "textarea") &&
                PARTICIPANT_HEADER_RE.test(f.label.trim())
              )
          );
          // Si existía un campo "Participantes" previo con columnas erróneas
          // o detectadas del DOCX, lo eliminamos para reemplazarlo por uno
          // nuevo con columnas por defecto al final del formulario.
          next = next.filter((f) => f.type !== "participants");
          // Evitar duplicar el campo quiz si ya existe
          if (!next.some((f) => f.type === "quiz") && quizField) {
            next.push(quizField);
          }
          // Añadir "Calificación" si no existe ya
          if (!next.some((f) => /calificacion/i.test(f.label.normalize("NFD").replace(/[\u0300-\u036f]/g, "")))) {
            next.push(buildCalificacionField());
          }
          // Añadir campos extra (responsable, firma, fecha) si no existen ya
          for (const ef of extraFields) {
            const exists = next.some(
              (f) => f.label.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim() ===
                ef.label.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim()
            );
            if (!exists) next.push(ef);
          }
          // Tabla de participantes SIEMPRE al final del formulario,
          // con columnas por defecto (Nombre completo, Cédula, Firma).
          // En Inducción SEACOR y Inducción 2027 no se añade aquí porque
          // sus buildXExtraFields() ya traen PARTICIPANTES con las
          // columnas del formato (NOMBRES Y APELLIDOS / CÉDULA / FIRMA).
          if (!isSeacor && !isI27) {
            next.push({
              id: crypto.randomUUID(),
              label: "Participantes",
              type: "participants",
              required: true,
              columns: defaultQuizParticipantColumns(),
            });
          }
          return next;
        });
        if (quizField) {
          const extraMsg = extraFields.length > 0
            ? ` + ${extraFields.length} campo(s) de responsable/firma/fecha`
            : "";
          toast.success(
            `Cuestionario detectado: ${quizField.questions?.length ?? 0} pregunta(s)${extraMsg}. ` +
            `Marca la respuesta correcta en cada una. Puedes asociar imágenes a las preguntas con el botón "Asociar imagen".`
          );
          // NO añadimos los campos detectados por el parser general,
          // porque serían las mismas preguntas/opciones duplicadas como
          // campos de texto individuales. Solo añadimos los campos del
          // parser que NO sean preguntas numeradas ni opciones con letra.
          // En la práctica, si el quiz se detectó bien, ignoramos todo
          // lo del parser para evitar ruido.
        } else {
          toast.info(
            "Plantilla marcada como cuestionario, pero no se detectaron preguntas con opciones. " +
            "Puedes agregarlas manualmente abajo."
          );
          // Si no se detectó el quiz, sí añadimos los campos del parser
          if (result.fields.length > 0) {
            setFields((prev) => {
              const existing = new Set(
                prev.map((f) =>
                  f.label
                    .toLowerCase()
                    .normalize("NFD")
                    .replace(/[\u0300-\u036f]/g, "")
                    .trim()
                )
              );
              const nuevos = result.fields.filter((f) => {
                const k = f.label
                  .toLowerCase()
                  .normalize("NFD")
                  .replace(/[\u0300-\u036f]/g, "")
                  .trim();
                return !existing.has(k);
              });
              return [...prev, ...nuevos];
            });
          }
        }
      } else if (result.fields.length > 0) {
        // Plantilla normal: usar el comportamiento estándar
        setFields((prev) => {
          const existing = new Set(
            prev.map((f) =>
              f.label
                .toLowerCase()
                .normalize("NFD")
                .replace(/[\u0300-\u036f]/g, "")
                .trim()
            )
          );
          const nuevos = result.fields.filter((f) => {
            const k = f.label
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .trim();
            return !existing.has(k);
          });
          return [...prev, ...nuevos];
        });
        toast.success(
          `Se detectaron ${result.fields.length} campo${
            result.fields.length === 1 ? "" : "s"
          } automáticamente`
        );
      } else {
        toast.info(
          "No se detectaron campos. Puedes agregarlos manualmente abajo."
        );
      }
    } catch (err) {
      console.error("[auto-detect] error:", err);
      toast.error("No se pudo analizar el documento");
    } finally {
      setParsing(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setFileError("El archivo no debe superar 8 MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setFileInfo({
        name: file.name,
        dataUrl: reader.result as string,
        size: file.size,
        mimeType: file.type || "application/octet-stream",
        file,
      });
      setFileError(null);
      if (!name) {
        setName(file.name.replace(/\.[^.]+$/, ""));
      }
      // Lanzar detección automática
      runAutoDetect(file);
    };
    reader.readAsDataURL(file);
  }

  function addField() {
    setFields((arr) => [
      ...arr,
      {
        id: uuid(),
        label: "",
        type: "text",
        required: false,
      },
    ]);
  }

  function updateField(id: string, patch: Partial<TemplateField>) {
    setFields((arr) =>
      arr.map((f) => (f.id === id ? { ...f, ...patch } : f))
    );
  }

  function removeField(id: string) {
    setFields((arr) => arr.filter((f) => f.id !== id));
  }

  function moveField(id: string, dir: -1 | 1) {
    setFields((arr) => {
      const idx = arr.findIndex((f) => f.id === id);
      if (idx === -1) return arr;
      const newIdx = idx + dir;
      if (newIdx < 0 || newIdx >= arr.length) return arr;
      const copy = [...arr];
      [copy[idx], copy[newIdx]] = [copy[newIdx], copy[idx]];
      return copy;
    });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("El nombre es obligatorio");
      return;
    }
    if (!fileInfo) {
      toast.error("Debes subir un archivo");
      return;
    }
    if (fields.length === 0) {
      toast.error("Agrega al menos un campo al formulario");
      return;
    }
    const invalidField = fields.find((f) => !f.label.trim());
    if (invalidField) {
      toast.error("Todos los campos deben tener una etiqueta");
      return;
    }
    const invalidSelect = fields.find(
      (f) => f.type === "select" && (!f.options || f.options.length < 1)
    );
    if (invalidSelect) {
      toast.error("Los campos tipo lista deben tener al menos una opción");
      return;
    }
    // Validar preguntas del cuestionario
    const quizField = fields.find((f) => f.type === "quiz");
    if (quizField) {
      const qs = quizField.questions ?? [];
      if (qs.length === 0) {
        toast.error("El cuestionario debe tener al menos una pregunta");
        return;
      }
      const badQ = qs.find((q) => {
        if (!q.prompt.trim()) return true;
        // Respuesta corta: NO lleva opciones (se evalúa contra las
        // respuestas válidas), así que no se le exige el mínimo de 2.
        if (q.kind === "short") return false;
        // Preguntas compuestas del formato Inducción 2027: sus datos
        // viven en matrixRows/matchItems/etc., no en `options`.
        if (
          ["matrix", "match", "vf", "vfshort", "shortmulti", "imagehunt", "sinolist"].includes(
            q.kind ?? ""
          )
        ) {
          return false;
        }
        return (
          q.options.length < 2 || q.options.some((o) => !o.trim())
        );
      });
      if (badQ) {
        toast.error(
          "Cada pregunta del cuestionario debe tener texto y, si es de opción múltiple, al menos 2 opciones no vacías"
        );
        return;
      }
    }
    onSubmit({
      name: name.trim(),
      description: description.trim(),
      icon,
      folderId: folderId || undefined,
      fileName: fileInfo.name,
      fileDataUrl: fileInfo.dataUrl,
      fileSize: fileInfo.size,
      mimeType: fileInfo.mimeType,
      fields: fields.map((f) => ({
        ...f,
        label: f.label.trim(),
        options:
          f.type === "select"
            ? (f.options ?? []).map((o) => o.trim()).filter(Boolean)
            : undefined,
        questions:
          f.type === "quiz"
            ? (f.questions ?? []).map((q) => ({
                // Spread PRIMERO para conservar TODOS los campos
                // opcionales (preguntas compuestas del formato Inducción
                // 2027: matrixRows/matrixColumns/matrixCorrect,
                // matchItems/matchOptions/matchCorrect, multiCorrect,
                // vfCorrect, shortCriteria, shortStatements, huntLines,
                // scored, section), y luego se sobreescriben los básicos.
                ...q,
                prompt: q.prompt.trim(),
                options: q.options.map((o) => o.trim()).filter(Boolean),
                correctIndex:
                  q.options.length > 0
                    ? Math.min(q.correctIndex, q.options.length - 1)
                    : q.correctIndex,
                // CONSERVAR el tipo (múltiple / respuesta corta / Sí-No /
                // compuestos), la valoración, la imagen de la pregunta,
                // las imágenes de las opciones y las respuestas válidas.
                // Sin esto, al pulsar "Crear plantilla" las preguntas de
                // respuesta corta perdían kind="short" y las valoraciones
                // volvían a peso 1.
                kind: q.kind,
                valuation: q.valuation,
                image: q.image,
                optionImages: q.optionImages,
                acceptedAnswers: q.acceptedAnswers,
              }))
            : undefined,
      })),
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <DialogContent className="max-w-md max-h-[92vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>
            {editing ? "Editar plantilla" : "Nueva plantilla"}
          </DialogTitle>
        </DialogHeader>
        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto px-1 space-y-4"
        >
          {/* Archivo */}
          <div className="space-y-2">
            <Label>Documento *</Label>
            {!fileInfo ? (
              <label className="block border-2 border-dashed border-[#C9D6E5] rounded-xl p-6 text-center cursor-pointer hover:border-[#1050B0] hover:bg-brand-gradient-soft transition-colors">
                <FileUp className="size-8 mx-auto text-[#7090D0] mb-2" />
                <p className="text-sm font-medium text-brand-ink">
                  Toca para subir un archivo
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  PDF, DOCX, XLSX, IMG — máx 8 MB
                </p>
                <input
                  type="file"
                  className="sr-only"
                  onChange={handleFileChange}
                />
              </label>
            ) : (
              <div className="flex items-center gap-3 p-3 rounded-xl bg-brand-gradient-soft border border-[#C9D6E5]">
                <div className="size-10 rounded-lg bg-white flex items-center justify-center shrink-0">
                  <FileText className="size-5 text-[#105090]" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">
                    {fileInfo.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {(fileInfo.size / 1024).toFixed(0)} KB
                  </p>
                </div>
                {fileInfo.file && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2"
                    disabled={parsing}
                    onClick={() => runAutoDetect(fileInfo.file!)}
                    title="Volver a analizar"
                  >
                    <RefreshCw
                      className={`size-4 ${parsing ? "animate-spin" : ""}`}
                    />
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-8 px-2 text-destructive"
                  onClick={() => {
                    setFileInfo(null);
                    setParseSource("");
                    setParseWarnings([]);
                  }}
                >
                  <X className="size-4" />
                </Button>
              </div>
            )}
            {fileError && (
              <p className="text-xs text-destructive">{fileError}</p>
            )}

            {/* Estado del análisis automático */}
            {fileInfo && (parsing || parseSource) && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 ${
                  parsing
                    ? "border-[#1050B0] bg-brand-gradient-soft text-[#105090]"
                    : "border-[#C9D6E5] bg-white text-muted-foreground"
                }`}
              >
                {parsing ? (
                  <>
                    <Loader2 className="size-4 animate-spin shrink-0 mt-0.5" />
                    <span>
                      Analizando documento y detectando campos
                      automáticamente…
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="size-4 text-[#1050B0] shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p>
                        {parseSource === "pdf" && "PDF analizado"}
                        {parseSource === "docx" && "DOCX analizado"}
                        {parseSource === "text" && "Texto analizado"}
                        {parseSource === "unknown" &&
                          "Sin detección automática"}
                        {" · "}
                        {fields.length} campo{fields.length === 1 ? "" : "s"}{" "}
                        en el formulario
                      </p>
                      {parseWarnings.slice(0, 1).map((w, i) => (
                        <p key={i} className="italic">
                          {w}
                        </p>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Carpeta destino: dónde queda guardada la plantilla */}
          <div className="space-y-2">
            <Label htmlFor="tpl-folder">Carpeta de destino</Label>
            <select
              id="tpl-folder"
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1050B0]/40"
            >
              <option value="">Sin carpeta</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              Los formularios diligenciados de esta plantilla se guardarán en
              la carpeta seleccionada.
            </p>
          </div>

          {/* Nombre */}
          <div className="space-y-2">
            <Label htmlFor="tpl-name">Nombre de la plantilla *</Label>
            <Input
              id="tpl-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Formato de inspección"
              required
            />
          </div>

          {/* Descripción */}
          <div className="space-y-2">
            <Label htmlFor="tpl-desc">Descripción</Label>
            <Textarea
              id="tpl-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="¿Para qué se usa este formato?"
              rows={2}
            />
          </div>

          {/* Icono */}
          <div className="space-y-2">
            <Label>Icono</Label>
            <div className="grid grid-cols-6 gap-2 max-h-32 overflow-y-auto p-2 rounded-lg border border-[#C9D6E5]">
              {TEMPLATE_ICON_OPTIONS.map((opt) => {
                const Icon = getIcon(opt.key);
                const active = icon === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    className={`aspect-square rounded-lg flex items-center justify-center transition-all ${
                      active
                        ? "bg-brand-gradient text-white shadow-md"
                        : "bg-white text-[#105090] hover:bg-brand-gradient-soft"
                    }`}
                    onClick={() => setIcon(opt.key)}
                    aria-label={opt.label}
                  >
                    <Icon className="size-5" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Campos del formulario */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="flex items-center gap-1.5">
                Campos del formulario
                {fields.length > 0 && (
                  <Badge variant="secondary" className="text-xs ml-1">
                    {fields.length}
                  </Badge>
                )}
              </Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={addField}
                className="h-8"
              >
                <Plus className="size-4" />
                Agregar campo
              </Button>
            </div>

            {fields.length === 0 ? (
              <div className="text-xs text-muted-foreground italic px-3 py-4 text-center rounded-lg border border-dashed border-[#C9D6E5] space-y-2">
                {parsing ? (
                  <>
                    <Loader2 className="size-4 animate-spin mx-auto text-[#1050B0]" />
                    <p>Analizando documento…</p>
                  </>
                ) : (
                  <>
                    <Wand2 className="size-5 mx-auto text-[#1050B0]" />
                    <p>
                      Al subir un documento, los campos se detectan
                      automáticamente. También puedes agregarlos manualmente.
                    </p>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {fields.map((field, idx) => (
                  <FieldEditor
                    key={field.id}
                    field={field}
                    index={idx}
                    total={fields.length}
                    onChange={(patch) => updateField(field.id, patch)}
                    onRemove={() => removeField(field.id)}
                    onMove={(dir) => moveField(field.id, dir)}
                  />
                ))}
              </div>
            )}
          </div>

          <DialogFooter className="sticky bottom-0 bg-background/80 backdrop-blur-sm pt-2">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancelar
              </Button>
            </DialogClose>
            <Button type="submit" className="bg-brand-gradient text-white">
              {editing ? "Guardar cambios" : "Crear plantilla"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================
// Editor de un campo individual
// ============================================================
function FieldEditor({
  field,
  index,
  total,
  onChange,
  onRemove,
  onMove,
}: {
  field: TemplateField;
  index: number;
  total: number;
  onChange: (patch: Partial<TemplateField>) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
}) {
  const [optionsText, setOptionsText] = useState(
    field.options?.join("\n") ?? ""
  );

  function handleOptionsChange(text: string) {
    setOptionsText(text);
    const opts = text
      .split("\n")
      .map((o) => o.trim())
      .filter(Boolean);
    onChange({ options: opts });
  }

  const FieldTypeIcon = FIELD_TYPE_ICONS[field.type];

  return (
    <div className="rounded-lg border border-[#C9D6E5] bg-white p-3 space-y-3">
      <div className="flex items-start gap-2">
        <div className="flex flex-col">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-6 px-1"
            disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            <GripVertical className="size-3 rotate-180" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-6 px-1"
            disabled={index === total - 1}
            onClick={() => onMove(1)}
          >
            <GripVertical className="size-3" />
          </Button>
        </div>

        <div className="flex-1 space-y-2">
          <div className="flex items-center gap-2">
            <FieldTypeIcon className="size-4 text-[#105090] shrink-0" />
            <Input
              value={field.label}
              onChange={(e) => onChange({ label: e.target.value })}
              placeholder="Etiqueta del campo"
              className="h-8"
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-destructive shrink-0"
              onClick={onRemove}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>

          <Select
            value={field.type}
            onValueChange={(v) => onChange({ type: v as FieldType })}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(FIELD_TYPE_LABELS).map(([val, lab]) => (
                <SelectItem key={val} value={val} className="text-xs">
                  {lab}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {field.type === "select" && (
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">
                Opciones (una por línea)
              </p>
              <Textarea
                value={optionsText}
                onChange={(e) => handleOptionsChange(e.target.value)}
                placeholder={"Opción 1\nOpción 2\nOpción 3"}
                rows={3}
                className="text-xs"
              />
            </div>
          )}

          {(field.type === "text" ||
            field.type === "number" ||
            field.type === "email" ||
            field.type === "tel" ||
            field.type === "textarea") && (
            <Input
              value={field.placeholder ?? ""}
              onChange={(e) => onChange({ placeholder: e.target.value })}
              placeholder="Texto de ejemplo (opcional)"
              className="h-8 text-xs"
            />
          )}

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={field.required}
              onChange={(e) => onChange({ required: e.target.checked })}
              className="size-4 accent-[#105090]"
            />
            <span>Campo obligatorio</span>
          </label>

          {(field.type === "company" || field.type === "activity") && (
            <p className="text-xs text-[#1050B0] bg-brand-gradient-soft rounded px-2 py-1">
              Al diligenciar, se mostrará como lista desplegable con las{" "}
              {field.type === "company" ? "empresas" : "actividades"}{" "}
              registradas.
            </p>
          )}

          {field.type === "participants" && (
            <ParticipantsColumnsEditor
              columns={field.columns ?? []}
              onChange={(columns) => onChange({ columns })}
            />
          )}

          {field.type === "quiz" && (
            <QuizQuestionsEditor
              questions={field.questions ?? []}
              onChange={(questions) => onChange({ questions })}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================
// Editor de columnas para campo tipo "participants"
// ============================================================
function ParticipantsColumnsEditor({
  columns,
  onChange,
}: {
  columns: string[];
  onChange: (cols: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  function addColumn() {
    const v = draft.trim();
    if (!v) return;
    if (columns.some((c) => c.toLowerCase() === v.toLowerCase())) {
      toast.error("Esa columna ya existe");
      return;
    }
    onChange([...columns, v]);
    setDraft("");
  }

  function removeColumn(col: string) {
    onChange(columns.filter((c) => c !== col));
  }

  return (
    <div className="space-y-2 rounded-md border border-[#C9D6E5] bg-brand-gradient-soft/40 p-2">
      <p className="text-xs text-muted-foreground">
        Columnas de la tabla de participantes (ej: Nombre, Cédula, Cargo,
        Firma). Si una columna se llama &quot;Firma&quot; se firmará al
        diligenciar.
      </p>
      <div className="flex gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addColumn();
            }
          }}
          placeholder="Nombre de columna"
          className="h-8 text-xs flex-1"
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-8 px-2"
          onClick={addColumn}
        >
          <Plus className="size-3" />
        </Button>
      </div>
      {columns.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {columns.map((col) => (
            <Badge
              key={col}
              variant="secondary"
              className="bg-white text-xs gap-1 pr-1"
            >
              {col}
              <button
                type="button"
                onClick={() => removeColumn(col)}
                className="hover:text-destructive"
                aria-label={`Quitar ${col}`}
              >
                <X className="size-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}
      {columns.length === 0 && (
        <p className="text-xs text-amber-700 bg-amber-50 rounded px-2 py-1">
          Sin columnas. Agrega al menos una (ej: &quot;Nombre&quot;).
        </p>
      )}
    </div>
  );
}

// ============================================================
// Editor de preguntas para campo tipo "quiz"
// ============================================================
function QuizQuestionsEditor({
  questions,
  onChange,
}: {
  questions: QuizQuestion[];
  onChange: (qs: QuizQuestion[]) => void;
}) {
  function updateQuestion(idx: number, patch: Partial<QuizQuestion>) {
    const next = questions.map((q, i) => (i === idx ? { ...q, ...patch } : q));
    onChange(next);
  }

  function addQuestion() {
    onChange([
      ...questions,
      { prompt: "", options: ["", ""], correctIndex: 0 },
    ]);
  }

  function removeQuestion(idx: number) {
    onChange(questions.filter((_, i) => i !== idx));
  }

  function addOption(qIdx: number) {
    const q = questions[qIdx];
    if (!q) return;
    const newOptions = [...q.options, ""];
    updateQuestion(qIdx, { options: newOptions });
  }

  function updateOption(qIdx: number, optIdx: number, val: string) {
    const q = questions[qIdx];
    if (!q) return;
    const newOptions = q.options.map((o, i) => (i === optIdx ? val : o));
    updateQuestion(qIdx, { options: newOptions });
  }

  function removeOption(qIdx: number, optIdx: number) {
    const q = questions[qIdx];
    if (!q || q.options.length <= 2) return; // mínimo 2 opciones
    const newOptions = q.options.filter((_, i) => i !== optIdx);
    let newCorrect = q.correctIndex;
    if (optIdx === q.correctIndex) newCorrect = 0;
    else if (optIdx < q.correctIndex) newCorrect = q.correctIndex - 1;
    updateQuestion(qIdx, { options: newOptions, correctIndex: newCorrect });
  }

  function setCorrect(qIdx: number, optIdx: number) {
    updateQuestion(qIdx, { correctIndex: optIdx });
  }

  // Abre el selector de archivos para asociar una imagen a la pregunta.
  // Lee el archivo como data URL y lo guarda en `q.image`.
  function attachImage(qIdx: number) {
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
        const dataUrl = reader.result as string;
        updateQuestion(qIdx, { image: dataUrl });
        toast.success(`Imagen asociada a la pregunta ${qIdx + 1}`);
      };
      reader.onerror = () => toast.error("No se pudo leer la imagen");
      reader.readAsDataURL(file);
    };
    input.click();
  }

  function removeImage(qIdx: number) {
    updateQuestion(qIdx, { image: undefined });
  }

  // ---- Tipo de pregunta (opción múltiple / respuesta corta / Sí-No) ----
  function setKind(qIdx: number, kind: NonNullable<QuizQuestion["kind"]>) {
    const q = questions[qIdx];
    if (!q) return;
    if (kind === "short") {
      // Respuesta corta: sin opciones; conserva las respuestas aceptadas.
      updateQuestion(qIdx, { kind, options: [], correctIndex: 0 });
    } else if (kind === "yesno") {
      // Sí / No: opciones fijas ["Sí", "No"], correcta = "Sí".
      updateQuestion(qIdx, { kind, options: ["Sí", "No"], correctIndex: 0 });
    } else {
      const options = q.options.length >= 2 ? q.options : ["", "", ""];
      updateQuestion(qIdx, { kind, options, correctIndex: 0 });
    }
  }

  // ---- Valoración (puntos) de la pregunta ----
  function setValuation(qIdx: number, raw: string) {
    const parsed = parseFloat(raw.replace(",", "."));
    updateQuestion(qIdx, {
      valuation: raw.trim() === "" || isNaN(parsed) || parsed <= 0
        ? undefined
        : parsed,
    });
  }

  // ---- Respuestas aceptadas (pregunta de respuesta corta) ----
  // Se escriben separadas por coma: "bacterias, virus, hongos…"
  function setAcceptedAnswers(qIdx: number, raw: string) {
    const list = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    updateQuestion(qIdx, {
      acceptedAnswers: list.length > 0 ? list : undefined,
    });
  }

  // ---- Imagen por opción (ej: fotos de EPP en la pregunta 9) ----
  function attachOptionImage(qIdx: number, optIdx: number) {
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
        const dataUrl = reader.result as string;
        const q = questions[qIdx];
        if (!q) return;
        const imgs = [...(q.optionImages ?? [])];
        imgs[optIdx] = dataUrl;
        updateQuestion(qIdx, { optionImages: imgs });
        toast.success(`Imagen asociada a la opción ${LETTERS[optIdx]}`);
      };
      reader.onerror = () => toast.error("No se pudo leer la imagen");
      reader.readAsDataURL(file);
    };
    input.click();
  }

  function removeOptionImage(qIdx: number, optIdx: number) {
    const q = questions[qIdx];
    if (!q) return;
    const imgs = [...(q.optionImages ?? [])];
    imgs[optIdx] = undefined as unknown as string;
    // Si todas quedaron vacías, eliminar el arreglo por completo.
    const hasAny = imgs.some((v) => typeof v === "string" && v.startsWith("data:image/"));
    updateQuestion(qIdx, { optionImages: hasAny ? imgs : undefined });
  }

  const LETTERS = "abcdefghij";
  // Suma de las valoraciones (peso 1 para preguntas sin valoración):
  // la CALIFICACIÓN se normaliza contra esta suma → 100% con todo correcto.
  const totalValuation = questions.reduce(
    (sum, q) =>
      sum +
      (typeof q.valuation === "number" && q.valuation > 0 ? q.valuation : 1),
    0
  );
  const totalValuationText =
    Math.round(totalValuation * 10) % 10 === 0
      ? String(Math.round(totalValuation))
      : totalValuation.toFixed(1);

  return (
    <div className="space-y-2 rounded-md border border-[#C9D6E5] bg-brand-gradient-soft/40 p-2">
      <p className="text-xs text-muted-foreground">
        Preguntas del cuestionario. Marca con ✓ la opción correcta de cada
        pregunta y define su valoración en puntos: la CALIFICACIÓN es la suma
        de las valoraciones de las preguntas correctas contra la suma total
        (100% con todas correctas). Cada pregunta admite una imagen y cada
        opción también puede tener su imagen (ej: fotos de EPP).
      </p>

      {questions.length === 0 && (
        <p className="text-xs text-amber-700 bg-amber-50 rounded px-2 py-1">
          Aún no hay preguntas. Toca &quot;Añadir pregunta&quot; para crear la
          primera.
        </p>
      )}

      {questions.map((q, qIdx) => (
        <div
          key={qIdx}
          className="rounded-md border border-[#C9D6E5] bg-white p-2 space-y-1.5"
        >
          <div className="flex items-start gap-2">
            <span className="text-xs font-bold text-[#105090] mt-1.5 shrink-0">
              {qIdx + 1}.
            </span>
            <Textarea
              value={q.prompt}
              onChange={(e) => updateQuestion(qIdx, { prompt: e.target.value })}
              placeholder="Escribe la pregunta…"
              rows={2}
              className="text-xs flex-1"
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-destructive shrink-0"
              onClick={() => removeQuestion(qIdx)}
              aria-label={`Eliminar pregunta ${qIdx + 1}`}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>

          {/* Tipo de pregunta + valoración de la pregunta */}
          <div className="flex items-center gap-2 pl-4 flex-wrap">
            <select
              value={q.kind ?? "multiple"}
              onChange={(e) =>
                setKind(qIdx, e.target.value as NonNullable<QuizQuestion["kind"]>)
              }
              className="h-7 text-xs rounded-md border border-[#C9D6E5] bg-white px-1.5 focus:outline-none focus:border-[#105090]"
              aria-label={`Tipo de pregunta ${qIdx + 1}`}
            >
              <option value="multiple">Opción múltiple</option>
              <option value="short">Respuesta corta</option>
              <option value="yesno">Sí / No</option>
            </select>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              Valoración (pts):
              <Input
                type="number"
                min="0"
                step="0.1"
                value={q.valuation ?? ""}
                onChange={(e) => setValuation(qIdx, e.target.value)}
                placeholder="1"
                className="h-7 w-20 text-xs"
                aria-label={`Valoración de la pregunta ${qIdx + 1}`}
              />
            </label>
          </div>

          {q.image && q.image.startsWith("data:image/") && (
            <div className="pl-4 flex items-start gap-2 flex-wrap">
              <img
                src={q.image}
                alt={`Imagen asociada a pregunta ${qIdx + 1}`}
                className="rounded border border-[#C9D6E5] max-w-[160px] max-h-32 object-contain bg-gray-50"
                loading="lazy"
              />
              <div className="flex flex-col gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-[#105090]"
                  onClick={() => attachImage(qIdx)}
                  title="Reemplazar imagen"
                >
                  <ImageIcon className="size-3" />
                  Cambiar imagen
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-destructive"
                  onClick={() => removeImage(qIdx)}
                  title="Quitar imagen de esta pregunta"
                >
                  <X className="size-3" />
                  Quitar imagen
                </Button>
              </div>
            </div>
          )}

          {q.kind === "short" ? (
            // ---- Respuesta corta: respuestas válidas (se comparan sin
            // tildes ni mayúsculas) para la calificación automática ----
            <div className="space-y-1 pl-4">
              <p className="text-xs text-muted-foreground">
                Respuestas válidas separadas por coma. La respuesta del
                participante se compara sin tildes ni mayúsculas y suma la
                valoración si coincide con alguna:
              </p>
              <Textarea
                value={(q.acceptedAnswers ?? []).join(", ")}
                onChange={(e) => setAcceptedAnswers(qIdx, e.target.value)}
                placeholder="Ej: bacterias, virus, hongos, parásitos, endotoxinas"
                rows={2}
                className="text-xs"
              />
              {!q.image ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs text-[#105090]"
                  onClick={() => attachImage(qIdx)}
                  title="Asociar una imagen a esta pregunta (se mostrará al diligenciar y en el PDF)"
                >
                  <ImageIcon className="size-3" />
                  Asociar imagen
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-[#105090]"
                    onClick={() => attachImage(qIdx)}
                    title="Reemplazar la imagen de esta pregunta"
                  >
                    <ImageIcon className="size-3" />
                    Cambiar imagen
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-destructive"
                    onClick={() => removeImage(qIdx)}
                    title="Quitar la imagen de esta pregunta"
                  >
                    <X className="size-3" />
                    Quitar imagen
                  </Button>
                </>
              )}
            </div>
          ) : (
            // ---- Opción múltiple / Sí-No: opciones con imagen y correcta ----
            <div className="space-y-1 pl-4">
              {q.options.map((opt, optIdx) => {
                const isCorrect = q.correctIndex === optIdx;
                const optImg = q.optionImages?.[optIdx];
                const isMultiple = (q.kind ?? "multiple") === "multiple";
                return (
                  <div key={optIdx} className="space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCorrect(qIdx, optIdx)}
                        className={`shrink-0 size-6 rounded-full flex items-center justify-center text-[11px] font-bold border transition-colors ${
                          isCorrect
                            ? "bg-green-600 text-white border-green-600"
                            : "bg-white text-muted-foreground border-[#C9D6E5] hover:border-green-500"
                        }`}
                        aria-label={`Marcar opción ${LETTERS[optIdx]} como correcta`}
                        title={isCorrect ? "Respuesta correcta" : "Marcar como correcta"}
                      >
                        {isCorrect ? <CheckCircle2 className="size-3.5" /> : LETTERS[optIdx]}
                      </button>
                      <Input
                        value={opt}
                        onChange={(e) => updateOption(qIdx, optIdx, e.target.value)}
                        placeholder={`Opción ${LETTERS[optIdx]}`}
                        className="h-7 text-xs flex-1"
                      />
                      {q.options.length > 2 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-1.5 text-destructive shrink-0"
                          onClick={() => removeOption(qIdx, optIdx)}
                          aria-label={`Quitar opción ${LETTERS[optIdx]}`}
                        >
                          <X className="size-3" />
                        </Button>
                      )}
                    </div>
                    {/* Imagen de la opción (solo opción múltiple):
                        se muestra al lado de la opción en el PDF. */}
                    {isMultiple && (
                      <div className="flex items-center gap-2 pl-8">
                        {optImg && optImg.startsWith("data:image/") && (
                          <img
                            src={optImg}
                            alt={`Imagen opción ${LETTERS[optIdx]}`}
                            className="rounded border border-[#C9D6E5] max-h-16 max-w-[110px] object-contain bg-gray-50"
                            loading="lazy"
                          />
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-6 px-2 text-[11px] text-[#105090]"
                          onClick={() => attachOptionImage(qIdx, optIdx)}
                          title="Cargar la imagen de esta opción (aparece al lado de la opción en el PDF)"
                        >
                          <ImageIcon className="size-3" />
                          {optImg ? "Cambiar imagen" : "Imagen de la opción"}
                        </Button>
                        {optImg && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-[11px] text-destructive"
                            onClick={() => removeOptionImage(qIdx, optIdx)}
                          >
                            <X className="size-3" />
                            Quitar
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs text-[#105090]"
                  onClick={() => addOption(qIdx)}
                  disabled={q.options.length >= 10}
                >
                  <Plus className="size-3" />
                  Añadir opción
                </Button>
                {!q.image && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-[#105090]"
                    onClick={() => attachImage(qIdx)}
                    title="Asociar una imagen a esta pregunta (se mostrará al diligenciar)"
                  >
                    <ImageIcon className="size-3" />
                    Asociar imagen
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      ))}

      <div className="flex items-center gap-2">
        <Badge variant="secondary" className="text-[10px] shrink-0">
          Suma valoraciones: {totalValuationText} pts
        </Badge>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="w-full h-8 border border-dashed border-[#7090D0] text-[#105090]"
          onClick={addQuestion}
        >
          <Plus className="size-3.5" />
          Añadir pregunta
        </Button>
      </div>
    </div>
  );
}
