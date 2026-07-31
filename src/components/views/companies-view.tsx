"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { Building2, ImagePlus, Plus, Trash2, Pencil } from "lucide-react";
import { toast } from "sonner";
import type { Company } from "@/lib/types";

export function CompaniesView() {
  const companies = useStore((s) => s.companies);
  const addCompany = useStore((s) => s.addCompany);
  const updateCompany = useStore((s) => s.updateCompany);
  const removeCompany = useStore((s) => s.removeCompany);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Company | null>(null);

  function handleOpenCreate() {
    setEditing(null);
    setOpen(true);
  }
  function handleOpenEdit(c: Company) {
    setEditing(c);
    setOpen(true);
  }

  return (
    <div className="space-y-4">
      <header className="px-1">
        <h2 className="text-xl font-bold text-brand-ink">Empresas</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Registra las empresas que usarás al diligenciar formularios. Puedes
          adjuntar el logo de cada empresa.
        </p>
      </header>

      <SharedDataBanner entity="empresas" />

      <Button
        onClick={handleOpenCreate}
        className="w-full bg-brand-gradient text-white shadow-md"
        size="lg"
      >
        <Plus className="size-5" />
        Agregar empresa
      </Button>

      {companies.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="space-y-3">
          {companies.map((c) => (
            <Card
              key={c.id}
              className="p-4 flex items-center gap-3 border-l-4 border-l-[#105090]"
            >
              <div className="size-12 rounded-lg bg-brand-gradient-soft flex items-center justify-center overflow-hidden shrink-0">
                {c.logoDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={c.logoDataUrl}
                    alt={c.name}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <Building2 className="size-6 text-[#105090]" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold truncate">{c.name}</p>
                {c.nit && (
                  <p className="text-xs text-muted-foreground">NIT: {c.nit}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  {new Date(c.createdAt).toLocaleDateString("es-CO")}
                </p>
              </div>
              <div className="flex flex-col gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 px-2"
                  onClick={() => handleOpenEdit(c)}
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
                      <AlertDialogTitle>¿Eliminar empresa?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Se eliminará <b>{c.name}</b>. Esta acción no se puede
                        deshacer.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancelar</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={async () => {
                          const ok = await removeCompany(c.id);
                          if (ok) {
                            toast.success("Empresa eliminada");
                          } else {
                            toast.error("No se pudo eliminar la empresa");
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

      <CompanyDialog
        open={open}
        onOpenChange={setOpen}
        editing={editing}
        onSubmit={async (values) => {
          if (editing) {
            const ok = await updateCompany(editing.id, values);
            if (ok) {
              toast.success("Empresa actualizada");
              setOpen(false);
            } else {
              toast.error("No se pudo actualizar la empresa");
            }
          } else {
            const created = await addCompany(values);
            if (created) {
              toast.success("Empresa registrada");
              setOpen(false);
            } else {
              toast.error("No se pudo registrar la empresa");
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
      <Building2 className="size-12 mx-auto text-[#7090D0] mb-3" />
      <p className="font-medium text-brand-ink">Sin empresas registradas</p>
      <p className="text-sm text-muted-foreground mt-1">
        Toca <b>Agregar empresa</b> para crear la primera.
      </p>
    </div>
  );
}

function CompanyDialog({
  open,
  onOpenChange,
  editing,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editing: Company | null;
  onSubmit: (values: {
    name: string;
    logoDataUrl: string | null;
    nit?: string;
  }) => void;
}) {
  const [name, setName] = useState("");
  const [nit, setNit] = useState("");
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);

  function syncFromEditing() {
    if (editing) {
      setName(editing.name);
      setNit(editing.nit ?? "");
      setLogoDataUrl(editing.logoDataUrl);
    } else {
      setName("");
      setNit("");
      setLogoDataUrl(null);
    }
    setLogoError(null);
  }

  // Sincroniza el formulario cuando se abre el diálogo o cambia el registro
  // a editar. El callback onOpenChange de Radix NO se dispara cuando el
  // padre llama a setOpen(true) programáticamente, por eso usamos useEffect.
  useEffect(() => {
    if (open) syncFromEditing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing]);

  function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setLogoError("El archivo debe ser una imagen");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setLogoError("La imagen no debe superar 2 MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setLogoDataUrl(reader.result as string);
      setLogoError(null);
    };
    reader.readAsDataURL(file);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("El nombre es obligatorio");
      return;
    }
    onSubmit({ name: name.trim(), nit: nit.trim() || undefined, logoDataUrl });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {editing ? "Editar empresa" : "Nueva empresa"}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label>Logo de la empresa</Label>
            <div className="flex items-center gap-3">
              <div className="size-20 rounded-xl bg-brand-gradient-soft border border-[#C9D6E5] flex items-center justify-center overflow-hidden">
                {logoDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={logoDataUrl}
                    alt="Logo"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <ImagePlus className="size-6 text-[#7090D0]" />
                )}
              </div>
              <div className="flex-1 space-y-1">
                <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer text-[#1050B0]">
                  <ImagePlus className="size-4" />
                  Subir imagen
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={handleLogoChange}
                  />
                </label>
                {logoDataUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-destructive"
                    onClick={() => setLogoDataUrl(null)}
                  >
                    Quitar
                  </Button>
                )}
                <p className="text-xs text-muted-foreground">
                  PNG o JPG, máx 2 MB
                </p>
              </div>
            </div>
            {logoError && (
              <p className="text-xs text-destructive">{logoError}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="co-name">Nombre *</Label>
            <Input
              id="co-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Soluciones S.A.S."
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="co-nit">NIT / Identificación</Label>
            <Input
              id="co-nit"
              value={nit}
              onChange={(e) => setNit(e.target.value)}
              placeholder="Ej. 900.123.456-7"
            />
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancelar
              </Button>
            </DialogClose>
            <Button type="submit" className="bg-brand-gradient text-white">
              {editing ? "Guardar cambios" : "Crear empresa"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
