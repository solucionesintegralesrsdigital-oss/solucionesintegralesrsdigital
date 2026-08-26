// ============================================================
// R&S DIGITAL - Utilidades para modo examen
// ============================================================
//
// - gradeExam(template, data): calcula el resultado de calificar una entrega
//   de examen comparando las respuestas del usuario con `correctOption` de
//   cada pregunta select.
// - formatPercentage / formatScore: helpers de presentación.
// ============================================================

import type { DocumentTemplate, ExamResult, TemplateField } from "./types";

/**
 * Califica una entrega de examen.
 *
 * Solo se califican los campos `select` que tengan `correctOption` definido
 * (y `options` no vacío). Los demás campos se ignoran para el puntaje.
 *
 * Si la plantilla no es examen o no hay preguntas calificables, retorna null.
 */
export function gradeExam(
  template: DocumentTemplate,
  data: Record<string, string>
): ExamResult | null {
  if (!template.isExam) return null;

  const passingScore =
    typeof template.passingScore === "number" &&
    template.passingScore >= 0 &&
    template.passingScore <= 100
      ? template.passingScore
      : 70;

  const gradedFields = template.fields.filter(
    (f) =>
      f.type === "select" &&
      Array.isArray(f.options) &&
      f.options.length > 0 &&
      typeof f.correctOption === "number" &&
      f.correctOption >= 0 &&
      f.correctOption < f.options.length
  );

  if (gradedFields.length === 0) return null;

  let totalPoints = 0;
  let earnedPoints = 0;
  const perQuestion: ExamResult["perQuestion"] = [];

  for (const field of gradedFields) {
    const points = typeof field.points === "number" && field.points > 0 ? field.points : 1;
    totalPoints += points;

    const userAnswer = (data[field.id] ?? "").trim();
    const correctAnswer = field.options![field.correctOption!];
    const isCorrect = userAnswer === correctAnswer;
    const pointsEarned = isCorrect ? points : 0;
    earnedPoints += pointsEarned;

    perQuestion.push({
      fieldId: field.id,
      label: field.label,
      userAnswer: userAnswer || "(sin respuesta)",
      correctAnswer,
      isCorrect,
      pointsEarned,
      pointsPossible: points,
    });
  }

  const percentage =
    totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 1000) / 10 : 0;
  const passed = percentage >= passingScore;

  return {
    totalPoints,
    earnedPoints,
    percentage,
    passed,
    passingScore,
    perQuestion,
  };
}

/**
 * Devuelve la etiqueta legible del resultado del examen.
 */
export function examStatusLabel(result: ExamResult | null | undefined): string {
  if (!result) return "—";
  return result.passed ? "APROBADO" : "NO APROBADO";
}

/**
 * Formatea el puntaje como "7.0 / 8.0 (87.5%)".
 */
export function formatScore(result: ExamResult | null | undefined): string {
  if (!result) return "—";
  return `${result.earnedPoints.toFixed(1)} / ${result.totalPoints.toFixed(1)} (${result.percentage.toFixed(1)}%)`;
}

/**
 * Cuenta cuántas preguntas calificables tiene una plantilla.
 */
export function countGradedQuestions(template: DocumentTemplate): number {
  return template.fields.filter(isGradedQuestion).length;
}

export function isGradedQuestion(field: TemplateField): boolean {
  return (
    field.type === "select" &&
    Array.isArray(field.options) &&
    field.options.length > 0 &&
    typeof field.correctOption === "number" &&
    field.correctOption >= 0 &&
    field.correctOption < field.options.length
  );
}
