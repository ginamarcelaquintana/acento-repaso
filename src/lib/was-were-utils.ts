import type { WasWereExercise } from '@/types/was-were-game';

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
    if (!/^(was|were)\b/i.test(norm)) {
      return `En interrogativa, "Was" o "Were" siempre va al inicio antes del sujeto (${exercise.subjectLabel}). Reordena las fichas empezando por el verbo.`;
    }
    return `¡Buen inicio con "${norm.split(' ')[0]}"! Ahora coloca el sujeto "${exercise.subjectLabel}" justo después y cierra con el complemento.`;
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
