"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import {
  Folder as FolderIcon,
  FolderOpen,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Folder } from "@/lib/types";

/**
 * Grid de carpetas con el diseño de la imagen de referencia
 * (upload/Estructura formularios.jpeg): tiles cuadrados azules #00409A
 * con icono de carpeta blanco, badge con el número de elementos y la
 * etiqueta debajo del tile. Al hacer clic la carpeta se despliega y
 * muestra sus elementos vía `renderItems(folderId)`.
 *
 * Reglas de las acciones:
 *  - Agregar carpeta: siempre disponible (tile punteado al final).
 *  - Modificar / Eliminar: SOLO si la carpeta está vacía (sin plantillas
 *    y sin formularios). La guardia definitiva vive en el servidor.
 */
export function FolderGrid({
  folders,
  counts,
  isLocked,
  expandedId,
  onToggle,
  onAdd,
  onRename,
  onDelete,
  renderItems,
  itemsEmptyLabel = "No hay elementos en esta carpeta",
}: {
  folders: Folder[];
  /** Número de elementos por carpeta (badge del tile). */
  counts: Record<string, number>;
  /** true si la carpeta NO está vacía (bloquea Modificar/Eliminar). */
  isLocked: (folderId: string) => boolean;
  expandedId: string | null;
  onToggle: (folderId: string) => void;
  onAdd: (name: string) => Promise<boolean>;
  onRename: (folderId: string, name: string) => Promise<boolean>;
  onDelete: (folderId: string) => Promise<boolean>;
  renderItems: (folderId: string) => ReactNode;
  itemsEmptyLabel?: string;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<"add" | "rename">("add");
  const [nameValue, setNameValue] = useState("");
  const [renameTarget, setRenameTarget] = useState<Folder | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Folder | null>(null);

  const expandedFolder = folders.find((f) => f.id === expandedId) ?? null;

  function openAddDialog() {
    setDialogMode("add");
    setRenameTarget(null);
    setNameValue("");
    setDialogOpen(true);
  }

  function openRenameDialog(folder: Folder) {
    setDialogMode("rename");
    setRenameTarget(folder);
    setNameValue(folder.name);
    setDialogOpen(true);
  }

  async function handleSaveName() {
    const name = nameValue.trim();
    if (!name) {
      toast.error("El nombre de la carpeta es obligatorio");
      return;
    }
    setSaving(true);
    const ok =
      dialogMode === "add"
        ? await onAdd(name)
        : renameTarget
          ? await onRename(renameTarget.id, name)
          : false;
    setSaving(false);
    if (ok) {
      setDialogOpen(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    const ok = await onDelete(deleteTarget.id);
    setSaving(false);
    if (ok) {
      toast.success("Carpeta eliminada");
      setDeleteTarget(null);
    }
  }

  return (
    <section className="space-y-3">
      {/* ===== Tiles de carpetas (diseño de la imagen) ===== */}
      <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
        {folders.map((folder) => {
          const count = counts[folder.id] ?? 0;
          const expanded = folder.id === expandedId;
          return (
            <button
              key={folder.id}
              type="button"
              onClick={() => onToggle(folder.id)}
              className="flex flex-col items-center gap-2 group focus:outline-none"
              aria-expanded={expanded}
            >
              <div
                className={[
                  "relative w-full max-w-16 sm:max-w-20 aspect-square rounded-2xl bg-[#00409A] flex items-center justify-center shadow-md transition-all",
                  expanded
                    ? "ring-4 ring-[#00409A]/30 scale-105"
                    : "group-hover:scale-105 group-active:scale-95",
                ].join(" ")}
              >
                {expanded ? (
                  <FolderOpen className="size-7 sm:size-8 text-white" strokeWidth={1.8} />
                ) : (
                  <FolderIcon className="size-7 sm:size-8 text-white" strokeWidth={1.8} />
                )}
                {/* Badge con el número de elementos */}
                <span className="absolute -top-1 -right-1 min-w-5 h-5 rounded-full bg-[#F5B301] text-[#1A1A2E] text-[10px] font-bold flex items-center justify-center px-1 shadow">
                  {count}
                </span>
              </div>
              <span className="text-[11px] sm:text-xs font-semibold text-brand-ink text-center leading-tight line-clamp-2 w-full">
                {folder.name}
              </span>
            </button>
          );
        })}

        {/* Tile "Agregar carpeta": siempre disponible */}
        <button
          type="button"
          onClick={openAddDialog}
          className="flex flex-col items-center gap-2 group focus:outline-none"
        >
          <div className="w-full max-w-16 sm:max-w-20 aspect-square rounded-2xl border-2 border-dashed border-[#00409A]/40 flex items-center justify-center transition-all group-hover:scale-105 group-active:scale-95 group-hover:bg-[#00409A]/5">
            <Plus className="size-6 sm:size-7 text-[#00409A]" strokeWidth={2} />
          </div>
          <span className="text-[11px] sm:text-xs font-semibold text-[#00409A] text-center leading-tight">
            Agregar carpeta
          </span>
        </button>
      </div>

      {/* ===== Contenido desplegado de la carpeta ===== */}
      {expandedFolder && (
        <div className="rounded-2xl border bg-white shadow-sm overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3 bg-[#E1EBFA] border-b border-[#C6D6EF] flex-wrap">
            <FolderOpen className="size-5 text-[#00409A] shrink-0" />
            <p className="font-semibold text-[#1A1A2E] text-sm flex-1 min-w-0 truncate">
              {expandedFolder.name}
            </p>
            {/* Modificar / Eliminar: solo si la carpeta está vacía */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5"
              disabled={isLocked(expandedFolder.id)}
              onClick={() => openRenameDialog(expandedFolder)}
            >
              <Pencil className="size-3.5" />
              Modificar
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-destructive border-destructive/40 hover:bg-destructive/10"
              disabled={isLocked(expandedFolder.id)}
              onClick={() => setDeleteTarget(expandedFolder)}
            >
              <Trash2 className="size-3.5" />
              Eliminar
            </Button>
          </div>
          <div className="p-3">
            {(counts[expandedFolder.id] ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">
                {itemsEmptyLabel}
              </p>
            ) : (
              renderItems(expandedFolder.id)
            )}
          </div>
          {isLocked(expandedFolder.id) && (
            <p className="text-[11px] text-muted-foreground px-4 pb-3 -mt-1">
              Modificar y Eliminar solo están disponibles cuando la carpeta está
              vacía.
            </p>
          )}
        </div>
      )}

      {/* ===== Diálogo Agregar / Modificar carpeta ===== */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {dialogMode === "add" ? "Agregar carpeta" : "Modificar carpeta"}
            </DialogTitle>
            <DialogDescription>
              {dialogMode === "add"
                ? "Crea una nueva carpeta para organizar los documentos."
                : "Cambia el nombre de la carpeta. Solo se pueden modificar carpetas vacías."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="folder-name-input">Nombre de la carpeta</Label>
            <Input
              id="folder-name-input"
              value={nameValue}
              onChange={(e) => setNameValue(e.target.value)}
              placeholder="Ej. Comités SG-SST"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSaveName();
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSaveName} disabled={saving}>
              {dialogMode === "add" ? "Agregar" : "Guardar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== Confirmación de eliminación ===== */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(v) => !v && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar la carpeta?</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminará la carpeta &quot;{deleteTarget?.name}&quot;. Esta acción no
              se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                handleConfirmDelete();
              }}
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
