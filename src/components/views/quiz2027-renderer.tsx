// ============================================================
// RENDERER DEL CUESTIONARIO "INDUCCIÓN 2027" (formulario)
// ------------------------------------------------------------
// Maneja los tipos de pregunta propios del formato 2027:
//   multi (varias X) · matrix (situaciones × tipos) · match (relacione)
//   vf (afirmaciones V/F) · vfshort (V/F + cortas) · shortmulti
//   (varias líneas) · imagehunt (imagen + 3 pares) · sinolist (SI/NO,
//   no califica) y también multiple/yesno.
//
// Contrato idéntico al QuizRenderer de SEACOR: la respuesta de cada
// pregunta vive en values[`${field.id}__q${i}`] — para multiple/yesno es
// el índice como texto; para los demás tipos es un JSON del payload
// ({checked, cells, matches, vf, shorts}) que el guardado serializa tal
// cual y el PDF evalúa con computeQuizScore2027.
// ============================================================
"use client";

import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import type { QuizQuestion, TemplateField } from "@/lib/types";

type Payload = {
  checked?: number[];
  cells?: (number | null)[];
  matches?: (number | null)[];
  vf?: ("V" | "F" | null)[];
  shorts?: string[];
};

function parsePayload(raw: string | undefined): Payload {
  if (!raw) return {};
  try {
    const p = JSON.parse(raw);
    return typeof p === "object" && p !== null ? (p as Payload) : {};
  } catch {
    return {};
  }
}

const COMPOSITE_KINDS = [
  "multi",
  "matrix",
  "match",
  "vf",
  "vfshort",
  "shortmulti",
  "imagehunt",
  "sinolist",
];

export function isQuiz2027Field(field: TemplateField): boolean {
  return (field.questions ?? []).some((q) => COMPOSITE_KINDS.includes(q.kind ?? ""));
}

export function Quiz2027Renderer({
  field,
  values,
  setValue,
}: {
  field: TemplateField;
  values: Record<string, string>;
  setValue: (fieldId: string, value: string) => void;
}) {
  const questions: QuizQuestion[] = field.questions ?? [];

  const groups = useMemo(() => {
    // Agrupar preguntas consecutivas por sección ("" = sección general).
    const out: { section: string; items: { q: QuizQuestion; idx: number }[] }[] = [];
    questions.forEach((q, idx) => {
      const section = q.section ?? "";
      const last = out[out.length - 1];
      if (last && last.section === section) last.items.push({ q, idx });
      else out.push({ section, items: [{ q, idx }] });
    });
    return out;
  }, [questions]);

  let answeredCount = 0;
  questions.forEach((_q, i) => {
    const v = values[`${field.id}__q${i}`];
    if (v !== undefined && v !== "" && v !== "{}") answeredCount++;
  });

  if (questions.length === 0) {
    return (
      <div className="space-y-1.5">
        <Label className="text-sm font-medium">{field.label}</Label>
        <p className="text-xs text-amber-700 bg-amber-50 rounded px-2 py-2">
          Este cuestionario no tiene preguntas definidas.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-medium flex items-center gap-1.5">
          {field.label}
          {field.required && <span className="text-destructive">*</span>}
        </Label>
        <Badge variant="secondary" className="text-xs">
          {answeredCount}/{questions.length} respondidas
        </Badge>
      </div>

      {groups.map((g, gi) => (
        <div key={gi} className="space-y-2">
          {g.section && (
            <div className="rounded-md bg-[#d9d9d9] border border-[#b9b9b9] px-3 py-1.5 text-center text-sm font-bold text-[#1a1a1a]">
              {g.section}
            </div>
          )}
          {g.items.map(({ q, idx }) => (
            <Question2027
              key={idx}
              q={q}
              num={idx + 1}
              answerKey={`${field.id}__q${idx}`}
              current={values[`${field.id}__q${idx}`]}
              setValue={setValue}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function Question2027({
  q,
  num,
  answerKey,
  current,
  setValue,
}: {
  q: QuizQuestion;
  num: number;
  answerKey: string;
  current: string | undefined;
  setValue: (fieldId: string, value: string) => void;
}) {
  const payload = parsePayload(current);
  const isComposite = COMPOSITE_KINDS.includes(q.kind ?? "");

  const setPayload = (patch: Partial<Payload>) => {
    setValue(answerKey, JSON.stringify({ ...payload, ...patch }));
  };

  const optBtn = (selected: boolean) =>
    `text-left text-xs rounded-md border px-2 py-1.5 leading-snug transition-colors ${
      selected
        ? "border-[#105090] bg-[#105090]/10 font-medium"
        : "border-[#C9D6E5] bg-white hover:border-[#105090]/60"
    }`;

  return (
    <div className="rounded-md border border-[#C9D6E5] bg-white p-2.5">
      <div className="flex items-start gap-2.5">
        <div className="flex-1 min-w-0 space-y-1.5">
          <p className="text-sm font-medium flex items-start gap-1.5">
            <span className="text-[#105090] font-bold shrink-0">{num}.</span>
            <span className="flex-1">{q.prompt}</span>
            {q.scored !== false && typeof q.valuation === "number" && q.valuation > 0 && (
              <span className="text-[10px] font-normal text-muted-foreground bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded shrink-0">
                {q.valuation} pts
              </span>
            )}
            {q.scored === false && (
              <span className="text-[10px] font-normal text-muted-foreground bg-amber-100 px-1.5 py-0.5 rounded shrink-0">
                No califica
              </span>
            )}
          </p>

          {/* ---------- Selección única / Sí-No ---------- */}
          {(q.kind === "multiple" || q.kind === "yesno") && (
            <div className="space-y-1 pl-5">
              {q.options.map((opt, optIdx) => {
                const selected = current === String(optIdx);
                const optImg = q.optionImages?.[optIdx];
                return (
                  <button
                    key={optIdx}
                    type="button"
                    className={`${optBtn(selected)} w-full flex items-start gap-2`}
                    onClick={() => setValue(answerKey, selected ? "" : String(optIdx))}
                  >
                    <span
                      className={`mt-0.5 size-4 shrink-0 rounded-sm border ${
                        selected ? "border-[#105090] bg-[#105090] text-white" : "border-[#8aa0b8]"
                      } flex items-center justify-center text-[10px] font-bold`}
                    >
                      {selected ? "✕" : ""}
                    </span>
                    <span className="flex-1 min-w-0">
                      {opt}
                      {optImg && optImg.startsWith("data:image/") && (
                        <img
                          src={optImg}
                          alt={`Opción ${optIdx + 1}`}
                          className="mt-1 max-h-16 max-w-[120px] object-contain rounded border border-[#C9D6E5]"
                        />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* ---------- Marcar TODAS las correctas ---------- */}
          {q.kind === "multi" && (
            <div className="space-y-1 pl-5">
              {q.options.map((opt, optIdx) => {
                const checked = (payload.checked ?? []).includes(optIdx);
                return (
                  <button
                    key={optIdx}
                    type="button"
                    className={`${optBtn(checked)} w-full flex items-start gap-2`}
                    onClick={() => {
                      const set = new Set(payload.checked ?? []);
                      if (set.has(optIdx)) set.delete(optIdx);
                      else set.add(optIdx);
                      setPayload({ checked: Array.from(set).sort((a, b) => a - b) });
                    }}
                  >
                    <span
                      className={`mt-0.5 size-4 shrink-0 rounded-sm border ${
                        checked ? "border-[#105090] bg-[#105090] text-white" : "border-[#8aa0b8]"
                      } flex items-center justify-center text-[10px] font-bold`}
                    >
                      {checked ? "✕" : ""}
                    </span>
                    <span className="flex-1">{opt}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* ---------- Tabla situaciones × tipos ---------- */}
          {q.kind === "matrix" && (
            <div className="pl-1 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    <th className="text-left font-medium pb-1 pr-2 w-[38%]"></th>
                    {(q.matrixColumns ?? []).map((c, ci) => (
                      <th key={ci} className="font-medium pb-1 px-1 text-center text-[10px] leading-tight min-w-[64px]">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(q.matrixRows ?? []).map((row, ri) => {
                    const picked = payload.cells?.[ri] ?? null;
                    return (
                      <tr key={ri} className="border-t border-[#E3EBF3]">
                        <td className="py-1.5 pr-2 text-left leading-snug">{row}</td>
                        {(q.matrixColumns ?? []).map((_c, ci) => (
                          <td key={ci} className="py-1.5 px-1 text-center">
                            <button
                              type="button"
                              aria-label={`Fila ${ri + 1} columna ${ci + 1}`}
                              className={`size-5 rounded-sm border mx-auto ${
                                picked === ci
                                  ? "border-[#105090] bg-[#105090] text-white text-[11px] font-bold"
                                  : "border-[#8aa0b8] bg-white hover:border-[#105090]/60"
                              }`}
                              onClick={() => {
                                const cells = [...(payload.cells ?? [])];
                                cells[ri] = picked === ci ? null : ci;
                                // garantir longitud completa
                                for (let k = 0; k < (q.matrixRows ?? []).length; k++) {
                                  if (cells[k] === undefined) cells[k] = null;
                                }
                                setPayload({ cells });
                              }}
                            >
                              {picked === ci ? "✕" : ""}
                            </button>
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* ---------- Relacione por letra ---------- */}
          {q.kind === "match" && (
            <div className="pl-5 space-y-1.5">
              {(q.matchItems ?? []).map((item, ii) => {
                const picked = payload.matches?.[ii] ?? null;
                return (
                  <div key={ii} className="flex items-center gap-2 text-xs">
                    <span className="flex-1 leading-snug">{item}</span>
                    <span className="text-muted-foreground">→</span>
                    <select
                      aria-label={`Relación para: ${item}`}
                      value={picked === null ? "" : String(picked)}
                      onChange={(e) => {
                        const matches = [...(payload.matches ?? [])];
                        for (let k = 0; k < (q.matchItems ?? []).length; k++) {
                          if (matches[k] === undefined) matches[k] = null;
                        }
                        matches[ii] = e.target.value === "" ? null : parseInt(e.target.value, 10);
                        setPayload({ matches });
                      }}
                      className="rounded-md border border-[#C9D6E5] bg-white px-1.5 py-1 text-xs w-[190px] shrink-0"
                    >
                      <option value="">—</option>
                      {(q.matchOptions ?? []).map((opt, oi) => (
                        <option key={oi} value={String(oi)}>
                          {String.fromCharCode(97 + oi)}) {opt.length > 42 ? opt.slice(0, 42) + "…" : opt}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
              <div className="rounded border border-[#E3EBF3] bg-[#F5F8FB] p-2 space-y-0.5">
                {(q.matchOptions ?? []).map((opt, oi) => (
                  <p key={oi} className="text-[11px] text-muted-foreground leading-snug">
                    <b className="text-[#105090]">{String.fromCharCode(97 + oi)})</b> {opt}
                  </p>
                ))}
              </div>
            </div>
          )}

          {/* ---------- Afirmaciones V/F ---------- */}
          {(q.kind === "vf" || q.kind === "vfshort") && (
            <div className="pl-1 space-y-1.5">
              {(q.matrixRows ?? []).map((row, ri) => {
                const picked = payload.vf?.[ri] ?? null;
                return (
                  <div key={ri} className="flex items-start gap-2 text-xs border-t border-[#E3EBF3] pt-1.5 first:border-t-0">
                    <span className="flex-1 leading-snug">{row}</span>
                    <div className="flex gap-1 shrink-0">
                      {(["V", "F"] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          aria-label={`${v} — ${row.slice(0, 30)}`}
                          className={`size-7 rounded-md border text-[11px] font-bold ${
                            picked === v
                              ? "border-[#105090] bg-[#105090] text-white"
                              : "border-[#8aa0b8] bg-white hover:border-[#105090]/60"
                          }`}
                          onClick={() => {
                            const vf = [...(payload.vf ?? [])];
                            for (let k = 0; k < (q.matrixRows ?? []).length; k++) {
                              if (vf[k] === undefined) vf[k] = null;
                            }
                            vf[ri] = picked === v ? null : v;
                            setPayload({ vf });
                          }}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* ---------- Respuesta corta multi-criterio ---------- */}
          {(q.kind === "shortmulti" || q.kind === "vfshort" || q.kind === "imagehunt") && (
            <ShortInputs q={q} payload={payload} setPayload={setPayload} />
          )}

          {/* ---------- Listas SI/NO (no califican) ---------- */}
          {q.kind === "sinolist" && (
            <div className="pl-1 overflow-x-auto">
              <table className="w-full text-xs">
                <tbody>
                  {(q.matrixRows ?? []).map((row, ri) => {
                    const picked = payload.cells?.[ri] ?? null;
                    return (
                      <tr key={ri} className="border-t border-[#E3EBF3]">
                        <td className="py-1.5 pr-2 leading-snug">{row}</td>
                        {(q.matrixColumns ?? []).map((_c, ci) => (
                          <td key={ci} className="py-1.5 px-1 text-center w-[64px]">
                            <button
                              type="button"
                              aria-label={`Fila ${ri + 1}: ${q.matrixColumns?.[ci]}`}
                              className={`size-5 rounded-sm border mx-auto ${
                                picked === ci
                                  ? "border-[#105090] bg-[#105090] text-white text-[11px] font-bold"
                                  : "border-[#8aa0b8] bg-white hover:border-[#105090]/60"
                              }`}
                              onClick={() => {
                                const cells = [...(payload.cells ?? [])];
                                for (let k = 0; k < (q.matrixRows ?? []).length; k++) {
                                  if (cells[k] === undefined) cells[k] = null;
                                }
                                cells[ri] = picked === ci ? null : ci;
                                setPayload({ cells });
                              }}
                            >
                              {picked === ci ? "✕" : ""}
                            </button>
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Imagen de la pregunta (plantilla) a la derecha */}
        {q.image && q.image.startsWith("data:image/") && (
          <div className="w-[180px] shrink-0 flex items-center justify-center">
            <img
              src={q.image}
              alt={`Imagen pregunta ${num}`}
              className="max-h-[140px] max-w-full object-contain rounded border border-[#C9D6E5] bg-white"
            />
          </div>
        )}
      </div>
    </div>
  );
}

/** Inputs de texto para shortmulti / vfshort / imagehunt. */
function ShortInputs({
  q,
  payload,
  setPayload,
}: {
  q: QuizQuestion;
  payload: Payload;
  setPayload: (patch: Partial<Payload>) => void;
}) {
  const crit = q.shortCriteria ?? [];
  const shorts = payload.shorts ?? [];
  const setShort = (i: number, v: string) => {
    const arr = [...shorts];
    while (arr.length < Math.max(i + 1, arr.length)) arr.push("");
    arr[i] = v;
    setPayload({ shorts: arr });
  };

  // imagehunt: 2 criterios (peligro / riesgo) × N líneas → pares por fila
  if (q.kind === "imagehunt" && crit.length === 2) {
    const half = crit[0].lines || 3;
    return (
      <div className="pl-5 space-y-1.5">
        {Array.from({ length: half }, (_x, k) => (
          <div key={k} className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-medium shrink-0">{k + 1}.</span>
            <input
              value={shorts[k] ?? ""}
              onChange={(e) => setShort(k, e.target.value)}
              placeholder="Peligro encontrado…"
              aria-label={`Peligro ${k + 1}`}
              className="flex-1 min-w-[140px] rounded-md border border-[#C9D6E5] bg-white px-2 py-1 text-xs focus:outline-none focus:border-[#105090]"
            />
            <span className="text-muted-foreground shrink-0">→</span>
            <input
              value={shorts[half + k] ?? ""}
              onChange={(e) => setShort(half + k, e.target.value)}
              placeholder="Riesgo que puede generar…"
              aria-label={`Riesgo ${k + 1}`}
              className="flex-1 min-w-[140px] rounded-md border border-[#C9D6E5] bg-white px-2 py-1 text-xs focus:outline-none focus:border-[#105090]"
            />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="pl-5 space-y-2">
      {crit.map((c, ci) => {
        // índice base de las líneas de este criterio en el arreglo shorts
        const base = crit.slice(0, ci).reduce((s, x) => s + (x.lines || 0), 0);
        return (
          <div key={ci} className="space-y-1">
            {c.label && (
              <p className="text-[11px] font-semibold text-muted-foreground uppercase">{c.label}</p>
            )}
            {Array.from({ length: c.lines || 0 }, (_x, k) => (
              <input
                key={k}
                value={shorts[base + k] ?? ""}
                onChange={(e) => setShort(base + k, e.target.value)}
                placeholder={(c.lines || 0) > 1 ? `${k + 1}.` : "Escribe tu respuesta…"}
                aria-label={`${c.label || "Respuesta"} ${k + 1}`}
                className="w-full rounded-md border border-[#C9D6E5] bg-white px-2 py-1 text-xs focus:outline-none focus:border-[#105090]"
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}
