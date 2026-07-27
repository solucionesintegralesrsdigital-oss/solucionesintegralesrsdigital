"use client";

import { useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardHeader,
  CardFooter,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Eye,
  EyeOff,
  Loader2,
  UserPlus,
  User,
  Lock,
  Mail,
  IdCard,
  Camera,
  Shield,
  ChevronLeft,
  Check,
} from "lucide-react";
import { toast } from "sonner";

type FormData = {
  username: string;
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
  photoUrl: string | null;
  role: "ADMINISTRADOR" | "GESTOR";
  status: "ACTIVO" | "INACTIVO";
};

const initialForm: FormData = {
  username: "",
  fullName: "",
  email: "",
  password: "",
  confirmPassword: "",
  photoUrl: null,
  role: "GESTOR",
  status: "ACTIVO",
};

export function RegisterView({ onGoToLogin }: { onGoToLogin: () => void }) {
  const { register } = useAuth();
  const [form, setForm] = useState<FormData>(initialForm);
  const [showPwd, setShowPwd] = useState(false);
  const [showPwd2, setShowPwd2] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  function set<K extends keyof FormData>(key: K, value: FormData[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      if (!e[key]) return e;
      const copy = { ...e };
      delete copy[key];
      return copy;
    });
  }

  function handlePhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoError(null);
    if (!file.type.startsWith("image/")) {
      setPhotoError("El archivo debe ser una imagen");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setPhotoError("La imagen no debe superar 2 MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => set("photoUrl", reader.result as string);
    reader.onerror = () => setPhotoError("No se pudo leer la imagen");
    reader.readAsDataURL(file);
  }

  // ---------- Validación cliente ----------
  function validateClient(): Record<string, string> {
    const errs: Record<string, string> = {};
    if (!form.username.trim()) errs.username = "El usuario es obligatorio";
    else if (!/^[a-zA-Z0-9_]{3,30}$/.test(form.username))
      errs.username = "3-30 caracteres: letras, números o guion bajo";
    if (!form.fullName.trim()) errs.fullName = "El nombre es obligatorio";
    else if (form.fullName.trim().length < 3) errs.fullName = "Mínimo 3 caracteres";
    if (!form.email.trim()) errs.email = "El correo es obligatorio";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email))
      errs.email = "Correo electrónico inválido";
    if (!form.password) errs.password = "La contraseña es obligatoria";
    else if (form.password.length < 8) errs.password = "Mínimo 8 caracteres";
    else if (!/[a-z]/.test(form.password)) errs.password = "Debe incluir minúscula";
    else if (!/[A-Z]/.test(form.password)) errs.password = "Debe incluir mayúscula";
    else if (!/[0-9]/.test(form.password)) errs.password = "Debe incluir un número";
    if (form.confirmPassword !== form.password)
      errs.confirmPassword = "Las contraseñas no coinciden";
    if (form.role !== "ADMINISTRADOR" && form.role !== "GESTOR")
      errs.role = "Selecciona un perfil";
    if (form.status !== "ACTIVO" && form.status !== "INACTIVO")
      errs.status = "Selecciona un estado";
    return errs;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clientErrs = validateClient();
    setErrors(clientErrs);
    if (Object.keys(clientErrs).length > 0) {
      toast.error("Revisa los campos marcados en rojo");
      return;
    }
    setLoading(true);
    const res = await register({
      username: form.username,
      fullName: form.fullName,
      email: form.email,
      password: form.password,
      photoUrl: form.photoUrl,
      role: form.role,
      status: form.status,
    });
    setLoading(false);
    if (!res.ok) {
      if (res.errors) {
        setErrors(res.errors);
      } else {
        toast.error(res.message ?? "Error al registrar");
      }
      return;
    }
    toast.success(`Cuenta creada. ¡Bienvenido, ${res.user?.fullName}!`);
  }

  return (
    <div className="min-h-screen bg-brand-gradient flex flex-col items-center justify-center px-4 py-6">
      <div className="w-full max-w-md">
        {/* Header */}
        <header className="text-center mb-4">
          <div className="inline-flex items-center justify-center bg-white rounded-2xl shadow-lg px-5 py-3 mb-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.png"
              alt="Soluciones"
              className="h-12 w-auto object-contain"
            />
          </div>
          <h1 className="text-xl font-bold text-white">Crear cuenta</h1>
          <p className="text-sm text-white/80 mt-1">
            Completa tus datos para registrarte
          </p>
        </header>

        <Card className="mobile-shadow border-0">
          <CardHeader className="pb-2 pt-4">
            <button
              onClick={onGoToLogin}
              className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-[#105090] w-fit"
              type="button"
            >
              <ChevronLeft className="size-4" />
              Volver al inicio de sesión
            </button>
            <div className="flex items-center gap-2 mt-2">
              <UserPlus className="size-5 text-[#105090]" />
              <h2 className="text-lg font-bold text-brand-ink">Registro de usuario</h2>
            </div>
          </CardHeader>

          <form onSubmit={handleSubmit}>
            <CardContent className="space-y-4">
              {/* Foto */}
              <div className="flex items-center gap-4">
                <div className="size-20 rounded-full bg-brand-gradient-soft border-2 border-[#C9D6E5] flex items-center justify-center overflow-hidden shrink-0">
                  {form.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={form.photoUrl}
                      alt="Foto"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Camera className="size-6 text-[#7090D0]" />
                  )}
                </div>
                <div className="flex-1 space-y-1">
                  <Label className="text-xs">Foto (opcional)</Label>
                  <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer text-[#1050B0]">
                    <Camera className="size-4" />
                    Subir imagen
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={handlePhoto}
                      disabled={loading}
                    />
                  </label>
                  {form.photoUrl && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs text-destructive"
                      onClick={() => set("photoUrl", null)}
                    >
                      Quitar
                    </Button>
                  )}
                  {photoError && (
                    <p className="text-xs text-destructive">{photoError}</p>
                  )}
                  <p className="text-[10px] text-muted-foreground">
                    PNG o JPG, máx 2 MB
                  </p>
                </div>
              </div>

              {/* Usuario */}
              <FieldInput
                id="username"
                label="Usuario *"
                icon={<User className="size-4" />}
                value={form.username}
                onChange={(v) => set("username", v)}
                placeholder="tu_usuario"
                error={errors.username}
                disabled={loading}
                autoComplete="username"
              />

              {/* Nombre completo */}
              <FieldInput
                id="fullName"
                label="Nombre completo *"
                icon={<IdCard className="size-4" />}
                value={form.fullName}
                onChange={(v) => set("fullName", v)}
                placeholder="Juan Pérez"
                error={errors.fullName}
                disabled={loading}
                autoComplete="name"
              />

              {/* Correo */}
              <FieldInput
                id="email"
                label="Correo electrónico *"
                icon={<Mail className="size-4" />}
                value={form.email}
                onChange={(v) => set("email", v)}
                placeholder="juan@empresa.com"
                error={errors.email}
                disabled={loading}
                type="email"
                autoComplete="email"
              />

              {/* Contraseña */}
              <div className="space-y-1.5">
                <Label htmlFor="password">Contraseña *</Label>
                <div className="relative">
                  <Lock className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    id="password"
                    type={showPwd ? "text" : "password"}
                    value={form.password}
                    onChange={(e) => set("password", e.target.value)}
                    placeholder="Mínimo 8 caracteres"
                    className="pl-9 pr-10"
                    autoComplete="new-password"
                    disabled={loading}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-[#105090]"
                    aria-label={showPwd ? "Ocultar" : "Mostrar"}
                  >
                    {showPwd ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                <PasswordHints value={form.password} />
                {errors.password && (
                  <p className="text-xs text-destructive">{errors.password}</p>
                )}
              </div>

              {/* Confirmar */}
              <div className="space-y-1.5">
                <Label htmlFor="confirmPassword">Confirmar contraseña *</Label>
                <div className="relative">
                  <Lock className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    id="confirmPassword"
                    type={showPwd2 ? "text" : "password"}
                    value={form.confirmPassword}
                    onChange={(e) => set("confirmPassword", e.target.value)}
                    placeholder="Repite la contraseña"
                    className="pl-9 pr-10"
                    autoComplete="new-password"
                    disabled={loading}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd2((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-[#105090]"
                    aria-label={showPwd2 ? "Ocultar" : "Mostrar"}
                  >
                    {showPwd2 ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                {form.confirmPassword.length > 0 && form.password === form.confirmPassword && (
                  <p className="text-xs text-green-700 flex items-center gap-1">
                    <Check className="size-3" /> Las contraseñas coinciden
                  </p>
                )}
                {errors.confirmPassword && (
                  <p className="text-xs text-destructive">{errors.confirmPassword}</p>
                )}
              </div>

              {/* Perfil + Estado */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="role">Perfil *</Label>
                  <Select
                    value={form.role}
                    onValueChange={(v) => set("role", v as FormData["role"])}
                  >
                    <SelectTrigger id="role" disabled={loading}>
                      <Shield className="size-4 mr-1 text-muted-foreground" />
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
                  <Label htmlFor="status">Estado *</Label>
                  <Select
                    value={form.status}
                    onValueChange={(v) => set("status", v as FormData["status"])}
                  >
                    <SelectTrigger id="status" disabled={loading}>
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

              <div className="rounded-lg bg-brand-gradient-soft p-3 text-xs text-muted-foreground">
                <p className="font-semibold text-brand-ink mb-1">
                  Políticas de contraseña:
                </p>
                <ul className="list-disc list-inside space-y-0.5">
                  <li>Mínimo 8 caracteres</li>
                  <li>Al menos una mayúscula y una minúscula</li>
                  <li>Al menos un número</li>
                </ul>
              </div>
            </CardContent>

            <CardFooter className="flex flex-col gap-3 pt-2 pb-4">
              <Button
                type="submit"
                disabled={loading}
                className="w-full bg-brand-gradient text-white shadow-md h-11"
              >
                {loading ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <UserPlus className="size-4" />
                )}
                {loading ? "Creando cuenta…" : "Crear cuenta"}
              </Button>
            </CardFooter>
          </form>
        </Card>

        <p className="text-center text-xs text-white/70 mt-4">
          Al registrarte aceptas las políticas de uso de DocFlow Móvil
        </p>
      </div>
    </div>
  );
}

// ============================================================
// Sub-componentes
// ============================================================
function FieldInput({
  id,
  label,
  icon,
  value,
  onChange,
  placeholder,
  error,
  disabled,
  type = "text",
  autoComplete,
}: {
  id: string;
  label: string;
  icon: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  type?: string;
  autoComplete?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
          {icon}
        </span>
        <Input
          id={id}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="pl-9"
          disabled={disabled}
          autoComplete={autoComplete}
        />
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

function PasswordHints({ value }: { value: string }) {
  const checks = [
    { ok: value.length >= 8, label: "Mínimo 8 caracteres" },
    { ok: /[a-z]/.test(value), label: "Minúscula" },
    { ok: /[A-Z]/.test(value), label: "Mayúscula" },
    { ok: /[0-9]/.test(value), label: "Número" },
  ];
  return (
    <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
      {checks.map((c) => (
        <p
          key={c.label}
          className={`text-[10px] flex items-center gap-1 ${
            c.ok ? "text-green-700" : "text-muted-foreground"
          }`}
        >
          <Check
            className={`size-3 ${c.ok ? "opacity-100" : "opacity-30"}`}
          />
          {c.label}
        </p>
      ))}
    </div>
  );
}
