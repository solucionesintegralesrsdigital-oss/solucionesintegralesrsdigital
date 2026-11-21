"use client";

import { create } from "zustand";
import { v4 as uuid } from "uuid";
import type {
  Activity,
  Company,
  DriveConfig,
  DocumentTemplate,
  Folder,
  FormSubmission,
  TemplateField,
} from "./types";

// ============================================================
// Store global — respaldado por backend (Prisma/SQLite)
// ------------------------------------------------------------
// Ya NO usamos localStorage para los datos del usuario.
// Toda mutación llama a la API y actualiza el estado local
// solo cuando el servidor confirma.
//
// Flujo de carga:
//   1. AppShell se monta después del login
//   2. Llama a `loadAll()` → GET /api/data
//   3. Estado se puebla con los datos del usuario
//
// Migración única (legacy):
//   Si el usuario tenía datos en localStorage (versión anterior),
//   `migrateFromLocal()` los envía al backend una sola vez y
//   luego limpia localStorage para evitar duplicados.
// ============================================================

type StoreState = {
  // Datos
  companies: Company[];
  activities: Activity[];
  folders: Folder[];
  templates: DocumentTemplate[];
  submissions: FormSubmission[];
  driveConfig: DriveConfig;

  // Estado de carga
  loading: boolean;       // carga inicial (muestra spinner fullscreen)
  loaded: boolean;        // ¿ya se cargó al menos una vez?
  error: string | null;
  syncing: boolean;       // sincronización en background (sin spinner)
  lastSyncedAt: number | null;  // timestamp (ms) de la última sync exitosa

  // Carga inicial (muestra spinner)
  loadAll: () => Promise<void>;

  // Sincronización en background (sin spinner, no toca `loading`/`error`)
  syncAll: () => Promise<void>;

  // Migración one-time desde localStorage
  migrateFromLocal: () => Promise<void>;

  // Empresas
  addCompany: (input: {
    name: string;
    logoDataUrl: string | null;
    nit?: string;
  }) => Promise<Company | null>;
  updateCompany: (id: string, patch: Partial<Company>) => Promise<boolean>;
  removeCompany: (id: string) => Promise<boolean>;

  // Actividades
  addActivity: (input: {
    name: string;
    description?: string;
    color?: string;
  }) => Promise<Activity | null>;
  updateActivity: (id: string, patch: Partial<Activity>) => Promise<boolean>;
  removeActivity: (id: string) => Promise<boolean>;

  // Carpetas (Agregar siempre; Modificar/Eliminar solo si está vacía —
  // la guardia fuerte vive en el servidor)
  addFolder: (name: string) => Promise<Folder | null>;
  updateFolder: (id: string, name: string) => Promise<boolean>;
  removeFolder: (id: string) => Promise<boolean>;

  // Plantillas
  addTemplate: (input: {
    name: string;
    description: string;
    icon: string;
    fileName: string;
    fileDataUrl: string;
    fileSize: number;
    mimeType: string;
    folderId?: string;
    fields: TemplateField[];
  }) => Promise<DocumentTemplate | null>;
  updateTemplate: (id: string, patch: Partial<DocumentTemplate>) => Promise<boolean>;
  removeTemplate: (id: string) => Promise<boolean>;

  // Envíos
  addSubmission: (input: {
    templateId: string;
    templateName: string;
    data: Record<string, string>;
    status?: FormSubmission["status"];
    driveFileId?: string;
    driveFileUrl?: string;
    driveFolderId?: string;
    driveFolderName?: string;
    errorMessage?: string;
  }) => Promise<FormSubmission | null>;
  updateSubmission: (id: string, patch: Partial<FormSubmission>) => Promise<boolean>;
  removeSubmission: (id: string) => Promise<boolean>;

  // Drive Config
  setDriveConfig: (patch: Partial<DriveConfig>) => Promise<boolean>;
  clearDriveConfig: () => Promise<boolean>;

  // Reset (al cerrar sesión)
  resetLocal: () => void;

  // Borrar todos los datos del usuario en el backend
  deleteAll: () => Promise<boolean>;
};

const initialDriveConfig: DriveConfig = {
  clientId: "",
  apiKey: "",
  folderId: null,
  folderName: null,
  userEmail: null,
};

const LOCAL_MIGRATION_FLAG = "docflow-local-migrated-v2";

// ---------- Helpers ----------

async function api<T = any>(
  url: string,
  options?: RequestInit
): Promise<{ ok: boolean; data?: T; message?: string }> {
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options?.headers ?? {}),
      },
      credentials: "same-origin",
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      return { ok: false, message: json.message ?? "Error en el servidor" };
    }
    return { ok: true, data: json.data as T };
  } catch (e: any) {
    return { ok: false, message: e?.message ?? "Error de red" };
  }
}

export const useStore = create<StoreState>((set, get) => ({
  companies: [],
  activities: [],
  folders: [],
  templates: [],
  submissions: [],
  driveConfig: initialDriveConfig,
  loading: false,
  loaded: false,
  error: null,
  syncing: false,
  lastSyncedAt: null,

  // ---------- Carga inicial (spinner fullscreen) ----------
  loadAll: async () => {
    set({ loading: true, error: null });
    const r = await api<{
      companies: Company[];
      activities: Activity[];
      folders: Folder[];
      templates: DocumentTemplate[];
      submissions: FormSubmission[];
      driveConfig: DriveConfig;
    }>("/api/data");
    if (r.ok && r.data) {
      set({
        companies: r.data.companies,
        activities: r.data.activities,
        folders: r.data.folders ?? [],
        templates: r.data.templates,
        submissions: r.data.submissions,
        driveConfig: r.data.driveConfig,
        loading: false,
        loaded: true,
        error: null,
        lastSyncedAt: Date.now(),
      });
    } else {
      set({
        loading: false,
        loaded: true,
        error: r.message ?? "No se pudieron cargar los datos",
      });
    }
  },

  // ---------- Sincronización en background ----------
  // Igual que loadAll pero sin tocar `loading` ni mostrar errores en UI
  // (solo actualiza datos si el fetch fue exitoso). Esto permite que el
  // polling automático cada 30s refresque los datos compartidos sin
  // interrumpir al usuario.
  syncAll: async () => {
    // Si hay una carga inicial en curso, no hacemos nada
    if (get().loading) return;
    set({ syncing: true });
    const r = await api<{
      companies: Company[];
      activities: Activity[];
      folders: Folder[];
      templates: DocumentTemplate[];
      submissions: FormSubmission[];
      driveConfig: DriveConfig;
    }>("/api/data");
    if (r.ok && r.data) {
      set({
        companies: r.data.companies,
        activities: r.data.activities,
        folders: r.data.folders ?? [],
        templates: r.data.templates,
        submissions: r.data.submissions,
        driveConfig: r.data.driveConfig,
        loaded: true,
        error: null,
        lastSyncedAt: Date.now(),
        syncing: false,
      });
    } else {
      // En background no mostramos error, solo marcamos que terminó
      set({ syncing: false });
    }
  },

  // ---------- Migración desde localStorage ----------
  migrateFromLocal: async () => {
    // Solo ejecutar una vez por navegador
    if (typeof window === "undefined") return;
    if (localStorage.getItem(LOCAL_MIGRATION_FLAG)) return;

    const LEGACY_KEY = "docflow-movil-store";
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) {
      // No había datos locales, marcamos igual como migrado
      localStorage.setItem(LOCAL_MIGRATION_FLAG, "1");
      return;
    }

    try {
      const parsed = JSON.parse(raw);
      const state = parsed?.state;
      if (!state) {
        localStorage.setItem(LOCAL_MIGRATION_FLAG, "1");
        return;
      }

      // Si no hay nada que migrar, marcamos y salimos
      const hasData =
        (state.companies?.length ?? 0) > 0 ||
        (state.activities?.length ?? 0) > 0 ||
        (state.templates?.length ?? 0) > 0 ||
        (state.submissions?.length ?? 0) > 0 ||
        state.driveConfig?.clientId ||
        state.driveConfig?.folderId;

      if (!hasData) {
        localStorage.setItem(LOCAL_MIGRATION_FLAG, "1");
        return;
      }

      const r = await api<{ migrated: any }>("/api/data/migrate-local", {
        method: "POST",
        body: JSON.stringify({
          companies: state.companies ?? [],
          activities: state.activities ?? [],
          templates: state.templates ?? [],
          submissions: state.submissions ?? [],
          driveConfig: state.driveConfig ?? initialDriveConfig,
        }),
      });

      if (r.ok) {
        // Marcamos como migrado y limpiamos el store legacy
        localStorage.setItem(LOCAL_MIGRATION_FLAG, "1");
        localStorage.removeItem(LEGACY_KEY);
        // Recargamos del backend para tener los IDs reales
        await get().loadAll();
      }
    } catch {
      // Si falla el parse, marcamos igual para no reintentar infinitamente
      localStorage.setItem(LOCAL_MIGRATION_FLAG, "1");
    }
  },

  // ---------- Empresas ----------
  addCompany: async ({ name, logoDataUrl, nit }) => {
    const r = await api<Company>("/api/data/companies", {
      method: "POST",
      body: JSON.stringify({ name, logoDataUrl, nit }),
    });
    if (r.ok && r.data) {
      set((s) => ({ companies: [r.data!, ...s.companies] }));
      return r.data;
    }
    return null;
  },
  updateCompany: async (id, patch) => {
    const r = await api<Company>(`/api/data/companies/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    if (r.ok && r.data) {
      set((s) => ({
        companies: s.companies.map((c) => (c.id === id ? r.data! : c)),
      }));
      return true;
    }
    return false;
  },
  removeCompany: async (id) => {
    const r = await api(`/api/data/companies/${id}`, { method: "DELETE" });
    if (r.ok) {
      set((s) => ({ companies: s.companies.filter((c) => c.id !== id) }));
      return true;
    }
    return false;
  },

  // ---------- Actividades ----------
  addActivity: async ({ name, description, color }) => {
    const r = await api<Activity>("/api/data/activities", {
      method: "POST",
      body: JSON.stringify({ name, description, color }),
    });
    if (r.ok && r.data) {
      set((s) => ({ activities: [r.data!, ...s.activities] }));
      return r.data;
    }
    return null;
  },
  updateActivity: async (id, patch) => {
    const r = await api<Activity>(`/api/data/activities/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    if (r.ok && r.data) {
      set((s) => ({
        activities: s.activities.map((a) => (a.id === id ? r.data! : a)),
      }));
      return true;
    }
    return false;
  },
  removeActivity: async (id) => {
    const r = await api(`/api/data/activities/${id}`, { method: "DELETE" });
    if (r.ok) {
      set((s) => ({ activities: s.activities.filter((a) => a.id !== id) }));
      return true;
    }
    return false;
  },

  // ---------- Plantillas ----------
  addFolder: async (name) => {
    const r = await api<Folder>("/api/data/folders", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    if (r.ok && r.data) {
      set((s) => ({ folders: [...s.folders, r.data!] }));
      return r.data;
    }
    return null;
  },

  updateFolder: async (id, name) => {
    const r = await api<Folder>(`/api/data/folders/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
    if (r.ok && r.data) {
      set((s) => ({
        folders: s.folders.map((f) => (f.id === id ? r.data! : f)),
      }));
      return true;
    }
    return false;
  },

  removeFolder: async (id) => {
    const r = await api(`/api/data/folders/${id}`, { method: "DELETE" });
    if (r.ok) {
      set((s) => ({ folders: s.folders.filter((f) => f.id !== id) }));
      return true;
    }
    return false;
  },

  addTemplate: async (input) => {
    const r = await api<DocumentTemplate>("/api/data/templates", {
      method: "POST",
      body: JSON.stringify(input),
    });
    if (r.ok && r.data) {
      set((s) => ({ templates: [r.data!, ...s.templates] }));
      return r.data;
    }
    return null;
  },
  updateTemplate: async (id, patch) => {
    const r = await api<DocumentTemplate>(`/api/data/templates/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    if (r.ok && r.data) {
      set((s) => ({
        templates: s.templates.map((t) => (t.id === id ? r.data! : t)),
      }));
      return true;
    }
    return false;
  },
  removeTemplate: async (id) => {
    const r = await api(`/api/data/templates/${id}`, { method: "DELETE" });
    if (r.ok) {
      set((s) => ({
        templates: s.templates.filter((t) => t.id !== id),
        submissions: s.submissions.filter((su) => su.templateId !== id),
      }));
      return true;
    }
    return false;
  },

  // ---------- Envíos ----------
  addSubmission: async (input) => {
    const r = await api<FormSubmission>("/api/data/submissions", {
      method: "POST",
      body: JSON.stringify(input),
    });
    if (r.ok && r.data) {
      set((s) => ({ submissions: [r.data!, ...s.submissions] }));
      return r.data;
    }
    return null;
  },
  updateSubmission: async (id, patch) => {
    const r = await api<FormSubmission>(`/api/data/submissions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    if (r.ok && r.data) {
      set((s) => ({
        submissions: s.submissions.map((su) => (su.id === id ? r.data! : su)),
      }));
      return true;
    }
    return false;
  },
  removeSubmission: async (id) => {
    const r = await api(`/api/data/submissions/${id}`, { method: "DELETE" });
    if (r.ok) {
      set((s) => ({ submissions: s.submissions.filter((su) => su.id !== id) }));
      return true;
    }
    return false;
  },

  // ---------- Drive Config ----------
  setDriveConfig: async (patch) => {
    const r = await api<DriveConfig>("/api/data/drive-config", {
      method: "POST",
      body: JSON.stringify(patch),
    });
    if (r.ok && r.data) {
      set({ driveConfig: r.data });
      return true;
    }
    return false;
  },
  clearDriveConfig: async () => {
    const r = await api<DriveConfig>("/api/data/drive-config", {
      method: "DELETE",
    });
    if (r.ok && r.data) {
      set({ driveConfig: r.data });
      return true;
    }
    return false;
  },

  // ---------- Reset (al cerrar sesión) ----------
  resetLocal: () => {
    set({
      companies: [],
      activities: [],
      templates: [],
      submissions: [],
      driveConfig: { ...initialDriveConfig },
      loading: false,
      loaded: false,
      error: null,
      syncing: false,
      lastSyncedAt: null,
    });
  },

  // ---------- Borrar todo en el backend ----------
  deleteAll: async () => {
    const r = await api("/api/data", { method: "DELETE" });
    if (r.ok) {
      set({
        companies: [],
        activities: [],
        templates: [],
        submissions: [],
        driveConfig: { ...initialDriveConfig },
      });
      return true;
    }
    return false;
  },
}));

// Selectores utilitarios
export const useCompanyNames = () =>
  useStore((s) => s.companies.map((c) => c.name));
