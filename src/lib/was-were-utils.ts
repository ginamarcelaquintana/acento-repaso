import type {
  WasWereCategoryGrade,
  WasWereExercise,
} from '@/types/was-were-game';

export function normalizeWasWereInput(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/\s+([?.!,])/g, '$1')
    .replace(/[.!?]+$/g, '')
    .trim();
}

export function matchesWasWereAnswer(
  rawInput: string,
  acceptedAnswers: string[],
  isOptionId = false
): boolean {
  if (isOptionId) {
    const cleanChoice = rawInput.trim().toLowerCase();
    return acceptedAnswers.some(
      (candidate) => candidate.trim().toLowerCase() === cleanChoice
    );
  }

  const cleanInput = normalizeWasWereInput(rawInput);
  if (!cleanInput) return false;

  return acceptedAnswers.some(
    (candidate) => normalizeWasWereInput(candidate) === cleanInput
  );
}

export function diagnoseWasWereMistake(
  rawInput: string,
  exercise: WasWereExercise
): string {
  const norm = normalizeWasWereInput(rawInput);
  if (!norm) {
    return 'Selecciona o escribe tu respuesta antes de comprobar.';
  }

  if (exercise.kind === 'transform-type') {
    if (norm === 'wasnt' || norm === 'werent') {
      return `¡Casi! Te faltó el apóstrofe en la contracción negativa (usa el botón rápido ' para escribir "${exercise.correctAnswer}").`;
    }
    if (norm === 'was' || norm === 'were') {
      return `Escribiste la forma afirmativa ("${norm}"), pero este reto pide la forma negativa (${exercise.correctAnswer} o ${exercise.acceptedAnswers[1] ?? 'not'}).`;
    }
    if (norm === "wasn't" || norm === 'was not' || norm === "weren't" || norm === 'were not') {
      return `Revisa el sujeto: ${exercise.subjectNote}. Por eso le corresponde "${exercise.correctAnswer}".`;
    }
    return `Transforma únicamente el verbo del pasado ("was" → "wasn't" o "were" → "weren't"). Recuerda: ${exercise.subjectNote}.`;
  }

  if (exercise.kind === 'word-order') {
    if (exercise.sectionId === 'interrogativa') {
      if (!/^(was|were)\b/i.test(norm)) {
        return `En interrogativa, "Was" o "Were" siempre va al inicio antes del sujeto (${exercise.subjectLabel}). Reordena las fichas empezando por el verbo.`;
      }
      return `¡Buen inicio con "${norm.split(' ')[0]}"! Ahora coloca el sujeto "${exercise.subjectLabel}" justo después y cierra con el complemento.`;
    }

    const expectedSubject = normalizeWasWereInput(exercise.subjectLabel);
    if (exercise.sectionId === 'afirmativa') {
      if (!norm.startsWith(expectedSubject)) {
        return `En afirmativa, empieza siempre con el sujeto ("${exercise.subjectLabel}"), seguido de "was" o "were" y luego el complemento.`;
      }
      return `¡Bien por empezar con "${exercise.subjectLabel}"! Ahora coloca justo después el verbo ("was" o "were") y cierra con el complemento.`;
    }

    if (!norm.startsWith(expectedSubject)) {
      return `En negativa, la estructura inicia con el sujeto ("${exercise.subjectLabel}"), seguido de "wasn't" o "weren't" y el complemento.`;
    }
    return `¡Buen inicio con "${exercise.subjectLabel}"! Ahora coloca "wasn't" o "weren't" justo después del sujeto y termina con el complemento.`;
  }

  if (exercise.kind === 'error-spot') {
    return `Esa oración está bien escrita en inglés. Revisa las otras opciones buscando un error en was / were, su forma negativa o el orden de la pregunta. ${exercise.progressiveHints[0]}`;
  }

  if (exercise.kind === 'correct-spot') {
    return `Esa oración tiene un error en was / were, en su forma negativa o en el orden de la pregunta. Busca entre las otras opciones la única completamente correcta. ${exercise.progressiveHints[0]}`;
  }

  if (exercise.kind === 'audio-short-answer') {
    const isYesAnswer = exercise.correctAnswer.toLowerCase().startsWith('yes');
    if (isYesAnswer && norm.startsWith('no')) {
      return `Observa la señal de respuesta (${exercise.shortAnswerCue?.label ?? '✓ Sí'}): la respuesta corta debe ser afirmativa ("Yes, ...").`;
    }
    if (!isYesAnswer && norm.startsWith('yes')) {
      return `Observa la señal de respuesta (${exercise.shortAnswerCue?.label ?? '✗ No'}): la respuesta corta debe ser negativa ("No, ...").`;
    }
    return `¡Ojo con el pronombre de respuesta! Para "${exercise.subjectLabel}", responde usando "${exercise.pronounEquivalent}" (${exercise.subjectNote}).`;
  }

  if (exercise.sectionId === 'negativa') {
    return `¡Cuidado con la concordancia en negativa! Recuerda: ${exercise.subjectNote}.`;
  }

  if (exercise.sectionId === 'interrogativa') {
    return `Fíjate primero en el sujeto de la pregunta: ${exercise.subjectNote}.`;
  }

  return `Revisa quién realiza la acción: ${exercise.subjectNote}. ${exercise.progressiveHints[0]}`;
}

export function computeCategoryQuizGrade(
  exercises: WasWereExercise[],
  items: Record<string, { solved?: boolean; wrongAttempts?: number }>
): WasWereCategoryGrade {
  const totalCount = exercises.length;
  let solvedCount = 0;
  let firstTryCount = 0;
  let totalMistakes = 0;
  let totalCredit = 0;

  for (const ex of exercises) {
    const st = items[ex.id];
    const wrongs = Math.max(0, st?.wrongAttempts ?? 0);
    totalMistakes += wrongs;
    if (st?.solved) {
      solvedCount += 1;
      if (wrongs === 0) {
        firstTryCount += 1;
      }
      totalCredit += 1 / (1 + wrongs);
    }
  }

  const completed = totalCount > 0 && solvedCount === totalCount;
  const rawGrade = totalCount > 0 ? (totalCredit / totalCount) * 5 : 0;
  let grade = Math.round(rawGrade * 10) / 10;

  if (totalMistakes > 0 && grade >= 5) {
    grade = 4.9;
  } else if (completed && totalMistakes === 0) {
    grade = 5.0;
  }

  let labelEs = 'Necesita repaso';
  let tone: WasWereCategoryGrade['tone'] = 'rose';
  if (grade === 5.0) {
    labelEs = '¡Perfecto · 5.0!';
    tone = 'emerald';
  } else if (grade >= 4.0) {
    labelEs = 'Sobresaliente';
    tone = 'emerald';
  } else if (grade >= 3.0) {
    labelEs = 'Aprobado';
    tone = 'blue';
  } else if (grade >= 2.0) {
    labelEs = 'Por reforzar';
    tone = 'amber';
  }

  return {
    grade,
    solvedCount,
    totalCount,
    firstTryCount,
    totalMistakes,
    completed,
    labelEs,
    tone,
  };
}
