"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { v4 as uuid } from "uuid";
import type {
  Activity,
  Company,
  DriveConfig,
  DocumentTemplate,
  FormSubmission,
  TemplateField,
} from "./types";

// ============================================================
// Store global con persistencia en localStorage
// ============================================================

type StoreState = {
  // Datos
  companies: Company[];
  activities: Activity[];
  templates: DocumentTemplate[];
  submissions: FormSubmission[];
  driveConfig: DriveConfig;

  // Acciones: Empresas
  addCompany: (input: {
    name: string;
    logoDataUrl: string | null;
    nit?: string;
  }) => Company;
  updateCompany: (id: string, patch: Partial<Company>) => void;
  removeCompany: (id: string) => void;

  // Acciones: Actividades
  addActivity: (input: {
    name: string;
    description?: string;
    color?: string;
  }) => Activity;
  updateActivity: (id: string, patch: Partial<Activity>) => void;
  removeActivity: (id: string) => void;

  // Acciones: Plantillas
  addTemplate: (input: {
    name: string;
    description: string;
    icon: string;
    fileName: string;
    fileDataUrl: string;
    fileSize: number;
    mimeType: string;
    fields: TemplateField[];
  }) => DocumentTemplate;
  updateTemplate: (id: string, patch: Partial<DocumentTemplate>) => void;
  removeTemplate: (id: string) => void;

  // Acciones: Envíos de formulario
  addSubmission: (input: {
    templateId: string;
    templateName: string;
    data: Record<string, string>;
  }) => FormSubmission;
  updateSubmission: (id: string, patch: Partial<FormSubmission>) => void;
  removeSubmission: (id: string) => void;

  // Acciones: Configuración Drive
  setDriveConfig: (patch: Partial<DriveConfig>) => void;
  clearDriveConfig: () => void;

  // Util
  resetAll: () => void;
};

const initialDriveConfig: DriveConfig = {
  clientId: "",
  apiKey: "",
  folderId: null,
  folderName: null,
  userEmail: null,
};

export const useStore = create<StoreState>()(
  persist(
    (set, get) => ({
      companies: [],
      activities: [],
      templates: [],
      submissions: [],
      driveConfig: initialDriveConfig,

      // ---------- Empresas ----------
      addCompany: ({ name, logoDataUrl, nit }) => {
        const company: Company = {
          id: uuid(),
          name: name.trim(),
          logoDataUrl,
          nit: nit?.trim() || undefined,
          createdAt: Date.now(),
        };
        set((s) => ({ companies: [company, ...s.companies] }));
        return company;
      },
      updateCompany: (id, patch) =>
        set((s) => ({
          companies: s.companies.map((c) =>
            c.id === id ? { ...c, ...patch } : c
          ),
        })),
      removeCompany: (id) =>
        set((s) => ({ companies: s.companies.filter((c) => c.id !== id) })),

      // ---------- Actividades ----------
      addActivity: ({ name, description, color }) => {
        const activity: Activity = {
          id: uuid(),
          name: name.trim(),
          description: description?.trim() || undefined,
          color,
          createdAt: Date.now(),
        };
        set((s) => ({ activities: [activity, ...s.activities] }));
        return activity;
      },
      updateActivity: (id, patch) =>
        set((s) => ({
          activities: s.activities.map((a) =>
            a.id === id ? { ...a, ...patch } : a
          ),
        })),
      removeActivity: (id) =>
        set((s) => ({ activities: s.activities.filter((a) => a.id !== id) })),

      // ---------- Plantillas ----------
      addTemplate: (input) => {
        const template: DocumentTemplate = {
          id: uuid(),
          name: input.name.trim(),
          description: input.description.trim(),
          icon: input.icon,
          fileName: input.fileName,
          fileDataUrl: input.fileDataUrl,
          fileSize: input.fileSize,
          mimeType: input.mimeType,
          fields: input.fields,
          createdAt: Date.now(),
        };
        set((s) => ({ templates: [template, ...s.templates] }));
        return template;
      },
      updateTemplate: (id, patch) =>
        set((s) => ({
          templates: s.templates.map((t) =>
            t.id === id ? { ...t, ...patch } : t
          ),
        })),
      removeTemplate: (id) =>
        set((s) => ({
          templates: s.templates.filter((t) => t.id !== id),
          submissions: s.submissions.filter((su) => su.templateId !== id),
        })),

      // ---------- Envíos ----------
      addSubmission: ({ templateId, templateName, data }) => {
        const submission: FormSubmission = {
          id: uuid(),
          templateId,
          templateName,
          data,
          createdAt: Date.now(),
          status: "draft",
        };
        set((s) => ({ submissions: [submission, ...s.submissions] }));
        return submission;
      },
      updateSubmission: (id, patch) =>
        set((s) => ({
          submissions: s.submissions.map((su) =>
            su.id === id ? { ...su, ...patch } : su
          ),
        })),
      removeSubmission: (id) =>
        set((s) => ({ submissions: s.submissions.filter((su) => su.id !== id) })),

      // ---------- Drive Config ----------
      setDriveConfig: (patch) =>
        set((s) => ({ driveConfig: { ...s.driveConfig, ...patch } })),
      clearDriveConfig: () =>
        set({ driveConfig: { ...initialDriveConfig } }),

      resetAll: () =>
        set({
          companies: [],
          activities: [],
          templates: [],
          submissions: [],
          driveConfig: { ...initialDriveConfig },
        }),
    }),
    {
      name: "docflow-movil-store",
      version: 1,
      // No persistir el logo de empresa si es muy grande - lo guardamos como dataURL,
      // pero advertimos en UI que solo se guarda localmente.
    }
  )
);

// Selectores utilitarios
export const useCompanyNames = () =>
  useStore((s) => s.companies.map((c) => c.name));
