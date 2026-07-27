"use client";

import { useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardHeader,
  CardFooter,
} from "@/components/ui/card";
import { Eye, EyeOff, Loader2, LogIn, User, Lock, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

export function LoginView({ onGoToRegister }: { onGoToRegister: () => void }) {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!username.trim()) errs.username = "Ingresa tu usuario";
    if (!password) errs.password = "Ingresa tu contraseña";
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setLoading(true);
    const res = await login(username, password);
    setLoading(false);
    if (!res.ok) {
      if (res.errors) {
        setErrors(res.errors);
      } else {
        toast.error(res.message ?? "Error al iniciar sesión");
      }
      return;
    }
    toast.success(`Bienvenido, ${res.user?.fullName ?? res.user?.username}`);
  }

  return (
    <div className="min-h-screen bg-brand-gradient flex flex-col items-center justify-center px-5 py-8">
      <div className="w-full max-w-md">
        {/* Header con logo */}
        <header className="text-center mb-6">
          <div className="inline-flex items-center justify-center bg-white rounded-2xl shadow-lg px-6 py-4 mb-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.png"
              alt="Soluciones"
              className="h-14 w-auto object-contain"
            />
          </div>
          <h1 className="text-2xl font-bold text-white">DocFlow Móvil</h1>
          <p className="text-sm text-white/80 mt-1">
            Inicia sesión para acceder al sistema
          </p>
        </header>

        <Card className="mobile-shadow border-0">
          <CardHeader className="space-y-1 pb-2">
            <div className="flex items-center gap-2">
              <LogIn className="size-5 text-[#105090]" />
              <h2 className="text-lg font-bold text-brand-ink">Iniciar sesión</h2>
            </div>
          </CardHeader>

          <form onSubmit={handleSubmit}>
            <CardContent className="space-y-4 pt-2">
              {/* Usuario */}
              <div className="space-y-1.5">
                <Label htmlFor="login-username">Usuario</Label>
                <div className="relative">
                  <User className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    id="login-username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="tu_usuario"
                    className="pl-9"
                    autoComplete="username"
                    disabled={loading}
                  />
                </div>
                {errors.username && (
                  <p className="text-xs text-destructive">{errors.username}</p>
                )}
              </div>

              {/* Contraseña */}
              <div className="space-y-1.5">
                <Label htmlFor="login-password">Contraseña</Label>
                <div className="relative">
                  <Lock className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    id="login-password"
                    type={showPwd ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="pl-9 pr-10"
                    autoComplete="current-password"
                    disabled={loading}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-[#105090]"
                    aria-label={showPwd ? "Ocultar contraseña" : "Mostrar contraseña"}
                  >
                    {showPwd ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                {errors.password && (
                  <p className="text-xs text-destructive">{errors.password}</p>
                )}
              </div>

              <Button
                type="submit"
                disabled={loading}
                className="w-full bg-brand-gradient text-white shadow-md h-11"
              >
                {loading ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <LogIn className="size-4" />
                )}
                {loading ? "Ingresando…" : "Ingresar"}
              </Button>
            </CardContent>

            <CardFooter className="flex flex-col gap-3 pt-0">
              <div className="text-center text-sm text-muted-foreground w-full">
                ¿No tienes cuenta?{" "}
                <button
                  type="button"
                  onClick={onGoToRegister}
                  className="text-[#1050B0] font-semibold hover:underline"
                >
                  Regístrate aquí
                </button>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground justify-center w-full">
                <ShieldCheck className="size-3" />
                <span>Sesión protegida con cifrado</span>
              </div>
            </CardFooter>
          </form>
        </Card>

        <p className="text-center text-xs text-white/70 mt-6">
          © {new Date().getFullYear()} Soluciones · DocFlow Móvil
        </p>
      </div>

    </div>
  );
}
