// ============================================================
// Mapeo de iconos Lucide disponibles para las plantillas
// ============================================================
import {
  FileText,
  FileSpreadsheet,
  FileImage,
  FileCheck,
  FileSignature,
  Briefcase,
  Building2,
  ClipboardList,
  ClipboardCheck,
  Receipt,
  Calculator,
  FileSearch,
  ScrollText,
  Award,
  Stamp,
  ShieldCheck,
  Truck,
  PackageCheck,
  FileClock,
  FileWarning,
  type LucideIcon,
} from "lucide-react";

export const TEMPLATE_ICONS: Record<string, LucideIcon> = {
  "file-text": FileText,
  "file-spreadsheet": FileSpreadsheet,
  "file-image": FileImage,
  "file-check": FileCheck,
  "file-signature": FileSignature,
  briefcase: Briefcase,
  building: Building2,
  "clipboard-list": ClipboardList,
  "clipboard-check": ClipboardCheck,
  receipt: Receipt,
  calculator: Calculator,
  "file-search": FileSearch,
  scroll: ScrollText,
  award: Award,
  stamp: Stamp,
  shield: ShieldCheck,
  truck: Truck,
  package: PackageCheck,
  "file-clock": FileClock,
  "file-warning": FileWarning,
};

export const TEMPLATE_ICON_OPTIONS = Object.keys(TEMPLATE_ICONS).map((key) => ({
  key,
  label: key.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
}));

export function getIcon(key: string): LucideIcon {
  return TEMPLATE_ICONS[key] ?? FileText;
}
