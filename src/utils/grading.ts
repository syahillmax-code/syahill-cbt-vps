import type { Question } from '../types';

function parseNumericInput(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const raw = String(val ?? '').trim().replace(',', '.');
  if (!raw) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

export function isQuestionAnswerCorrect(
  q: Question,
  ans: unknown,
  manualEssayScores?: Record<string, number>
): boolean {
  if (q.type === 'description') return false;

  if (q.type === 'multiple_choice') {
    return ans !== null && ans !== undefined && Number(ans) === Number(q.correctAnswer);
  }

  if (q.type === 'true_false') {
    const expectedArr = Array.isArray(q.correctAnswer)
      ? q.correctAnswer.map(Number)
      : [Number(q.correctAnswer) || 0];
    const statementCount = Math.max(1, q.options.length);
    let matched = 0;

    if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
      const ansMap = ans as Record<string, number>;
      for (let i = 0; i < statementCount; i++) {
        if (
          ansMap[String(i)] !== undefined &&
          Number(ansMap[String(i)]) === (expectedArr[i] ?? 0)
        ) {
          matched += 1;
        }
      }
    } else if (ans !== null && ans !== undefined) {
      if (Number(ans) === (expectedArr[0] ?? 0)) matched = 1;
    }

    return matched === statementCount;
  }

  if (q.type === 'multiple_select') {
    const expected = Array.isArray(q.correctAnswer)
      ? [...q.correctAnswer].map(Number).sort((a, b) => a - b)
      : [];
    const given = Array.isArray(ans) ? [...ans].map(Number).sort((a, b) => a - b) : [];
    return (
      expected.length > 0 &&
      expected.length === given.length &&
      expected.every((v, i) => v === given[i])
    );
  }

  if (q.type === 'short_answer') {
    const expectedText = String(q.correctAnswer ?? '').trim().toLowerCase();
    const givenText = String(ans ?? '').trim().toLowerCase();
    return Boolean(expectedText) && givenText === expectedText;
  }

  if (q.type === 'matching') {
    const pairs = q.matchingPairs ?? [];
    if (pairs.length === 0 || !ans || typeof ans !== 'object' || Array.isArray(ans)) {
      return false;
    }
    const ansMap = ans as Record<string, string>;
    return pairs.every(
      (pair, idx) => String(ansMap[String(idx)] ?? '').trim() === pair.right.trim()
    );
  }

  if (q.type === 'ordering') {
    const itemCount = q.options.length;
    return (
      itemCount > 0 &&
      Array.isArray(ans) &&
      ans.length === itemCount &&
      ans.every((v, i) => Number(v) === i)
    );
  }

  if (q.type === 'cloze_select') {
    const blanks = q.clozeBlanks ?? [];
    if (blanks.length === 0 || !ans || typeof ans !== 'object' || Array.isArray(ans)) {
      return false;
    }
    const ansMap = ans as Record<string, number>;
    return blanks.every((blank) => {
      const picked = ansMap[String(blank.index)];
      return picked !== undefined && picked !== null && Number(picked) === blank.correctIndex;
    });
  }

  if (q.type === 'drag_drop_text') {
    const expectedAnswers = q.dragDropItems?.answers ?? [];
    if (expectedAnswers.length === 0 || !ans || typeof ans !== 'object' || Array.isArray(ans)) {
      return false;
    }
    const ansMap = ans as Record<string, string>;
    return expectedAnswers.every(
      (item) =>
        String(ansMap[String(item.index)] ?? '').trim().toLowerCase() ===
        item.text.trim().toLowerCase()
    );
  }

  if (q.type === 'numerical') {
    const expectedVal =
      q.numericalConfig?.answer ?? parseNumericInput(q.correctAnswer) ?? Number.NaN;
    const tolerance = Math.abs(q.numericalConfig?.tolerance ?? 0);
    const givenVal = parseNumericInput(ans);
    return (
      Number.isFinite(expectedVal) &&
      givenVal !== null &&
      Math.abs(givenVal - expectedVal) <= tolerance + 1e-9
    );
  }

  if (q.type === 'essay' && manualEssayScores) {
    const weight = q.weight || 10;
    const essayPts = Math.min(weight, Math.max(0, Number(manualEssayScores[q.id] ?? 0)));
    return essayPts >= weight * 0.6;
  }

  return false;
}

export function gradeExamQuestions(
  examQuestions: Question[],
  answers: Record<string, unknown> | undefined,
  manualEssayScores?: Record<string, number>
) {
  let earnedWeight = 0;
  let totalWeight = 0;
  let correctCount = 0;
  let gradableCount = 0;
  let needsManualGrading = false;
  const essayScores: Record<string, number> = {};

  for (const q of examQuestions) {
    if (q.type === 'description') {
      continue;
    }

    gradableCount += 1;
    const weight = q.weight || 10;
    totalWeight += weight;
    const ans = answers?.[q.id];

    if (q.type === 'multiple_choice') {
      if (isQuestionAnswerCorrect(q, ans)) {
        earnedWeight += weight;
        correctCount += 1;
      }
    } else if (q.type === 'true_false') {
      const expectedArr = Array.isArray(q.correctAnswer)
        ? q.correctAnswer.map(Number)
        : [Number(q.correctAnswer) || 0];
      const statementCount = Math.max(1, q.options.length);
      let matched = 0;

      if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
        const ansMap = ans as Record<string, number>;
        for (let i = 0; i < statementCount; i++) {
          if (
            ansMap[String(i)] !== undefined &&
            Number(ansMap[String(i)]) === (expectedArr[i] ?? 0)
          ) {
            matched += 1;
          }
        }
      } else if (ans !== null && ans !== undefined) {
        if (Number(ans) === (expectedArr[0] ?? 0)) matched = 1;
      }

      earnedWeight += weight * (matched / statementCount);
      if (matched === statementCount) {
        correctCount += 1;
      }
    } else if (q.type === 'multiple_select') {
      if (isQuestionAnswerCorrect(q, ans)) {
        earnedWeight += weight;
        correctCount += 1;
      }
    } else if (q.type === 'short_answer') {
      if (isQuestionAnswerCorrect(q, ans)) {
        earnedWeight += weight;
        correctCount += 1;
      }
    } else if (q.type === 'matching') {
      const pairs = q.matchingPairs ?? [];
      const pairCount = Math.max(1, pairs.length);
      let matched = 0;
      if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
        const ansMap = ans as Record<string, string>;
        pairs.forEach((pair, idx) => {
          const givenRight = String(ansMap[String(idx)] ?? '').trim();
          if (givenRight && givenRight === pair.right.trim()) {
            matched += 1;
          }
        });
      }
      earnedWeight += weight * (matched / pairCount);
      if (pairs.length > 0 && matched === pairs.length) {
        correctCount += 1;
      }
    } else if (q.type === 'ordering') {
      const itemCount = q.options.length;
      if (itemCount > 0 && Array.isArray(ans) && ans.length === itemCount) {
        let matched = 0;
        for (let i = 0; i < itemCount; i++) {
          if (Number(ans[i]) === i) {
            matched += 1;
          }
        }
        earnedWeight += weight * (matched / itemCount);
        if (matched === itemCount) {
          correctCount += 1;
        }
      }
    } else if (q.type === 'cloze_select') {
      const blanks = q.clozeBlanks ?? [];
      const blankCount = Math.max(1, blanks.length);
      let matched = 0;
      if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
        const ansMap = ans as Record<string, number>;
        blanks.forEach((blank) => {
          const picked = ansMap[String(blank.index)];
          if (picked !== undefined && picked !== null && Number(picked) === blank.correctIndex) {
            matched += 1;
          }
        });
      }
      earnedWeight += weight * (matched / blankCount);
      if (blanks.length > 0 && matched === blanks.length) {
        correctCount += 1;
      }
    } else if (q.type === 'drag_drop_text') {
      const expectedAnswers = q.dragDropItems?.answers ?? [];
      const blankCount = Math.max(1, expectedAnswers.length);
      let matched = 0;
      if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
        const ansMap = ans as Record<string, string>;
        expectedAnswers.forEach((item) => {
          const givenWord = String(ansMap[String(item.index)] ?? '').trim().toLowerCase();
          if (givenWord && givenWord === item.text.trim().toLowerCase()) {
            matched += 1;
          }
        });
      }
      earnedWeight += weight * (matched / blankCount);
      if (expectedAnswers.length > 0 && matched === expectedAnswers.length) {
        correctCount += 1;
      }
    } else if (q.type === 'numerical') {
      if (isQuestionAnswerCorrect(q, ans)) {
        earnedWeight += weight;
        correctCount += 1;
      }
    } else if (q.type === 'essay') {
      if (manualEssayScores) {
        const essayPts = Math.min(weight, Math.max(0, Number(manualEssayScores[q.id] ?? 0)));
        earnedWeight += essayPts;
        if (essayPts >= weight * 0.6) correctCount += 1;
      } else {
        needsManualGrading = true;
        essayScores[q.id] = 0;
      }
    }
  }

  const score = totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 100) : 0;

  return {
    score,
    correctCount,
    totalQuestions: gradableCount,
    needsManualGrading,
    essayScores,
  };
}
