"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Users,
  UserPlus,
  Pencil,
  Trash2,
  Search,
  Shield,
  Mail,
  User as UserIcon,
  Loader2,
  Circle,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth, type AuthUser } from "@/hooks/use-auth";

// ============================================================
// Tipos locales
// ============================================================
type ManagedUser = {
  id: string;
  username: string;
  fullName: string;
  email: string;
  photoUrl: string | null;
  role: "ADMINISTRADOR" | "GESTOR";
  status: "ACTIVO" | "INACTIVO";
  createdAt: string;
  updatedAt?: string;
};

type FormState = {
  username: string;
  fullName: string;
  email: string;
  password: string;
  photoUrl: string;
  role: "ADMINISTRADOR" | "GESTOR";
  status: "ACTIVO" | "INACTIVO";
};

const EMPTY_FORM: FormState = {
  username: "",
  fullName: "",
  email: "",
  password: "",
  photoUrl: "",
  role: "GESTOR",
  status: "ACTIVO",
};

// ============================================================
// Vista principal
// ============================================================
export function UsersView() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ManagedUser | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/users", { credentials: "same-origin" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Error al cargar usuarios");
        setUsers([]);
        return;
      }
      setUsers(data.users ?? []);
    } catch (e: any) {
      setError(e?.message ?? "Error de red");
      setUsers([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  // Filtrado en cliente por search
  const filtered = users.filter((u) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      u.username.toLowerCase().includes(q) ||
      u.fullName.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q) ||
      u.status.toLowerCase().includes(q)
    );
  });

  const stats = {
    total: users.length,
    admins: users.filter((u) => u.role === "ADMINISTRADOR").length,
    gestores: users.filter((u) => u.role === "GESTOR").length,
    activos: users.filter((u) => u.status === "ACTIVO").length,
  };

  function handleOpenCreate() {
    setEditing(null);
    setDialogOpen(true);
  }
  function handleOpenEdit(u: ManagedUser) {
    setEditing(u);
    setDialogOpen(true);
  }

  async function handleToggleStatus(u: ManagedUser) {
    const newStatus = u.status === "ACTIVO" ? "INACTIVO" : "ACTIVO";
    try {
      const res = await fetch(`/api/users/${u.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ status: newStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "No se pudo cambiar el estado");
        return;
      }
      toast.success(`Usuario ${newStatus === "ACTIVO" ? "activado" : "desactivado"}`);
      setUsers((prev) =>
        prev.map((x) => (x.id === u.id ? { ...x, status: newStatus } : x))
      );
    } catch (e: any) {
      toast.error(e?.message ?? "Error de red");
    }
  }

  async function handleDelete(u: ManagedUser) {
    try {
      const res = await fetch(`/api/users/${u.id}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "No se pudo eliminar");
        return;
      }
      toast.success("Usuario eliminado");
      setUsers((prev) => prev.filter((x) => x.id !== u.id));
    } catch (e: any) {
      toast.error(e?.message ?? "Error de red");
    }
  }

  async function handleSubmit(form: FormState, isEdit: boolean, id?: string) {
    const payload: Record<string, unknown> = { ...form };
    if (isEdit && !form.password) {
      // No cambiar contraseña si viene vacía en edición
      delete payload.password;
    }
    if (!form.photoUrl) {
      payload.photoUrl = null;
    }

    const url = isEdit ? `/api/users/${id}` : "/api/users";
    const method = isEdit ? "PATCH" : "POST";
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.fieldErrors) {
        // Devolver errores por campo para que el dialog los muestre
        const err = new Error("Validación fallida") as any;
        err.fieldErrors = data.fieldErrors;
        throw err;
      }
      throw new Error(data.error ?? "Error al guardar");
    }
    toast.success(isEdit ? "Usuario actualizado" : "Usuario creado");
    await loadUsers();
    setDialogOpen(false);
  }

  return (
    <div className="space-y-4">
      <header className="px-1">
        <h2 className="text-xl font-bold text-brand-ink">Usuarios</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Administra los usuarios que pueden acceder a R&S DIGITAL. Solo los
          administradores pueden crear, editar o eliminar usuarios.
        </p>
      </header>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-2">
        <StatCard label="Total" value={stats.total} color="#105090" />
        <StatCard label="Admins" value={stats.admins} color="#B45309" />
        <StatCard label="Gestores" value={stats.gestores} color="#0E7490" />
        <StatCard label="Activos" value={stats.activos} color="#15803D" />
      </div>

      {/* Search + Add */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar usuario, nombre, correo…"
            className="pl-9"
          />
        </div>
        <Button
          onClick={handleOpenCreate}
          className="bg-brand-gradient text-white shadow-md shrink-0"
        >
          <UserPlus className="size-4" />
          Nuevo
        </Button>
      </div>

      {/* List */}
      {loading ? (
        <div className="py-12 flex flex-col items-center gap-2 text-muted-foreground">
          <Loader2 className="size-6 animate-spin" />
          <p className="text-sm">Cargando usuarios…</p>
        </div>
      ) : error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          {error}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState hasUsers={users.length > 0} />
      ) : (
        <div className="space-y-2">
          {filtered.map((u) => (
            <UserCard
              key={u.id}
              user={u}
              isSelf={currentUser?.id === u.id}
              onEdit={() => handleOpenEdit(u)}
              onToggleStatus={() => handleToggleStatus(u)}
              onDelete={() => handleDelete(u)}
            />
          ))}
        </div>
      )}

      {/* Dialog crear/editar */}
      <UserDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        onSubmit={handleSubmit}
      />
    </div>
  );
}

// ============================================================
// Sub-componentes
// ============================================================
function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <Card className="p-2 text-center">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold">
        {label}
      </p>
      <p className="text-xl font-bold" style={{ color }}>
        {value}
      </p>
    </Card>
  );
}

function EmptyState({ hasUsers }: { hasUsers: boolean }) {
  return (
    <div className="text-center py-12 px-4 rounded-xl border-2 border-dashed border-[#C9D6E5] bg-white/50">
      <Users className="size-12 mx-auto text-[#7090D0] mb-3" />
      <p className="font-medium text-brand-ink">
        {hasUsers ? "Sin resultados" : "Sin usuarios registrados"}
      </p>
      <p className="text-sm text-muted-foreground mt-1">
        {hasUsers
          ? "Prueba con otros términos de búsqueda."
          : "Toca Nuevo para crear el primer usuario."}
      </p>
    </div>
  );
}

function UserCard({
  user,
  isSelf,
  onEdit,
  onToggleStatus,
  onDelete,
}: {
  user: ManagedUser;
  isSelf: boolean;
  onEdit: () => void;
  onToggleStatus: () => void;
  onDelete: () => void;
}) {
  const isAdmin = user.role === "ADMINISTRADOR";
  const isActive = user.status === "ACTIVO";
  return (
    <Card className="p-3 flex items-center gap-3 border-l-4 border-l-[#105090]">
      {/* Avatar */}
      <div className="size-11 rounded-full bg-brand-gradient-soft flex items-center justify-center overflow-hidden shrink-0">
        {user.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={user.photoUrl}
            alt={user.fullName}
            className="w-full h-full object-cover"
          />
        ) : (
          <UserIcon className="size-5 text-[#105090]" />
        )}
      </div>
      {/* Info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <p className="font-semibold truncate">{user.fullName}</p>
          {isSelf && (
            <Badge variant="outline" className="text-[9px] py-0 px-1.5 h-4">
              Tú
            </Badge>
          )}
        </div>
        <p className="text-xs text-muted-foreground truncate flex items-center gap-1">
          <span className="font-mono">@{user.username}</span>
        </p>
        <p className="text-xs text-muted-foreground truncate flex items-center gap-1">
          <Mail className="size-3" />
          {user.email}
        </p>
        <div className="flex items-center gap-2 mt-1">
          <Badge
            className={`text-[10px] py-0 px-1.5 h-4 ${
              isAdmin
                ? "bg-amber-100 text-amber-900 hover:bg-amber-100"
                : "bg-sky-100 text-sky-900 hover:bg-sky-100"
            }`}
          >
            <Shield className="size-2.5 mr-0.5" />
            {isAdmin ? "Admin" : "Gestor"}
          </Badge>
          <Badge
            className={`text-[10px] py-0 px-1.5 h-4 ${
              isActive
                ? "bg-green-100 text-green-900 hover:bg-green-100"
                : "bg-red-100 text-red-900 hover:bg-red-100"
            }`}
          >
            <Circle
              className={`size-2 mr-0.5 ${
                isActive ? "fill-green-600 text-green-600" : "fill-red-500 text-red-500"
              }`}
            />
            {isActive ? "Activo" : "Inactivo"}
          </Badge>
        </div>
      </div>
      {/* Acciones */}
      <div className="flex flex-col gap-1">
        <Button
          size="sm"
          variant="ghost"
          className="h-8 px-2"
          onClick={onEdit}
          aria-label="Editar"
        >
          <Pencil className="size-4" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className={`h-8 px-2 ${isActive ? "text-amber-600 hover:text-amber-700" : "text-green-600 hover:text-green-700"}`}
          onClick={onToggleStatus}
          disabled={isSelf}
          aria-label="Cambiar estado"
          title={isSelf ? "No puedes cambiar tu propio estado" : "Cambiar estado"}
        >
          <Circle className={`size-4 ${isActive ? "fill-amber-500 text-amber-500" : "fill-green-500 text-green-500"}`} />
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-destructive hover:text-destructive"
              disabled={isSelf}
              aria-label="Eliminar"
              title={isSelf ? "No puedes eliminar tu propia cuenta" : "Eliminar"}
            >
              <Trash2 className="size-4" />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>¿Eliminar usuario?</AlertDialogTitle>
              <AlertDialogDescription>
                Se eliminará a <b>{user.fullName}</b> (@{user.username}). Esta
                acción no se puede deshacer.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                onClick={onDelete}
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
}

// ============================================================
// Dialog de creación/edición
// ============================================================
function UserDialog({
  open,
  onOpenChange,
  editing,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editing: ManagedUser | null;
  onSubmit: (
    form: FormState,
    isEdit: boolean,
    id?: string
  ) => Promise<void>;
}) {
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const isEdit = !!editing;

  // Sincronizar form cuando se abre el dialog o cambia editing
  useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({
        username: editing.username,
        fullName: editing.fullName,
        email: editing.email,
        password: "", // vacío = no cambiar
        photoUrl: editing.photoUrl ?? "",
        role: editing.role,
        status: editing.status,
      });
    } else {
      setForm(EMPTY_FORM);
    }
    setErrors({});
  }, [open, editing]);

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    if (errors[key]) {
      setErrors((e) => {
        const next = { ...e };
        delete next[key];
        return next;
      });
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setSaving(true);
    try {
      await onSubmit(form, isEdit, editing?.id);
    } catch (err: any) {
      if (err?.fieldErrors) {
        setErrors(err.fieldErrors);
      } else {
        toast.error(err?.message ?? "Error al guardar");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? "Editar usuario" : "Nuevo usuario"}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Modifica los datos del usuario. Deja la contraseña vacía para no cambiarla."
              : "Completa los datos del nuevo usuario."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3">
          {/* Usuario */}
          <div className="space-y-1.5">
            <Label htmlFor="u-username">
              Usuario <span className="text-destructive">*</span>
            </Label>
            <Input
              id="u-username"
              value={form.username}
              onChange={(e) => setField("username", e.target.value)}
              placeholder="jperez"
              autoCapitalize="none"
              autoCorrect="off"
            />
            {errors.username && (
              <p className="text-xs text-destructive">{errors.username}</p>
            )}
          </div>

          {/* Nombre completo */}
          <div className="space-y-1.5">
            <Label htmlFor="u-fullname">
              Nombre completo <span className="text-destructive">*</span>
            </Label>
            <Input
              id="u-fullname"
              value={form.fullName}
              onChange={(e) => setField("fullName", e.target.value)}
              placeholder="Juan Pérez"
            />
            {errors.fullName && (
              <p className="text-xs text-destructive">{errors.fullName}</p>
            )}
          </div>

          {/* Correo */}
          <div className="space-y-1.5">
            <Label htmlFor="u-email">
              Correo <span className="text-destructive">*</span>
            </Label>
            <Input
              id="u-email"
              type="email"
              value={form.email}
              onChange={(e) => setField("email", e.target.value)}
              placeholder="juan@empresa.com"
              autoCapitalize="none"
              autoCorrect="off"
            />
            {errors.email && (
              <p className="text-xs text-destructive">{errors.email}</p>
            )}
          </div>

          {/* Contraseña */}
          <div className="space-y-1.5">
            <Label htmlFor="u-password">
              Contraseña{" "}
              {isEdit ? (
                <span className="text-xs text-muted-foreground font-normal">
                  (vacío = no cambiar)
                </span>
              ) : (
                <span className="text-destructive">*</span>
              )}
            </Label>
            <Input
              id="u-password"
              type="password"
              value={form.password}
              onChange={(e) => setField("password", e.target.value)}
              placeholder={isEdit ? "••••••••" : "Mínimo 8 caracteres"}
              autoCapitalize="none"
              autoCorrect="off"
            />
            {errors.password && (
              <p className="text-xs text-destructive">{errors.password}</p>
            )}
          </div>

          {/* Foto URL (opcional) */}
          <div className="space-y-1.5">
            <Label htmlFor="u-photo">
              Foto URL{" "}
              <span className="text-xs text-muted-foreground font-normal">
                (opcional)
              </span>
            </Label>
            <Input
              id="u-photo"
              value={form.photoUrl}
              onChange={(e) => setField("photoUrl", e.target.value)}
              placeholder="https://…/foto.jpg"
              autoCapitalize="none"
              autoCorrect="off"
            />
          </div>

          {/* Perfil + Estado */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Perfil</Label>
              <Select
                value={form.role}
                onValueChange={(v) => setField("role", v as FormState["role"])}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ADMINISTRADOR">Administrador</SelectItem>
                  <SelectItem value="GESTOR">Gestor</SelectItem>
                </SelectContent>
              </Select>
              {errors.role && (
                <p className="text-xs text-destructive">{errors.role}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Estado</Label>
              <Select
                value={form.status}
                onValueChange={(v) => setField("status", v as FormState["status"])}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVO">Activo</SelectItem>
                  <SelectItem value="INACTIVO">Inactivo</SelectItem>
                </SelectContent>
              </Select>
              {errors.status && (
                <p className="text-xs text-destructive">{errors.status}</p>
              )}
            </div>
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={saving}>
                Cancelar
              </Button>
            </DialogClose>
            <Button
              type="submit"
              disabled={saving}
              className="bg-brand-gradient text-white"
            >
              {saving && <Loader2 className="size-4 animate-spin" />}
              {isEdit ? "Guardar cambios" : "Crear usuario"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
