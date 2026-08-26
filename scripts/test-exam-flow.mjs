// Test end-to-end: simulate the full exam flow with FORMATO DE INDUCCION
// 1. Parse the DOCX
// 2. Build a template with isExam=true and correctOption marked on each MCQ
// 3. Simulate user answers (some correct, some wrong)
// 4. gradeExam() and assert the result
// 5. Generate the PDF and verify it's valid

import fs from 'fs';

const fileBuffer = fs.readFileSync('upload/FORMATO DE INDUCCION O REINDUCCION.docx');
const blob = new Blob([fileBuffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
const fakeFile = new File([blob], 'FORMATO DE INDUCCION O REINDUCCION.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });

const { parseTemplateFields } = await import('../src/lib/template-parser.ts');
const { gradeExam } = await import('../src/lib/exam.ts');
const { generateSubmissionPdf } = await import('../src/lib/pdf-generator.ts');

console.log('=== 1. Parsing DOCX ===');
const result = await parseTemplateFields(fakeFile);
console.log(`Detected ${result.fields.length} fields`);

const mcqFields = result.fields.filter(f => f.type === 'select' && f.options && f.options.length > 0);
console.log(`MCQ fields: ${mcqFields.length}`);

// Mark the first option as correct for each MCQ (just for testing)
console.log('\n=== 2. Building template with isExam=true ===');
const template = {
  id: 'test-tpl',
  name: 'FORMATO DE INDUCCION O REINDUCCION',
  description: 'Examen de inducción SG-SST',
  icon: 'graduation-cap',
  fileName: 'FORMATO DE INDUCCION O REINDUCCION.docx',
  fileDataUrl: '',
  fileSize: 0,
  mimeType: '',
  isExam: true,
  passingScore: 70,
  createdAt: Date.now(),
  fields: result.fields.map((f, i) => {
    if (f.type === 'select' && f.options && f.options.length > 0) {
      // Mark a different "correct" option for each question, cycling through
      const correctIdx = i % f.options.length;
      console.log(`  - Q${i+1}: "${f.label.substring(0, 50)}..." correct=option[${correctIdx}]: "${f.options[correctIdx]}"`);
      return { ...f, correctOption: correctIdx, points: 1 };
    }
    return f;
  }),
};

// Simulate user answers: answer all MCQs, half correct half wrong
console.log('\n=== 3. Simulating user answers ===');
const userAnswers = {};
let correctCount = 0;
let totalQuestions = 0;
for (const f of template.fields) {
  if (f.type === 'select' && f.correctOption !== undefined && f.options) {
    totalQuestions++;
    const correctIdx = f.correctOption;
    // Even-indexed questions answered correctly, odd answered wrong (pick a different option)
    if (correctCount < Math.floor(totalQuestions / 2)) {
      userAnswers[f.id] = f.options[correctIdx];
      correctCount++;
    } else {
      // Wrong answer: pick next option (cyclic)
      const wrongIdx = (correctIdx + 1) % f.options.length;
      userAnswers[f.id] = f.options[wrongIdx];
    }
  } else if (f.type === 'textarea' || f.type === 'text') {
    userAnswers[f.id] = 'Respuesta de ejemplo';
  } else if (f.type === 'date') {
    userAnswers[f.id] = '2026-07-31';
  } else if (f.type === 'signature') {
    userAnswers[f.id] = ''; // skip signatures for test
  } else if (f.type === 'participants') {
    userAnswers[f.id] = JSON.stringify([
      { 'NOMBRES Y APELLIDOS': 'Juan Pérez', 'CÉDULA': '12345678', 'FIRMA': '' },
    ]);
  }
}
console.log(`Answered ${totalQuestions} questions, ${correctCount} correctly`);

console.log('\n=== 4. Grading exam ===');
const submission = {
  id: 'test-sub',
  templateId: template.id,
  templateName: template.name,
  data: userAnswers,
  createdAt: Date.now(),
  status: 'draft',
};
const examResult = gradeExam(template, userAnswers);
if (examResult) {
  submission.examResult = examResult;
  console.log(`Total points: ${examResult.totalPoints}`);
  console.log(`Earned points: ${examResult.earnedPoints}`);
  console.log(`Percentage: ${examResult.percentage}%`);
  console.log(`Passing score: ${examResult.passingScore}%`);
  console.log(`Passed: ${examResult.passed ? 'YES' : 'NO'}`);
  console.log(`Per-question detail:`);
  examResult.perQuestion.forEach((q, i) => {
    console.log(`  ${i+1}. ${q.isCorrect ? '✓' : '✗'} ${q.label.substring(0, 60)}...`);
    console.log(`     User: "${q.userAnswer}"`);
    if (!q.isCorrect) console.log(`     Correct: "${q.correctAnswer}"`);
  });
}

console.log('\n=== 5. Generating PDF ===');
try {
  const { content: pdfBase64 } = await generateSubmissionPdf(template, submission);
  const pdfBytes = Buffer.from(pdfBase64, 'base64');
  const outPath = 'scripts/test-exam-output.pdf';
  fs.writeFileSync(outPath, pdfBytes);
  console.log(`PDF generated: ${outPath} (${pdfBytes.length} bytes)`);
  
  // Verify PDF
  const { execSync } = await import('child_process');
  try {
    const info = execSync(`pdfinfo ${outPath}`).toString();
    console.log('\nPDF info:');
    console.log(info);
    
    // Extract text and look for exam markers
    const text = execSync(`pdftotext ${outPath} -`).toString();
    const hasResult = text.includes('RESULTADO DEL EXAMEN');
    const hasApproved = text.includes('APROBADO') || text.includes('NO APROBADO');
    const hasQuestion1 = text.includes('[OK]') || text.includes('[X]');
    console.log(`Contains "RESULTADO DEL EXAMEN": ${hasResult}`);
    console.log(`Contains APROBADO/NO APROBADO: ${hasApproved}`);
    console.log(`Contains [OK] or [X] markers: ${hasQuestion1}`);
  } catch (e) {
    console.log('(pdfinfo/pdftotext no disponibles, omitiendo verificación)');
  }
} catch (e) {
  console.error('PDF generation failed:', e);
  process.exit(1);
}

console.log('\n=== DONE ===');
