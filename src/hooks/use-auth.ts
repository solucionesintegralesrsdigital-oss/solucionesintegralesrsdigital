"use client";

import { useCallback, useEffect, useState } from "react";

export type AuthUser = {
  id: string;
  username: string;
  fullName: string;
  email: string;
  photoUrl: string | null;
  role: "ADMINISTRADOR" | "GESTOR";
  status: "ACTIVO" | "INACTIVO";
};

type AuthState = {
  user: AuthUser | null;
  loading: boolean;
  error: string | null;
};

// ============================================================
// Mini store con suscripciones — patrón observer simple
// ============================================================
let globalState: AuthState = {
  user: null,
  loading: true,
  error: null,
};

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function setGlobalState(patch: Partial<AuthState>) {
  globalState = { ...globalState, ...patch };
  emit();
}

let initStarted = false;
function ensureInit() {
  if (initStarted) return;
  initStarted = true;
  fetch("/api/auth/me", { credentials: "same-origin" })
    .then((r) => r.json())
    .then((data) => {
      if (data.ok && data.user) {
        setGlobalState({ user: data.user, loading: false, error: null });
      } else {
        setGlobalState({ user: null, loading: false, error: null });
      }
    })
    .catch(() => {
      setGlobalState({
        user: null,
        loading: false,
        error: "No se pudo verificar la sesión",
      });
    });
}

export function useAuth() {
  const [state, setLocalState] = useState<AuthState>(globalState);

  useEffect(() => {
    // Suscribirse
    const cb = () => setLocalState(globalState);
    listeners.add(cb);
    // Inicializar si no se ha hecho
    ensureInit();
    // Snapshot inicial
    if (globalState !== state) {
      setLocalState(globalState);
    }
    return () => {
      listeners.delete(cb);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    setGlobalState({ loading: true, error: null });
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!data.ok) {
        setGlobalState({
          loading: false,
          error: data.message ?? "Error al iniciar sesión",
        });
        return {
          ok: false,
          errors: data.errors ?? null,
          message: data.message,
        };
      }
      setGlobalState({ user: data.user, loading: false, error: null });
      return { ok: true, user: data.user };
    } catch (e: any) {
      setGlobalState({
        loading: false,
        error: e?.message ?? "Error de red",
      });
      return { ok: false, errors: null, message: e?.message };
    }
  }, []);

  const register = useCallback(
    async (payload: {
      username: string;
      fullName: string;
      email: string;
      password: string;
      photoUrl?: string | null;
      role: string;
      status?: string;
    }) => {
      setGlobalState({ loading: true, error: null });
      try {
        const res = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!data.ok) {
          setGlobalState({
            loading: false,
            error: data.message ?? "Error al registrar",
          });
          return {
            ok: false,
            errors: data.errors ?? null,
            message: data.message,
          };
        }
        setGlobalState({ user: data.user, loading: false, error: null });
        return { ok: true, user: data.user };
      } catch (e: any) {
        setGlobalState({
          loading: false,
          error: e?.message ?? "Error de red",
        });
        return { ok: false, errors: null, message: e?.message };
      }
    },
    []
  );

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
    });
    setGlobalState({ user: null, loading: false, error: null });
  }, []);

  return {
    user: state.user,
    loading: state.loading,
    error: state.error,
    login,
    register,
    logout,
  };
}
