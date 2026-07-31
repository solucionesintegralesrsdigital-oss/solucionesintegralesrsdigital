"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { SharedDataBanner } from "@/components/ui/shared-data-banner";
import { ClipboardList, Plus, Trash2, Pencil } from "lucide-react";
import { toast } from "sonner";
import type { Activity } from "@/lib/types";

const COLOR_OPTIONS = [
  "#105090",
  "#1050B0",
  "#7090D0",
  "#307090",
  "#8E44AD",
  "#16A085",
  "#E67E22",
  "#C0392B",
];

export function ActivitiesView() {
  const activities = useStore((s) => s.activities);
  const addActivity = useStore((s) => s.addActivity);
  const updateActivity = useStore((s) => s.updateActivity);
  const removeActivity = useStore((s) => s.removeActivity);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Activity | null>(null);

  return (
    <div className="space-y-4">
      <header className="px-1">
        <h2 className="text-xl font-bold text-brand-ink">Actividades</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Define las actividades o procesos que se relacionan con los
          formularios (ej. Inspección, Mantenimiento, Auditoría).
        </p>
      </header>

      <SharedDataBanner entity="actividades" />

      <Button
        onClick={() => {
          setEditing(null);
          setOpen(true);
        }}
        className="w-full bg-brand-gradient text-white shadow-md"
        size="lg"
      >
        <Plus className="size-5" />
        Agregar actividad
      </Button>

      {activities.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="space-y-3">
          {activities.map((a) => (
            <Card
              key={a.id}
              className="p-4 flex items-start gap-3 border-l-4"
              style={{ borderLeftColor: a.color ?? "#105090" }}
            >
              <div
                className="size-10 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                style={{ backgroundColor: (a.color ?? "#105090") + "20" }}
              >
                <ClipboardList
                  className="size-5"
                  style={{ color: a.color ?? "#105090" }}
                />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold truncate">{a.name}</p>
                {a.description && (
                  <p className="text-sm text-muted-foreground line-clamp-2 mt-0.5">
                    {a.description}
                  </p>
                )}
                <p className="text-xs text-muted-foreground mt-1">
                  {new Date(a.createdAt).toLocaleDateString("es-CO")}
                </p>
              </div>
              <div className="flex flex-col gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 px-2"
                  onClick={() => {
                    setEditing(a);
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
                        ¿Eliminar actividad?
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        Se eliminará <b>{a.name}</b>. Esta acción no se puede
                        deshacer.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancelar</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={async () => {
                          const ok = await removeActivity(a.id);
                          if (ok) {
                            toast.success("Actividad eliminada");
                          } else {
                            toast.error("No se pudo eliminar la actividad");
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
          ))}
        </div>
      )}

      <ActivityDialog
        open={open}
        onOpenChange={setOpen}
        editing={editing}
        onSubmit={async (values) => {
          if (editing) {
            const ok = await updateActivity(editing.id, values);
            if (ok) {
              toast.success("Actividad actualizada");
              setOpen(false);
            } else {
              toast.error("No se pudo actualizar la actividad");
            }
          } else {
            const created = await addActivity(values);
            if (created) {
              toast.success("Actividad registrada");
              setOpen(false);
            } else {
              toast.error("No se pudo registrar la actividad");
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
      <ClipboardList className="size-12 mx-auto text-[#7090D0] mb-3" />
      <p className="font-medium text-brand-ink">Sin actividades registradas</p>
      <p className="text-sm text-muted-foreground mt-1">
        Toca <b>Agregar actividad</b> para crear la primera.
      </p>
    </div>
  );
}

function ActivityDialog({
  open,
  onOpenChange,
  editing,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editing: Activity | null;
  onSubmit: (values: {
    name: string;
    description?: string;
    color?: string;
  }) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(COLOR_OPTIONS[0]);

  function syncFromEditing() {
    if (editing) {
      setName(editing.name);
      setDescription(editing.description ?? "");
      setColor(editing.color ?? COLOR_OPTIONS[0]);
    } else {
      setName("");
      setDescription("");
      setColor(COLOR_OPTIONS[0]);
    }
  }

  // Sincroniza el formulario cuando se abre el diálogo o cambia el registro
  // a editar. El callback onOpenChange de Radix NO se dispara cuando el
  // padre llama a setOpen(true) programáticamente, por eso usamos useEffect.
  useEffect(() => {
    if (open) syncFromEditing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("El nombre es obligatorio");
      return;
    }
    onSubmit({
      name: name.trim(),
      description: description.trim() || undefined,
      color,
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {editing ? "Editar actividad" : "Nueva actividad"}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="act-name">Nombre *</Label>
            <Input
              id="act-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Inspección de seguridad"
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="act-desc">Descripción</Label>
            <Textarea
              id="act-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe brevemente esta actividad…"
              rows={3}
            />
          </div>
          <div className="space-y-2">
            <Label>Color identificador</Label>
            <div className="flex flex-wrap gap-2">
              {COLOR_OPTIONS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`size-8 rounded-full border-2 transition-transform ${
                    color === c
                      ? "border-brand-ink scale-110 ring-2 ring-offset-1"
                      : "border-white"
                  }`}
                  style={{ backgroundColor: c }}
                  onClick={() => setColor(c)}
                  aria-label={`Color ${c}`}
                />
              ))}
            </div>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancelar
              </Button>
            </DialogClose>
            <Button type="submit" className="bg-brand-gradient text-white">
              {editing ? "Guardar cambios" : "Crear actividad"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
