"use client";

import { useState } from "react";
import { useStore } from "@/lib/store";
import { CompaniesView } from "@/components/views/companies-view";
import { ActivitiesView } from "@/components/views/activities-view";
import { TemplatesView } from "@/components/views/templates-view";
import { FormsView } from "@/components/views/forms-view";
import { SettingsView } from "@/components/views/settings-view";
import type { TabKey } from "@/lib/types";
import {
  Building2,
  ClipboardList,
  FileStack,
  FileText,
  Settings,
} from "lucide-react";

const TABS: {
  key: TabKey;
  label: string;
  icon: React.ElementType;
}[] = [
  { key: "companies", label: "Empresas", icon: Building2 },
  { key: "activities", label: "Actividades", icon: ClipboardList },
  { key: "templates", label: "Plantillas", icon: FileStack },
  { key: "forms", label: "Formularios", icon: FileText },
  { key: "settings", label: "Ajustes", icon: Settings },
];

export function MobileShell() {
  const [tab, setTab] = useState<TabKey>("companies");
  const companies = useStore((s) => s.companies);
  const activities = useStore((s) => s.activities);
  const templates = useStore((s) => s.templates);
  const driveConfig = useStore((s) => s.driveConfig);

  const badge: Record<TabKey, number> = {
    companies: companies.length,
    activities: activities.length,
    templates: templates.length,
    forms: templates.length,
    settings: driveConfig.folderId ? 1 : 0,
  };

  return (
    <div className="min-h-screen bg-brand-gradient-soft flex justify-center">
      {/* Marco móvil: ancho máximo 480px en desktop, full-screen en móvil */}
      <div className="w-full max-w-md bg-background flex flex-col relative min-h-screen">
        {/* Header con logo */}
        <header className="bg-brand-gradient text-white px-4 pt-5 pb-4 sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-white/15 backdrop-blur flex items-center justify-center shrink-0 overflow-hidden p-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo.png"
                alt="DocFlow"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="text-base font-bold leading-tight">
                DocFlow Móvil
              </h1>
              <p className="text-xs text-white/80">
                Gestión documental con Google Drive
              </p>
            </div>
          </div>
        </header>

        {/* Contenido principal */}
        <main className="flex-1 overflow-y-auto px-4 py-4 pb-28">
          {tab === "companies" && <CompaniesView />}
          {tab === "activities" && <ActivitiesView />}
          {tab === "templates" && <TemplatesView />}
          {tab === "forms" && <FormsView />}
          {tab === "settings" && <SettingsView />}
        </main>

        {/* Bottom navigation */}
        <nav
          className="absolute bottom-0 left-0 right-0 bg-white border-t border-[#C9D6E5] shadow-[0_-2px_10px_rgba(16,80,144,0.08)] z-30"
          style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
        >
          <div className="grid grid-cols-5 max-w-md mx-auto">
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
