"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { useAuth } from "@/hooks/use-auth";
import { LoginView } from "@/components/auth/login-view";
import { DataPolicyModal, hasAcceptedDataPolicy } from "@/components/auth/data-policy-modal";
import { RegisterView } from "@/components/auth/register-view";
import { CompaniesView } from "@/components/views/companies-view";
import { ActivitiesView } from "@/components/views/activities-view";
import { TemplatesView } from "@/components/views/templates-view";
import { FormsView } from "@/components/views/forms-view";
import { UsersView } from "@/components/views/users-view";
import { SettingsView } from "@/components/views/settings-view";
import { Button } from "@/components/ui/button";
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
import type { TabKey } from "@/lib/types";
import {
  Building2,
  ClipboardList,
  FileStack,
  FileText,
  Settings,
  Users,
  LogOut,
  Loader2,
  Shield,
  User as UserIcon,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";

// Todas las pestañas disponibles. Las marcadas como adminOnly solo
// aparecen para usuarios con rol ADMINISTRADOR.
// El GESTOR solo ve "Formularios" (donde diligencia y sube PDFs).
const ALL_TABS: {
  key: TabKey;
  label: string;
  icon: React.ElementType;
  adminOnly?: boolean;
}[] = [
  { key: "companies", label: "Empresas", icon: Building2, adminOnly: true },
  { key: "activities", label: "Actividades", icon: ClipboardList, adminOnly: true },
  { key: "templates", label: "Plantillas", icon: FileStack, adminOnly: true },
  { key: "forms", label: "Formularios", icon: FileText },
  { key: "users", label: "Usuarios", icon: Users, adminOnly: true },
  { key: "settings", label: "Ajustes", icon: Settings, adminOnly: true },
];

type AuthScreen = "login" | "register";

// Formatea un timestamp (ms) como tiempo relativo corto en español:
// "hace 5s", "hace 2min", "hace 1h", "hace 3d"
function formatRelativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const s = Math.floor(diff / 1000);
  if (s < 5) return "ahora mismo";
  if (s < 60) return `hace ${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `hace ${m}min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `hace ${h}h`;
  const d = Math.floor(h / 24);
  return `hace ${d}d`;
}

export function MobileShell() {
  const { user, loading, logout } = useAuth();
  const [authScreen, setAuthScreen] = useState<AuthScreen>("login");
  // Política de datos: el usuario debe aceptarla una vez (persistido por
  // usuario en localStorage) antes de entrar a la aplicación.
  const [policyOk, setPolicyOk] = useState(true);

  useEffect(() => {
    if (user) setPolicyOk(hasAcceptedDataPolicy(user.id));
  }, [user?.id]);

  if (loading) {
    return (
      <div className="min-h-screen bg-brand-gradient flex items-center justify-center">
        <div className="text-center text-white">
          <Loader2 className="size-10 animate-spin mx-auto mb-3" />
          <p className="text-sm">Cargando R&S DIGITAL…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return authScreen === "login" ? (
      <LoginView onGoToRegister={() => setAuthScreen("register")} />
    ) : (
      <RegisterView onGoToLogin={() => setAuthScreen("login")} />
    );
  }

  // Después del inicio de sesión: ventana flotante de política de datos
  // hasta que el usuario la acepte (luego ya no se vuelve a mostrar).
  if (!policyOk) {
    return (
      <DataPolicyModal
        userName={user.id}
        onContinue={() => setPolicyOk(true)}
      />
    );
  }

  return <AppShell user={user} onLogout={logout} />;
}

function AppShell({
  user,
  onLogout,
}: {
  user: NonNullable<ReturnType<typeof useAuth>["user"]>;
  onLogout: () => void;
}) {
  const isAdmin = user.role === "ADMINISTRADOR";
  // El gestor solo ve la pestaña "Formularios".
  // El administrador empieza en "Empresas" por defecto.
  const [tab, setTab] = useState<TabKey>(isAdmin ? "companies" : "forms");
  const companies = useStore((s) => s.companies);
  const activities = useStore((s) => s.activities);
  const templates = useStore((s) => s.templates);
  const driveConfig = useStore((s) => s.driveConfig);
  const loading = useStore((s) => s.loading);
  const loaded = useStore((s) => s.loaded);
  const error = useStore((s) => s.error);
  const syncing = useStore((s) => s.syncing);
  const lastSyncedAt = useStore((s) => s.lastSyncedAt);
  const loadAll = useStore((s) => s.loadAll);
  const syncAll = useStore((s) => s.syncAll);
  const migrateFromLocal = useStore((s) => s.migrateFromLocal);
  const resetLocal = useStore((s) => s.resetLocal);

  // Tick para refrescar el texto de "Actualizado hace Xs" cada 10s
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 10_000);
    return () => clearInterval(id);
  }, []);

  // Filtrar pestañas según rol
  const TABS = ALL_TABS.filter((t) => !t.adminOnly || isAdmin);

  const badge: Record<TabKey, number> = {
    companies: companies.length,
    activities: activities.length,
    templates: templates.length,
    forms: templates.length,
    users: 0,
    settings: driveConfig.folderId ? 1 : 0,
  };

  // Cargar datos del backend al iniciar sesión. También intenta
  // migrar el localStorage legacy (una sola vez por navegador).
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      // 1) Migrar localStorage legacy (no-op si ya se hizo o no hay datos)
      await migrateFromLocal();
      // 2) Cargar datos del backend
      if (!cancelled && !loaded) await loadAll();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // ============================================================
  // Sincronización automática en tiempo real
  // ------------------------------------------------------------
  //   • Polling cada 30 segundos (mientras la pestaña esté visible)
  //   • Sync inmediata al volver a la pestaña (visibilitychange)
  //   • Se pausa cuando la pestaña está oculta para ahorrar requests
  //   • No interrumpe al usuario (sin spinner, sin sobrescribir formularios
  //     en edición porque esos viven en estado local de React)
  // ============================================================
  useEffect(() => {
    if (!user) return;
    const POLL_MS = 30_000; // 30 segundos
    let intervalId: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      // Evita duplicar intervalos
      if (intervalId) return;
      intervalId = setInterval(() => {
        // Solo sync si la pestaña está visible
        if (document.visibilityState === "visible") {
          syncAll();
        }
      }, POLL_MS);
    };

    const stopPolling = () => {
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        // Al volver a la pestaña, sync inmediata + reiniciar polling
        syncAll();
        startPolling();
      } else {
        // Pestaña oculta: pausamos polling
        stopPolling();
      }
    };

    // Arrancar
    startPolling();
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      stopPolling();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, syncAll]);

  // Si la pestaña actual no está permitida para el rol, resetear
  useEffect(() => {
    const allowed = TABS.some((t) => t.key === tab);
    if (!allowed) setTab("companies");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  async function handleLogout() {
    await onLogout();
    resetLocal();
    toast.success("Sesión cerrada");
  }

  // Mostrar spinner mientras se cargan los datos del backend
  if (loading && !loaded) {
    return (
      <div className="min-h-screen bg-brand-gradient flex items-center justify-center">
        <div className="text-center text-white">
          <Loader2 className="size-10 animate-spin mx-auto mb-3" />
          <p className="text-sm">Cargando tus datos…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-brand-gradient-soft flex justify-center">
      <div className="w-full max-w-md bg-background flex flex-col relative min-h-screen">
        {/* Header con logo + datos de usuario */}
        <header className="bg-brand-gradient text-white px-4 pt-4 pb-3 sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-white/15 backdrop-blur flex items-center justify-center shrink-0 overflow-hidden p-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo.png"
                alt="Soluciones"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="text-base font-bold leading-tight">
                R&S DIGITAL
              </h1>
              <p className="text-xs text-white/80">
                Gestión documental con Google Drive
              </p>
            </div>
            {/* Refrescar datos compartidos + indicador de sync */}
            <Button
              size="sm"
              variant="ghost"
              className="text-white hover:bg-white/15 hover:text-white h-9 px-2 relative"
              aria-label="Refrescar datos"
              disabled={syncing}
              onClick={async () => {
                await loadAll();
                toast.success("Datos actualizados");
              }}
            >
              <RefreshCw
                className={`size-4 ${syncing ? "animate-spin" : ""}`}
              />
            </Button>
            {/* Cerrar sesión */}
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-white hover:bg-white/15 hover:text-white h-9 px-2"
                  aria-label="Cerrar sesión"
                >
                  <LogOut className="size-4" />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>¿Cerrar sesión?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Tu sesión se cerrará en este dispositivo. Podrás volver a
                    ingresar con tu usuario y contraseña.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={handleLogout}
                    className="bg-destructive text-white hover:bg-destructive/90"
                  >
                    Cerrar sesión
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>

          {/* Barra de usuario */}
          <div className="mt-3 flex items-center gap-3 bg-white/10 backdrop-blur rounded-xl px-3 py-2">
            <div className="size-9 rounded-full bg-white/20 flex items-center justify-center overflow-hidden shrink-0">
              {user.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={user.photoUrl}
                  alt={user.fullName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <UserIcon className="size-4" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold truncate">{user.fullName}</p>
              <p className="text-[11px] text-white/80 truncate">
                @{user.username} · {user.email}
              </p>
            </div>
            <div
              className={`text-[10px] font-bold px-2 py-1 rounded-full flex items-center gap-1 ${
                isAdmin
                  ? "bg-amber-400 text-amber-950"
                  : "bg-white/20 text-white"
              }`}
            >
              <Shield className="size-3" />
              {isAdmin ? "Admin" : "Gestor"}
            </div>
          </div>
        </header>

        {/* Contenido principal */}
        <main className="flex-1 overflow-y-auto px-4 py-4 pb-28">
          {/* Indicador sutil de sincronización automática */}
          <div className="mb-3 flex items-center justify-between text-[10px] text-muted-foreground/80">
            <span className="flex items-center gap-1">
              <span
                className={`inline-block size-1.5 rounded-full ${
                  syncing
                    ? "bg-blue-500 animate-pulse"
                    : lastSyncedAt
                    ? "bg-emerald-500"
                    : "bg-gray-300"
                }`}
              />
              {syncing
                ? "Sincronizando…"
                : lastSyncedAt
                ? `Actualizado ${formatRelativeTime(lastSyncedAt)} · auto cada 30s`
                : "Sincronización automática cada 30s"}
            </span>
          </div>
          {error && (
            <div className="mb-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive flex items-center justify-between gap-2">
              <span>
                No se pudieron cargar tus datos: {error}.{" "}
                <button
                  className="underline font-semibold"
                  onClick={() => loadAll()}
                >
                  Reintentar
                </button>
              </span>
            </div>
          )}
          {tab === "companies" && <CompaniesView />}
          {tab === "activities" && <ActivitiesView />}
          {tab === "templates" && <TemplatesView />}
          {tab === "forms" && <FormsView />}
          {tab === "users" && isAdmin && <UsersView />}
          {tab === "settings" && <SettingsView />}
        </main>

        {/* Bottom navigation */}
        <nav
          className="absolute bottom-0 left-0 right-0 bg-white border-t border-[#C9D6E5] shadow-[0_-2px_10px_rgba(16,80,144,0.08)] z-30"
          style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
        >
          <div
            className="max-w-md mx-auto grid"
            style={{ gridTemplateColumns: `repeat(${TABS.length}, minmax(0, 1fr))` }}
          >
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = tab === t.key;
              const count = badge[t.key];
              return (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  className={`relative flex flex-col items-center gap-0.5 py-2.5 transition-colors ${
                    active
                      ? "text-[#1050B0]"
                      : "text-muted-foreground hover:text-[#105090]"
                  }`}
                  aria-label={t.label}
                  aria-current={active ? "page" : undefined}
                >
                  <div className="relative">
                    <Icon
                      className={`size-5 ${active ? "stroke-[2.5]" : ""}`}
                    />
                    {count > 0 && (
                      <span
                        className={`absolute -top-1.5 -right-2 min-w-4 h-4 px-1 rounded-full text-[9px] font-bold flex items-center justify-center ${
                          active
                            ? "bg-[#1050B0] text-white"
                            : "bg-[#7090D0] text-white"
                        }`}
                      >
                        {count > 99 ? "99+" : count}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] font-medium leading-none">
                    {t.label}
                  </span>
                  {active && (
                    <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 bg-[#1050B0] rounded-b" />
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
