'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Flame,
  Headphones,
  Image as ImageIcon,
  Info,
  Languages,
  Lock,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type {
  WasWereCategoryGrade,
  WasWereCategoryId,
  WasWereExercise,
  WasWereSection,
} from '@/types/was-were-game';
import { PRAISE_EN, PhraseDeck } from '@/data/tutor-phrases';
import {
  TOTAL_WAS_WERE_EXERCISES,
  WAS_WERE_SECTIONS,
  WAS_WERE_STRUCTURE_RULES,
  WAS_WERE_SUBJECT_GUIDE,
} from '@/data/was-were-game';
import {
  computeCategoryQuizGrade,
  diagnoseWasWereMistake,
  matchesWasWereAnswer,
} from '@/lib/was-were-utils';
import { voiceEngine } from '@/lib/voice-engine';
import { TutorBubble, type TutorMood } from './TutorBubble';

const WAS_WERE_STORAGE_KEY = 'accento_was_were_v5';

type ConfidenceRating = 'clear' | 'medium' | 'doubt';

interface WasWereExerciseState {
  solved?: boolean;
  attempts?: number;
  wrongAttempts?: number;
  hintLevel?: 0 | 1 | 2 | 3;
  selectedOption?: string;
  textInput?: string;
  orderedTokenIndices?: number[];
  confidence?: ConfidenceRating;
  feedbackNote?: string;
  aiTutorReply?: string;
}

interface WasWereStore {
  streak: number;
  items: Record<string, WasWereExerciseState>;
}

interface WasWereGameProps {
  voiceMuted?: boolean;
  onBack: () => void;
}

const DEFAULT_STORE: WasWereStore = {
  streak: 0,
  items: {},
};

function loadWasWereStore(): WasWereStore {
  if (typeof window === 'undefined') return DEFAULT_STORE;
  try {
    const raw = window.localStorage.getItem(WAS_WERE_STORAGE_KEY);
    if (!raw) return DEFAULT_STORE;
    const parsed = JSON.parse(raw) as Partial<WasWereStore> | null;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_STORE;
    return {
      streak: typeof parsed.streak === 'number' ? parsed.streak : 0,
      items:
        parsed.items && typeof parsed.items === 'object' ? parsed.items : {},
    };
  } catch {
    return DEFAULT_STORE;
  }
}

function saveWasWereStore(store: WasWereStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WAS_WERE_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

export function WasWereGame({
  voiceMuted = false,
  onBack,
}: WasWereGameProps) {
  const [categoryId, setCategoryId] = useState<WasWereCategoryId>(
    WAS_WERE_SECTIONS[0].id
  );
  const [exerciseIdx, setExerciseIdx] = useState(0);
  const [showSummary, setShowSummary] = useState(false);
  const [showQuickGuide, setShowQuickGuide] = useState(false);

  const [store, setStore] = useState<WasWereStore>(DEFAULT_STORE);
  const [hydrated, setHydrated] = useState(false);

  const [tutorMessage, setTutorMessage] = useState(
    'Identifica primero quién es el sujeto (o qué pronombre lo reemplaza) y elige entre was y were para avanzar.'
  );
  const [tutorMood, setTutorMood] = useState<TutorMood>('neutral');
  const [activeClue, setActiveClue] = useState<string | undefined>(undefined);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const [doubtDraft, setDoubtDraft] = useState('');
  const [tutorLoading, setTutorLoading] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastActivityRef = useRef<number>(0);
  const praiseDeckRef = useRef(new PhraseDeck(PRAISE_EN));

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      setStore(loadWasWereStore());
      lastActivityRef.current = Date.now();
      setHydrated(true);
    });
    return () => {
      window.cancelAnimationFrame(raf);
      voiceEngine.stop();
    };
  }, []);

  useEffect(() => {
    if (hydrated) {
      saveWasWereStore(store);
    }
  }, [store, hydrated]);

  const currentSection: WasWereSection = useMemo(
    () =>
      WAS_WERE_SECTIONS.find((sec) => sec.id === categoryId) ??
      WAS_WERE_SECTIONS[0],
    [categoryId]
  );

  const exercises = currentSection.exercises;
  const exercise: WasWereExercise | undefined =
    exercises[exerciseIdx] ?? exercises[0];

  const exState: WasWereExerciseState = useMemo(
    () => (exercise ? store.items[exercise.id] ?? {} : {}),
    [store.items, exercise]
  );

  const isSolved = Boolean(exState.solved);
  const hintLevel: 0 | 1 | 2 | 3 = exState.hintLevel ?? 0;

  const isIndexUnlocked = useCallback(
    (secExercises: WasWereExercise[], idx: number): boolean => {
      if (idx <= 0) return true;
      for (let i = 0; i < idx; i += 1) {
        if (!store.items[secExercises[i].id]?.solved) return false;
      }
      return true;
    },
    [store.items]
  );

  const registerActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
  }, []);

  const updateExerciseState = useCallback(
    (
      exId: string,
      updater: (prev: WasWereExerciseState) => WasWereExerciseState,
      nextStreak?: number | ((prevStreak: number) => number)
    ) => {
      setStore((prev) => ({
        streak:
          typeof nextStreak === 'function'
            ? nextStreak(prev.streak)
            : typeof nextStreak === 'number'
              ? nextStreak
              : prev.streak,
        items: {
          ...prev.items,
          [exId]: updater(prev.items[exId] ?? {}),
        },
      }));
    },
    []
  );

  const speakEnglish = useCallback((phrase: string, slow = false) => {
    voiceEngine.speak({
      text: phrase,
      mode: 'en-gb',
      targetLang: 'en',
      slow,
      muted: false,
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
    });
  }, []);

  const speakCoach = useCallback(
    (message: string, mood: TutorMood, clue?: string) => {
      setTutorMessage(message);
      setTutorMood(mood);
      setActiveClue(clue);
      if (!voiceMuted) {
        voiceEngine.speak({
          text: clue ?? message,
          mode: 'es-CO',
          targetLang: 'en',
          muted: false,
          onStart: () => setIsSpeaking(true),
          onEnd: () => setIsSpeaking(false),
        });
      }
    },
    [voiceMuted]
  );

  // Preload British English audio for current and upcoming exercise
  useEffect(() => {
    if (!hydrated || !exercise || showSummary || voiceMuted) return;

    void voiceEngine.preload({
      text: exercise.spokenEnglish,
      mode: 'en-gb',
      targetLang: 'en',
    });

    if (exercise.affirmativeCue) {
      void voiceEngine.preload({
        text: exercise.affirmativeCue,
        mode: 'en-gb',
        targetLang: 'en',
      });
    }

    const nextEx = exercises[exerciseIdx + 1];
    if (nextEx) {
      void voiceEngine.preload({
        text: nextEx.spokenEnglish,
        mode: 'en-gb',
        targetLang: 'en',
      });
    }
  }, [hydrated, exercise, exercises, exerciseIdx, showSummary, voiceMuted]);

  // Background coaching progression on idle pauses without showing any clock UI
  useEffect(() => {
    if (!hydrated || !exercise || isSolved || showSummary) return;

    const intervalId = window.setInterval(() => {
      const idleMs = Date.now() - lastActivityRef.current;

      if (idleMs >= 90_000 && hintLevel < 3) {
        const clue = exercise.progressiveHints[2];
        updateExerciseState(exercise.id, (prev) => ({ ...prev, hintLevel: 3 }));
        speakCoach(
          'Aquí tienes la tercera orientación para cerrar este punto:',
          'coaching',
          clue
        );
      } else if (idleMs >= 60_000 && hintLevel < 2) {
        const clue = exercise.progressiveHints[1];
        updateExerciseState(exercise.id, (prev) => ({ ...prev, hintLevel: 2 }));
        speakCoach(
          'Observa esta segunda pista sobre el sujeto y su forma:',
          'coaching',
          clue
        );
      } else if (idleMs >= 30_000 && hintLevel < 1) {
        const clue = exercise.progressiveHints[0];
        updateExerciseState(exercise.id, (prev) => ({ ...prev, hintLevel: 1 }));
        speakCoach(
          'Te comparto una pista automática para orientarte:',
          'coaching',
          clue
        );
      }
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [
    hydrated,
    exercise,
    isSolved,
    showSummary,
    hintLevel,
    updateExerciseState,
    speakCoach,
  ]);

  const navigateToExercise = useCallback(
    (targetCatId: WasWereCategoryId, idx: number) => {
      voiceEngine.stop();
      setIsSpeaking(false);
      registerActivity();
      setShowSummary(false);
      setCategoryId(targetCatId);
      setExerciseIdx(idx);

      const sec =
        WAS_WERE_SECTIONS.find((s) => s.id === targetCatId) ??
        WAS_WERE_SECTIONS[0];
      const nextEx = sec.exercises[idx];
      if (nextEx) {
        const saved = store.items[nextEx.id];
        if (saved?.solved) {
          setTutorMood('praise');
          setActiveClue(undefined);
          setTutorMessage(nextEx.feedbackEs);
        } else {
          setTutorMood('neutral');
          setActiveClue(undefined);
          setTutorMessage(nextEx.promptEs);
        }
      }
    },
    [registerActivity, store.items]
  );

  const handleSelectCategory = (targetSec: WasWereSection) => {
    const firstUnsolved = targetSec.exercises.findIndex(
      (ex) => !store.items[ex.id]?.solved
    );
    navigateToExercise(
      targetSec.id,
      firstUnsolved >= 0 ? firstUnsolved : 0
    );
  };

  const builtSentence = useMemo(() => {
    if (!exercise || exercise.kind !== 'word-order' || !exercise.wordTokens) {
      return '';
    }
    const indices = exState.orderedTokenIndices ?? [];
    return indices
      .map((i) => exercise.wordTokens?.[i] ?? '')
      .filter(Boolean)
      .join(' ');
  }, [exercise, exState.orderedTokenIndices]);

  const markSolved = useCallback(
    (targetExercise: WasWereExercise) => {
      const praise = praiseDeckRef.current.next();
      updateExerciseState(
        targetExercise.id,
        (prev) => ({
          ...prev,
          solved: true,
          attempts: (prev.attempts ?? 0) + 1,
        }),
        (prevStreak) => prevStreak + 1
      );

      setTutorMood('praise');
      setActiveClue(undefined);
      setTutorMessage(`${praise.display} ${targetExercise.feedbackEs}`);

      if (!voiceMuted) {
        const clipToPlay =
          targetExercise.kind === 'audio-short-answer'
            ? `${targetExercise.spokenEnglish} ${targetExercise.correctAnswer}`
            : targetExercise.spokenEnglish;
        voiceEngine.speak({
          text: clipToPlay,
          mode: 'en-gb',
          targetLang: 'en',
          muted: false,
          onStart: () => setIsSpeaking(true),
          onEnd: () => setIsSpeaking(false),
        });
      }
    },
    [updateExerciseState, voiceMuted]
  );

  const handleCheckAnswer = () => {
    if (!exercise || isSolved) return;
    registerActivity();

    let rawAnswer = '';
    let isOptionId = false;

    if (exercise.kind === 'transform-type') {
      rawAnswer = exState.textInput ?? '';
    } else if (exercise.kind === 'word-order') {
      rawAnswer = builtSentence;
    } else {
      rawAnswer = exState.selectedOption ?? '';
      isOptionId = true;
    }

    if (!rawAnswer.trim()) {
      speakCoach(
        exercise.kind === 'transform-type'
          ? 'Escribe primero la forma negativa en el cuadro antes de comprobar.'
          : exercise.kind === 'word-order'
            ? exercise.sectionId === 'interrogativa'
              ? 'Toca las palabras en orden para armar la pregunta antes de comprobar.'
              : 'Toca las palabras en orden para armar la oración antes de comprobar.'
            : 'Elige una de las opciones antes de comprobar tu respuesta.',
        'coaching'
      );
      return;
    }

    const ok = matchesWasWereAnswer(
      rawAnswer,
      exercise.acceptedAnswers,
      isOptionId
    );

    if (ok) {
      markSolved(exercise);
      return;
    }

    const diagnosis = diagnoseWasWereMistake(rawAnswer, exercise);
    const nextAttempts = (exState.attempts ?? 0) + 1;
    const bumpedHint = Math.min(3, Math.max(hintLevel, nextAttempts)) as
      | 0
      | 1
      | 2
      | 3;

    updateExerciseState(
      exercise.id,
      (prev) => ({
        ...prev,
        attempts: nextAttempts,
        wrongAttempts: (prev.wrongAttempts ?? 0) + 1,
        hintLevel: bumpedHint,
      }),
      0
    );

    const hintToShow =
      bumpedHint > 0 ? exercise.progressiveHints[bumpedHint - 1] : undefined;
    speakCoach(diagnosis, 'coaching', hintToShow);
  };

  const handleInsertApostrophe = () => {
    if (!exercise || isSolved) return;
    registerActivity();
    const el = inputRef.current;
    const current = exState.textInput ?? '';

    if (el && typeof el.selectionStart === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd ?? start;
      const nextVal = `${current.slice(0, start)}'${current.slice(end)}`;
      updateExerciseState(exercise.id, (prev) => ({
        ...prev,
        textInput: nextVal,
      }));
      window.requestAnimationFrame(() => {
        el.focus();
        const cursor = start + 1;
        el.setSelectionRange(cursor, cursor);
      });
    } else {
      updateExerciseState(exercise.id, (prev) => ({
        ...prev,
        textInput: `${current}'`,
      }));
      el?.focus();
    }
  };

  const handleTapWordToken = (tokenIdx: number) => {
    if (!exercise || isSolved) return;
    registerActivity();
    updateExerciseState(exercise.id, (prev) => {
      const current = prev.orderedTokenIndices ?? [];
      if (current.includes(tokenIdx)) return prev;
      return {
        ...prev,
        orderedTokenIndices: [...current, tokenIdx],
      };
    });
  };

  const handleRemovePlacedToken = (positionIdx: number) => {
    if (!exercise || isSolved) return;
    registerActivity();
    updateExerciseState(exercise.id, (prev) => {
      const current = prev.orderedTokenIndices ?? [];
      return {
        ...prev,
        orderedTokenIndices: current.filter((_, i) => i !== positionIdx),
      };
    });
  };

  const handleClearWordOrder = () => {
    if (!exercise || isSolved) return;
    registerActivity();
    updateExerciseState(exercise.id, (prev) => ({
      ...prev,
      orderedTokenIndices: [],
    }));
  };

  const handleAskTutor = async () => {
    if (!exercise) return;
    const cleanDoubt =
      doubtDraft.trim() ||
      `¿Por qué con "${exercise.subjectLabel}" se usa esta forma de was/were?`;
    registerActivity();
    setTutorLoading(true);
    try {
      const response = await fetch('/api/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ask',
          topicSlug: 'en-a1-was-were',
          topicTitle: 'Was & Were (Pasado del verbo To Be)',
          language: 'en',
          level: 'A1',
          questionPrompt: `${exercise.numberLabel} · Sujeto "${exercise.subjectLabel}": ${exercise.promptEs}`,
          studentDoubt: cleanDoubt,
          currentHint: exercise.progressiveHints[Math.min(2, hintLevel)],
          currentExplanation: isSolved
            ? exercise.feedbackEs
            : 'El estudiante aún no resuelve este punto; da una pista breve en español sobre el sujeto y sin revelar directamente la respuesta final.',
        }),
      });
      const data = (await response.json()) as { reply?: string };
      const replyText =
        data.reply?.trim() ||
        exercise.progressiveHints[Math.min(2, hintLevel)];
      updateExerciseState(exercise.id, (prev) => ({
        ...prev,
        aiTutorReply: replyText,
      }));
      setDoubtDraft('');
      speakCoach(replyText, 'coaching');
    } catch {
      const fallback = exercise.progressiveHints[Math.min(2, hintLevel)];
      updateExerciseState(exercise.id, (prev) => ({
        ...prev,
        aiTutorReply: fallback,
      }));
    } finally {
      setTutorLoading(false);
    }
  };

  const totalSolvedCount = useMemo(
    () =>
      WAS_WERE_SECTIONS.reduce(
        (acc, sec) =>
          acc + sec.exercises.filter((ex) => store.items[ex.id]?.solved).length,
        0
      ),
    [store.items]
  );

  const categoryGrades = useMemo(() => {
    const map = {} as Record<WasWereCategoryId, WasWereCategoryGrade>;
    for (const sec of WAS_WERE_SECTIONS) {
      map[sec.id] = computeCategoryQuizGrade(sec.exercises, store.items);
    }
    return map;
  }, [store.items]);

  const currentCategoryGrade = categoryGrades[currentSection.id];

  const overallQuizGrade = useMemo(
    () =>
      computeCategoryQuizGrade(
        WAS_WERE_SECTIONS.flatMap((sec) => sec.exercises),
        store.items
      ),
    [store.items]
  );

  const nextActionMeta = useMemo(() => {
    if (exerciseIdx + 1 < exercises.length) {
      const nextEx = exercises[exerciseIdx + 1];
      return {
        label: 'Siguiente ejercicio',
        subLabel:
          nextEx.kind === 'error-spot'
            ? `Punto ${nextEx.numberLabel} · Identifica la oración con error`
            : nextEx.kind === 'correct-spot'
              ? `Punto ${nextEx.numberLabel} · Identifica la única oración correcta`
              : `Punto ${nextEx.numberLabel} · Sujeto: ${nextEx.subjectLabel}`,
        go: () => navigateToExercise(currentSection.id, exerciseIdx + 1),
      };
    }
    const secIdx = WAS_WERE_SECTIONS.findIndex(
      (s) => s.id === currentSection.id
    );
    if (secIdx >= 0 && secIdx + 1 < WAS_WERE_SECTIONS.length) {
      const nextSec = WAS_WERE_SECTIONS[secIdx + 1];
      return {
        label: `Ir a ${nextSec.badge}`,
        subLabel: nextSec.title,
        go: () => navigateToExercise(nextSec.id, 0),
      };
    }
    return {
      label: 'Ver resumen final',
      subLabel: `Resultados completos (${totalSolvedCount} / ${TOTAL_WAS_WERE_EXERCISES})`,
      go: () => setShowSummary(true),
    };
  }, [
    exerciseIdx,
    exercises,
    currentSection.id,
    totalSolvedCount,
    navigateToExercise,
  ]);

  const handleResetGame = () => {
    voiceEngine.stop();
    const clean: WasWereStore = { streak: 0, items: {} };
    setStore(clean);
    saveWasWereStore(clean);
    setShowSummary(false);
    navigateToExercise(WAS_WERE_SECTIONS[0].id, 0);
  };

  const copySummaryReport = async () => {
    const lines: string[] = [
      'ACCENTO — Juego Interactivo: Was & Were (Inglés A1)',
      `Ejercicios completados: ${totalSolvedCount}/${TOTAL_WAS_WERE_EXERCISES}`,
      `Nota global del quiz: ${overallQuizGrade.grade.toFixed(1)} / 5.0 (Al primer intento: ${overallQuizGrade.firstTryCount}/${TOTAL_WAS_WERE_EXERCISES}, Errores totales: ${overallQuizGrade.totalMistakes})`,
      '',
    ];
    for (const sec of WAS_WERE_SECTIONS) {
      const catGrade = categoryGrades[sec.id];
      lines.push(
        `${sec.badge}: ${catGrade.solvedCount}/${catGrade.totalCount} · Nota quiz: ${catGrade.grade.toFixed(1)}/5.0 (Al 1er intento: ${catGrade.firstTryCount}, Errores: ${catGrade.totalMistakes})`
      );
      for (const ex of sec.exercises) {
        const st = store.items[ex.id];
        if (st?.confidence === 'doubt' || st?.feedbackNote) {
          lines.push(
            `  - ${ex.numberLabel} (${ex.subjectLabel}): ${
              st.feedbackNote?.trim() || 'Marcar para repaso'
            }`
          );
        }
      }
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2500);
    } catch {
      // Clipboard not permitted
    }
  };

  if (!exercise) return null;

  const isChoiceKind =
    exercise.kind === 'subject-choice' ||
    exercise.kind === 'image-choice' ||
    exercise.kind === 'audio-choice' ||
    exercise.kind === 'audio-short-answer' ||
    exercise.kind === 'error-spot' ||
    exercise.kind === 'correct-spot';

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
      {/* Top Bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            voiceEngine.stop();
            onBack();
          }}
          className="inline-flex items-center gap-2 rounded-full border border-[#E6DEC8] bg-white px-4 py-2 text-xs font-bold text-[#1E293B] shadow-2xs transition hover:border-[#059669]/50 hover:text-[#059669]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Volver a Accento
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#10B981]/30 bg-[#ECFDF5] px-3 py-1.5 text-xs font-bold text-[#059669]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {totalSolvedCount} / {TOTAL_WAS_WERE_EXERCISES}
          </span>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F59E0B]/30 bg-[#FFFBEB] px-3 py-1.5 text-xs font-bold text-[#B45309]">
            <Flame className="h-3.5 w-3.5" />
            Racha {store.streak}
          </span>

          <button
            type="button"
            onClick={() => setShowQuickGuide((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
              showQuickGuide
                ? 'border-[#2563EB] bg-[#2563EB] text-white'
                : 'border-[#2563EB]/30 bg-[#EFF6FF] text-[#2563EB] hover:border-[#2563EB]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Guía rápida: Was / Were
          </button>

          <button
            type="button"
            onClick={() => setShowSummary((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
              showSummary
                ? 'border-[#1E293B] bg-[#1E293B] text-white'
                : 'border-[#E6DEC8] bg-white text-[#1E293B] hover:border-[#1E293B]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Resumen
          </button>
        </div>
      </div>

      {/* Collapsible Quick Guide */}
      {showQuickGuide && (
        <section className="mb-6 rounded-3xl border border-[#2563EB]/25 bg-white p-5 shadow-xs sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
                Referencia rápida A1
              </span>
              <h2 className="font-display text-lg font-extrabold text-[#1E293B]">
                ¿Cuándo usar WAS o WERE? (Pronombres y Sujetos Compuestos)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowQuickGuide(false)}
              className="rounded-full border border-[#E6DEC8] px-3 py-1 text-xs font-bold text-[#64748B] hover:text-[#1E293B]"
            >
              Cerrar
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {WAS_WERE_SUBJECT_GUIDE.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-[#ECE5D8] bg-[#FAF7F2] p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-[#1E293B]">
                    {item.groupLabel}
                  </h3>
                  <span className="rounded-full bg-[#2563EB] px-2.5 py-0.5 text-xs font-extrabold text-white">
                    {item.affirmative} / {item.negative}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {item.examples.map((ex) => (
                    <span
                      key={ex}
                      className="rounded-lg border border-[#E6DEC8] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#334155]"
                    >
                      {ex}
                    </span>
                  ))}
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2">
                  <div>
                    <p className="text-xs font-bold text-[#1E293B]">
                      {item.exampleEn}
                    </p>
                    <p className="text-[11px] text-[#64748B]">
                      {item.exampleEs}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => speakEnglish(item.exampleEn)}
                    aria-label={`Escuchar ejemplo: ${item.exampleEn}`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EFF6FF] text-[#2563EB] transition hover:bg-[#2563EB] hover:text-white"
                  >
                    <Volume2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {WAS_WERE_STRUCTURE_RULES.map((rule) => (
              <div
                key={rule.id}
                className="flex flex-col justify-between rounded-2xl border border-[#ECE5D8] bg-white p-4"
              >
                <div>
                  <span className="inline-block rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-bold text-[#059669]">
                    {rule.badge}
                  </span>
                  <h4 className="mt-1.5 text-sm font-extrabold text-[#1E293B]">
                    {rule.title}
                  </h4>
                  <p className="mt-1 text-xs font-semibold text-[#2563EB]">
                    {rule.formula}
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#475569]">
                    {rule.noteEs}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => speakEnglish(rule.exampleEn)}
                  className="mt-3 inline-flex items-center justify-between gap-2 rounded-xl border border-[#E6DEC8] bg-[#FAF7F2] px-3 py-2 text-left text-xs font-bold text-[#1E293B] transition hover:border-[#2563EB]"
                >
                  <span>{rule.exampleEn}</span>
                  <Volume2 className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Summary View */}
      {showSummary ? (
        <section className="rounded-3xl border border-[#ECE5D8] bg-white p-6 shadow-xs sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECFDF5] px-3 py-1 text-xs font-bold text-[#059669]">
                Resumen del juego
              </span>
              <h1 className="font-display mt-2 text-2xl font-extrabold text-[#1E293B]">
                Progreso en Was &amp; Were: {totalSolvedCount} /{' '}
                {TOTAL_WAS_WERE_EXERCISES}
              </h1>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F59E0B]/40 bg-[#FFFBEB] px-3.5 py-1 text-xs font-extrabold text-[#B45309]">
                  <Award className="h-3.5 w-3.5" />
                  Nota global: {overallQuizGrade.grade.toFixed(1)} / 5.0
                </span>
                <span className="text-xs font-semibold text-[#64748B]">
                  Al primer intento: {overallQuizGrade.firstTryCount}/
                  {TOTAL_WAS_WERE_EXERCISES} · Errores totales:{' '}
                  {overallQuizGrade.totalMistakes}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={copySummaryReport}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-[#E6DEC8] bg-white px-4 py-2.5 text-xs font-bold text-[#1E293B] transition hover:border-[#2563EB] hover:text-[#2563EB]"
              >
                <ClipboardCopy className="h-3.5 w-3.5" />
                {copiedReport ? 'Copiado' : 'Copiar reporte'}
              </button>
              <button
                type="button"
                onClick={handleResetGame}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs font-bold text-[#DC2626] transition hover:bg-[#FEE2E2]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reiniciar juego
              </button>
            </div>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {WAS_WERE_SECTIONS.map((sec) => {
              const catGrade = categoryGrades[sec.id];
              const done = catGrade.solvedCount;
              const pct = Math.round((done / sec.exercises.length) * 100);
              return (
                <div
                  key={sec.id}
                  className="rounded-2xl border border-[#ECE5D8] bg-[#FAF7F2] p-4"
                >
                  <p className="text-xs font-bold text-[#059669]">
                    {sec.badge}
                  </p>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <p className="text-lg font-extrabold text-[#1E293B]">
                      {done} / {sec.exercises.length}
                    </p>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-extrabold text-[#B45309] border border-[#F59E0B]/35">
                      {catGrade.grade.toFixed(1)} / 5.0
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] font-medium text-[#64748B]">
                    1er intento: {catGrade.firstTryCount}/{catGrade.totalCount} · Errores: {catGrade.totalMistakes}
                  </p>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#E2E8F0]">
                    <div
                      className="h-full rounded-full bg-[#10B981] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSelectCategory(sec)}
                    className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-[#2563EB] hover:underline"
                  >
                    Practicar categoría
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="mt-6 flex justify-end">
            <button
              type="button"
              onClick={() => setShowSummary(false)}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#059669] px-5 py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#047857]"
            >
              Volver al ejercicio actual
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Category Tabs */}
          <div className="mb-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {WAS_WERE_SECTIONS.map((sec) => {
              const isActive = sec.id === currentSection.id;
              const catGrade = categoryGrades[sec.id];
              const doneInSec = catGrade.solvedCount;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => handleSelectCategory(sec)}
                  className={`flex items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-left transition ${
                    isActive
                      ? 'border-[#059669] bg-[#ECFDF5] shadow-xs ring-2 ring-[#10B981]/25'
                      : 'border-[#ECE5D8] bg-white hover:border-[#059669]/40'
                  }`}
                >
                  <div>
                    <span
                      className={`block text-xs font-extrabold ${
                        isActive ? 'text-[#059669]' : 'text-[#1E293B]'
                      }`}
                    >
                      {sec.badge}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-[#64748B]">
                      {doneInSec}/{sec.exercises.length} completados
                    </span>
                  </div>
                  {catGrade.completed && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="rounded-full border border-[#F59E0B]/40 bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-extrabold text-[#B45309]">
                        {catGrade.grade.toFixed(1)} / 5.0
                      </span>
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#10B981] text-white">
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Section Title + Sequential Pills */}
          <div className="mb-5 rounded-3xl border border-[#ECE5D8] bg-white p-4 shadow-2xs sm:p-5">
            <h1 className="font-display text-lg font-extrabold text-[#1E293B] sm:text-xl">
              {currentSection.title}
            </h1>
            <p className="mt-1 text-xs text-[#64748B]">
              {currentSection.subtitle}
            </p>

            {exercises.length === 15 ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {[
                  { label: 'Completar (5)', start: 0, end: 5 },
                  { label: 'Ordenar (5)', start: 5, end: 10 },
                  { label: 'Escucha (5)', start: 10, end: 15 },
                ].map((group) => (
                  <div
                    key={group.label}
                    className="rounded-2xl border border-[#ECE5D8] bg-[#FAF7F2]/70 p-2.5"
                  >
                    <span className="mb-2 block text-[11px] font-extrabold uppercase tracking-wider text-[#64748B]">
                      {group.label}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {exercises
                        .slice(group.start, group.end)
                        .map((ex, offset) => {
                          const idx = group.start + offset;
                          const exDone = Boolean(store.items[ex.id]?.solved);
                          const unlocked = isIndexUnlocked(exercises, idx);
                          const active = idx === exerciseIdx;
                          return (
                            <button
                              key={ex.id}
                              type="button"
                              disabled={!unlocked}
                              onClick={() =>
                                navigateToExercise(currentSection.id, idx)
                              }
                              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition ${
                                active
                                  ? 'border-[#1E293B] bg-[#1E293B] text-white shadow-xs'
                                  : exDone
                                    ? 'border-[#10B981]/40 bg-[#ECFDF5] text-[#059669] hover:border-[#059669]'
                                    : unlocked
                                      ? 'border-[#E6DEC8] bg-white text-[#334155] hover:border-[#2563EB]'
                                      : 'cursor-not-allowed border-[#F1F5F9] bg-[#F8FAFC] text-[#94A3B8]'
                              }`}
                            >
                              {!unlocked && <Lock className="h-3 w-3" />}
                              {exDone && !active && (
                                <Check className="h-3 w-3" />
                              )}
                              <span>{ex.numberLabel}</span>
                            </button>
                          );
                        })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {[
                  { label: 'Encuentra el error (5)', start: 0, end: 5 },
                  { label: 'Encuentra la correcta (5)', start: 5, end: 10 },
                ].map((group) => (
                  <div
                    key={group.label}
                    className="rounded-2xl border border-[#ECE5D8] bg-[#FAF7F2]/70 p-2.5"
                  >
                    <span className="mb-2 block text-[11px] font-extrabold uppercase tracking-wider text-[#64748B]">
                      {group.label}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {exercises
                        .slice(group.start, group.end)
                        .map((ex, offset) => {
                          const idx = group.start + offset;
                          const exDone = Boolean(store.items[ex.id]?.solved);
                          const unlocked = isIndexUnlocked(exercises, idx);
                          const active = idx === exerciseIdx;
                          return (
                            <button
                              key={ex.id}
                              type="button"
                              disabled={!unlocked}
                              onClick={() =>
                                navigateToExercise(currentSection.id, idx)
                              }
                              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition ${
                                active
                                  ? 'border-[#1E293B] bg-[#1E293B] text-white shadow-xs'
                                  : exDone
                                    ? 'border-[#10B981]/40 bg-[#ECFDF5] text-[#059669] hover:border-[#059669]'
                                    : unlocked
                                      ? 'border-[#E6DEC8] bg-white text-[#334155] hover:border-[#2563EB]'
                                      : 'cursor-not-allowed border-[#F1F5F9] bg-[#F8FAFC] text-[#94A3B8]'
                              }`}
                            >
                              {!unlocked && <Lock className="h-3 w-3" />}
                              {exDone && !active && (
                                <Check className="h-3 w-3" />
                              )}
                              <span>{ex.numberLabel}</span>
                            </button>
                          );
                        })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Interactive Tutor Coach */}
          <div className="mb-5">
            <TutorBubble
              message={tutorMessage}
              mood={tutorMood}
              isSpeaking={isSpeaking}
              clueLabel={activeClue}
            />
          </div>

          {/* Main Exercise Card */}
          <article className="rounded-3xl border border-[#ECE5D8] bg-white p-5 shadow-xs sm:p-7">
            {/* Subject Spotlight Header */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-[#1E293B] px-3 py-1 text-xs font-extrabold text-white">
                  Ejercicio {exercise.numberLabel}
                </span>
                {exercises.length === 15 ? (
                  <span className="rounded-full border border-[#10B981]/35 bg-[#ECFDF5] px-3 py-1 text-xs font-bold text-[#059669]">
                    {exerciseIdx < 5
                      ? 'Parte 1 · Completar'
                      : exerciseIdx < 10
                        ? 'Parte 2 · Ordenar'
                        : 'Parte 3 · Escucha'}
                  </span>
                ) : (
                  <span className="rounded-full border border-[#10B981]/35 bg-[#ECFDF5] px-3 py-1 text-xs font-bold text-[#059669]">
                    {exerciseIdx < 5
                      ? 'Parte 1 · Encuentra el error'
                      : 'Parte 2 · Encuentra la correcta'}
                  </span>
                )}
                {exercise.kind === 'error-spot' && !isSolved ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#F43F5E]/35 bg-[#FFF1F2] px-3 py-1 text-xs font-bold text-[#E11D48]">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Caza el error (1 de 4)
                  </span>
                ) : exercise.kind === 'correct-spot' && !isSolved ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#10B981]/35 bg-[#ECFDF5] px-3 py-1 text-xs font-bold text-[#059669]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Encuentra la correcta (1 de 4)
                  </span>
                ) : (
                  <>
                    {exercise.errorCategoryLabel && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#F43F5E]/35 bg-[#FFF1F2] px-3 py-1 text-xs font-bold text-[#E11D48]">
                        Forma: {exercise.errorCategoryLabel}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#2563EB]/30 bg-[#EFF6FF] px-3 py-1 text-xs font-bold text-[#1D4ED8]">
                      Sujeto: {exercise.subjectLabel}
                    </span>
                    {(isSolved || hintLevel >= 2) && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#F59E0B]/35 bg-[#FFFBEB] px-3 py-1 text-xs font-bold text-[#B45309]">
                        Pronombre: {exercise.pronounEquivalent}
                      </span>
                    )}
                  </>
                )}
              </div>

              {exercise.kind === 'image-choice' && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#64748B]">
                  <ImageIcon className="h-3.5 w-3.5" />
                  Reto visual
                </span>
              )}
              {(exercise.kind === 'audio-choice' ||
                exercise.kind === 'audio-short-answer') && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2563EB]">
                  <Headphones className="h-3.5 w-3.5" />
                  Escucha activa
                </span>
              )}
            </div>

            <p className="text-sm font-bold text-[#334155] sm:text-base">
              {exercise.promptEs}
            </p>

            {/* Real Photograph for Image Exercises */}
            {exercise.imageUrl && (
              <div className="mt-4 overflow-hidden rounded-2xl border border-[#ECE5D8] bg-[#FAF7F2]">
                <img
                  src={exercise.imageUrl}
                  alt={exercise.imageAlt ?? exercise.subjectLabel}
                  className="aspect-[16/9] w-full object-cover"
                />
              </div>
            )}

            {/* Audio Player for Listening Exercises */}
            {(exercise.kind === 'audio-choice' ||
              exercise.kind === 'audio-short-answer') && (
              <div className="mt-4 flex flex-wrap items-center gap-2.5 rounded-2xl border border-[#2563EB]/25 bg-[#EFF6FF]/60 p-4">
                <button
                  type="button"
                  onClick={() => {
                    registerActivity();
                    speakEnglish(exercise.spokenEnglish, false);
                  }}
                  className="inline-flex items-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2.5 text-sm font-extrabold text-white shadow-xs transition hover:bg-[#1D4ED8]"
                >
                  <Volume2 className="h-4 w-4" />
                  {exercise.kind === 'audio-short-answer'
                    ? 'Escuchar pregunta'
                    : 'Escuchar audio'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    registerActivity();
                    speakEnglish(exercise.spokenEnglish, true);
                  }}
                  className="inline-flex items-center gap-2 rounded-2xl border border-[#2563EB]/40 bg-white px-4 py-2.5 text-xs font-bold text-[#2563EB] transition hover:bg-[#EFF6FF]"
                >
                  <Headphones className="h-4 w-4" />
                  Escuchar despacio
                </button>
              </div>
            )}

            {/* Short-Answer Signal Cue */}
            {exercise.kind === 'audio-short-answer' &&
              exercise.shortAnswerCue && (
                <div className="mt-4">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-extrabold ${
                      exercise.shortAnswerCue.positive
                        ? 'border-[#10B981]/40 bg-[#ECFDF5] text-[#059669]'
                        : 'border-[#F43F5E]/40 bg-[#FFF1F2] text-[#E11D48]'
                    }`}
                  >
                    Señal de respuesta: {exercise.shortAnswerCue.label}
                  </span>
                </div>
              )}

            {/* Sentence Frame for Blank-Fill Choice Types */}
            {(exercise.kind === 'subject-choice' ||
              exercise.kind === 'image-choice') &&
              exercise.sentenceParts && (
                <div className="mt-4 rounded-2xl border border-[#ECE5D8] bg-[#FAF7F2] p-4 sm:p-5">
                  <p className="text-base font-bold leading-relaxed text-[#1E293B] sm:text-lg">
                    {exercise.sentenceParts.before}
                    <span
                      className={`mx-1 inline-block min-w-[78px] rounded-xl border-2 px-3 py-0.5 text-center font-extrabold ${
                        isSolved
                          ? 'border-[#10B981] bg-[#ECFDF5] text-[#059669]'
                          : exState.selectedOption
                            ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]'
                            : 'border-dashed border-[#94A3B8] bg-white text-[#94A3B8]'
                      }`}
                    >
                      {exState.selectedOption || '______'}
                    </span>
                    {exercise.sentenceParts.after}
                  </p>
                </div>
              )}

            {/* Option Cards (subject-choice / image-choice / audio-choice / audio-short-answer / error-spot) */}
            {isChoiceKind && exercise.options && (
              <div
                className={`mt-4 grid gap-3 ${
                  exercise.options.length === 2 ? 'sm:grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {exercise.options.map((opt) => {
                  const selected = exState.selectedOption === opt.id;
                  const isCorrectOpt =
                    isSolved &&
                    matchesWasWereAnswer(opt.id, exercise.acceptedAnswers, true);
                  const isErrorSpotMatch =
                    isCorrectOpt && exercise.kind === 'error-spot';
                  const isCorrectSpotMatch =
                    isCorrectOpt && exercise.kind === 'correct-spot';
                  const isSpotStyle =
                    exercise.kind === 'error-spot' ||
                    exercise.kind === 'correct-spot';
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isSolved}
                      onClick={() => {
                        registerActivity();
                        updateExerciseState(exercise.id, (prev) => ({
                          ...prev,
                          selectedOption: opt.id,
                        }));
                      }}
                      className={`flex items-center justify-between gap-3 rounded-2xl border-2 px-4 py-3.5 text-left transition ${
                        isErrorSpotMatch
                          ? 'border-[#E11D48] bg-[#FFF1F2] text-[#9F1239]'
                          : isCorrectOpt
                            ? 'border-[#10B981] bg-[#ECFDF5] text-[#065F46]'
                            : selected
                              ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A] shadow-xs'
                              : 'border-[#ECE5D8] bg-white text-[#1E293B] hover:border-[#2563EB]/50'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        {isSpotStyle && (
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold ${
                              isErrorSpotMatch
                                ? 'bg-[#E11D48] text-white'
                                : isCorrectSpotMatch
                                  ? 'bg-[#10B981] text-white'
                                  : selected
                                    ? 'bg-[#2563EB] text-white'
                                    : 'bg-[#FAF7F2] text-[#475569] border border-[#E6DEC8]'
                            }`}
                          >
                            {opt.id.toUpperCase()}
                          </span>
                        )}
                        <div>
                          <span className="block text-sm font-extrabold sm:text-base">
                            {opt.label}
                          </span>
                          {opt.subLabel && (
                            <span className="mt-0.5 block text-xs text-[#64748B]">
                              {opt.subLabel}
                            </span>
                          )}
                        </div>
                      </div>
                      {isErrorSpotMatch ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#E11D48] px-2.5 py-1 text-[11px] font-extrabold text-white">
                          <AlertTriangle className="h-3 w-3" />
                          Error detectado
                        </span>
                      ) : isCorrectSpotMatch ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#10B981] px-2.5 py-1 text-[11px] font-extrabold text-white">
                          <Check className="h-3 w-3" />
                          Oración correcta
                        </span>
                      ) : (
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-xs font-extrabold ${
                            isCorrectOpt
                              ? 'border-[#10B981] bg-[#10B981] text-white'
                              : selected
                                ? 'border-[#2563EB] bg-[#2563EB] text-white'
                                : 'border-[#CBD5E1]'
                          }`}
                        >
                          {(selected || isCorrectOpt) && (
                            <Check className="h-3.5 w-3.5" />
                          )}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Transform-Type Negative Input */}
            {exercise.kind === 'transform-type' && exercise.sentenceParts && (
              <div className="mt-4 space-y-4">
                {exercise.affirmativeCue && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E6DEC8] bg-[#FAF7F2] px-4 py-3">
                    <div>
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                        Oración afirmativa original
                      </span>
                      <p className="mt-0.5 text-sm font-extrabold text-[#1E293B]">
                        {exercise.affirmativeCue}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        registerActivity();
                        speakEnglish(exercise.affirmativeCue ?? '');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#2563EB]/30 bg-white px-3 py-1.5 text-xs font-bold text-[#2563EB] hover:border-[#2563EB]"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      Escuchar original
                    </button>
                  </div>
                )}

                <div className="rounded-2xl border border-[#2563EB]/25 bg-[#EFF6FF]/40 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center gap-2 text-base font-bold text-[#1E293B] sm:text-lg">
                    <span>{exercise.sentenceParts.before}</span>
                    <input
                      ref={inputRef}
                      type="text"
                      disabled={isSolved}
                      value={exState.textInput ?? ''}
                      onChange={(e) => {
                        registerActivity();
                        const val = e.target.value;
                        updateExerciseState(exercise.id, (prev) => ({
                          ...prev,
                          textInput: val,
                        }));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCheckAnswer();
                        }
                      }}
                      placeholder="wasn't / weren't"
                      aria-label="Escribe la forma negativa"
                      className="w-40 rounded-xl border-2 border-[#2563EB]/50 bg-white px-3 py-1.5 text-center text-base font-extrabold text-[#1E293B] outline-hidden focus:border-[#2563EB] disabled:bg-[#ECFDF5] disabled:text-[#065F46]"
                    />
                    <span>{exercise.sentenceParts.after}</span>
                  </div>

                  {!isSolved && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleInsertApostrophe}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E6DEC8] bg-white px-3 py-1.5 text-xs font-extrabold text-[#1E293B] shadow-2xs transition hover:border-[#2563EB] hover:text-[#2563EB]"
                      >
                        Insertar apóstrofe ( &apos; )
                      </button>
                      <span className="text-[11px] text-[#64748B]">
                        También se acepta forma completa (&ldquo;was not&rdquo; / &ldquo;were not&rdquo;).
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Word-Order Interactive Builder */}
            {exercise.kind === 'word-order' && exercise.wordTokens && (
              <div className="mt-4 space-y-4">
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#2563EB]/25 bg-[#EFF6FF]/75 px-4 py-3 text-xs leading-relaxed text-[#1E3A8A]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" />
                  <p>
                    <strong className="font-extrabold">Instrucción:</strong> Haz clic en las palabras para ordenarlas y formar la frase. Si te equivocas, vuelve a hacer clic sobre cualquier palabra que ya pusiste para devolverla al inicio (o usa &ldquo;Limpiar orden&rdquo;).
                  </p>
                </div>

                <div className="min-h-[68px] rounded-2xl border-2 border-dashed border-[#CBD5E1] bg-[#FAF7F2] p-3.5">
                  <span className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                    {exercise.sectionId === 'interrogativa'
                      ? 'Tu pregunta armada (toca una ficha puesta para devolverla):'
                      : exercise.sectionId === 'negativa'
                        ? 'Tu oración negativa armada (toca una ficha puesta para devolverla):'
                        : 'Tu oración afirmativa armada (toca una ficha puesta para devolverla):'}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(exState.orderedTokenIndices ?? []).length === 0 ? (
                      <span className="text-xs italic text-[#94A3B8]">
                        Toca las palabras de abajo en orden...
                      </span>
                    ) : (
                      (exState.orderedTokenIndices ?? []).map(
                        (tokIdx, posIdx) => (
                          <button
                            key={`${tokIdx}-${posIdx}`}
                            type="button"
                            disabled={isSolved}
                            onClick={() => handleRemovePlacedToken(posIdx)}
                            className={`rounded-xl border px-3 py-2 text-sm font-extrabold transition ${
                              isSolved
                                ? 'border-[#10B981] bg-[#ECFDF5] text-[#065F46]'
                                : 'border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#FEE2E2] hover:text-[#DC2626]'
                            }`}
                          >
                            {exercise.wordTokens?.[tokIdx]}
                          </button>
                        )
                      )
                    )}
                  </div>
                </div>

                {!isSolved && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-2">
                      {exercise.wordTokens.map((tok, idx) => {
                        const used = (
                          exState.orderedTokenIndices ?? []
                        ).includes(idx);
                        return (
                          <button
                            key={`${tok}-${idx}`}
                            type="button"
                            disabled={used}
                            onClick={() => handleTapWordToken(idx)}
                            className={`rounded-xl border px-3.5 py-2 text-sm font-extrabold transition ${
                              used
                                ? 'cursor-not-allowed border-[#E2E8F0] bg-[#F1F5F9] text-[#94A3B8] opacity-55'
                                : 'border-[#E6DEC8] bg-white text-[#1E293B] shadow-2xs hover:border-[#2563EB] hover:bg-[#EFF6FF]'
                            }`}
                          >
                            {tok}
                          </button>
                        );
                      })}
                    </div>

                    {(exState.orderedTokenIndices ?? []).length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearWordOrder}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6DEC8] bg-white px-3 py-1.5 text-xs font-bold text-[#64748B] hover:text-[#1E293B]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Limpiar orden
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Silent Progressive Hint Card (auto-unlocked on inactivity or attempts) */}
            {!isSolved && hintLevel > 0 && (
              <div className="mt-4 rounded-2xl border border-[#F59E0B]/45 bg-[#FFFBEB] p-4">
                <span className="inline-block rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-extrabold text-[#92400E]">
                  Pista automática {hintLevel}/3
                </span>
                <p className="mt-1.5 text-sm font-semibold text-[#78350F]">
                  {exercise.progressiveHints[hintLevel - 1]}
                </p>
              </div>
            )}

            {/* Primary Check CTA before solving */}
            {!isSolved && (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleCheckAnswer}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-6 py-3.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#1D4ED8] sm:w-auto"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Comprobar respuesta
                </button>
              </div>
            )}

            {/* Solved Feedback + Replayable Spoken Sentence */}
            {isSolved && (
              <div className="mt-5 space-y-4">
                <div className="rounded-2xl border border-[#10B981]/40 bg-[#ECFDF5] p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className="inline-flex items-center gap-1 text-xs font-extrabold uppercase tracking-wider text-[#059669]">
                        <CheckCircle2 className="h-4 w-4" />
                        Respuesta correcta
                      </span>
                      <p className="mt-1 text-sm font-bold text-[#065F46]">
                        {exercise.feedbackEs}
                      </p>
                      {exercise.correctedSentence ? (
                        <div className="mt-2.5 rounded-xl border border-[#10B981]/40 bg-white px-3.5 py-2.5">
                          <span className="block text-[11px] font-extrabold uppercase tracking-wider text-[#059669]">
                            Forma correcta:
                          </span>
                          <p className="mt-0.5 text-sm font-extrabold text-[#1E293B]">
                            {exercise.correctedSentence}
                          </p>
                        </div>
                      ) : (
                        <p className="mt-1.5 text-sm font-extrabold text-[#1E293B]">
                          &ldquo;{exercise.spokenEnglish}&rdquo;
                        </p>
                      )}
                      <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-[#10B981]/30 bg-white/90 px-3.5 py-2.5">
                        <Languages className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
                        <div>
                          <span className="block text-[11px] font-extrabold uppercase tracking-wider text-[#059669]">
                            Traducción al español:
                          </span>
                          <p className="mt-0.5 text-sm font-semibold text-[#334155]">
                            {exercise.translationEs}
                          </p>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        speakEnglish(
                          exercise.kind === 'audio-short-answer'
                            ? `${exercise.spokenEnglish} ${exercise.correctAnswer}`
                            : exercise.spokenEnglish
                        )
                      }
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-xs font-extrabold text-[#059669] shadow-2xs transition hover:bg-[#059669] hover:text-white"
                    >
                      <Volume2 className="h-4 w-4" />
                      {exercise.correctedSentence
                        ? 'Escuchar forma correcta'
                        : 'Escuchar frase'}
                    </button>
                  </div>
                </div>

                {/* Quiz Grade Card when Category Completed */}
                {currentCategoryGrade.completed && (
                  <div className="rounded-2xl border-2 border-[#F59E0B]/45 bg-[#FFFBEB] p-5 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#F59E0B] text-white shadow-2xs">
                          <Award className="h-5 w-5" />
                        </span>
                        <div>
                          <span className="block text-[11px] font-extrabold uppercase tracking-wider text-[#B45309]">
                            Nota del Quiz · {currentSection.badge}
                          </span>
                          <h3 className="font-display text-lg font-extrabold text-[#78350F]">
                            {currentCategoryGrade.grade.toFixed(1)} / 5.0 ·{' '}
                            {currentCategoryGrade.labelEs}
                          </h3>
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-3.5 py-1 text-sm font-extrabold ${
                          currentCategoryGrade.tone === 'emerald'
                            ? 'bg-[#ECFDF5] text-[#059669] border border-[#10B981]/40'
                            : currentCategoryGrade.tone === 'blue'
                              ? 'bg-[#EFF6FF] text-[#2563EB] border border-[#2563EB]/30'
                              : currentCategoryGrade.tone === 'amber'
                                ? 'bg-white text-[#B45309] border border-[#F59E0B]/40'
                                : 'bg-[#FFF1F2] text-[#E11D48] border border-[#F43F5E]/40'
                        }`}
                      >
                        {currentCategoryGrade.grade.toFixed(1)} / 5.0
                      </span>
                    </div>

                    <div className="mt-3 grid gap-2 sm:grid-cols-3">
                      <div className="rounded-xl border border-[#F59E0B]/25 bg-white px-3 py-2 text-xs">
                        <span className="block text-[#64748B]">Completados</span>
                        <strong className="text-sm font-extrabold text-[#1E293B]">
                          {currentCategoryGrade.solvedCount}/
                          {currentCategoryGrade.totalCount}
                        </strong>
                      </div>
                      <div className="rounded-xl border border-[#F59E0B]/25 bg-white px-3 py-2 text-xs">
                        <span className="block text-[#64748B]">
                          Al primer intento
                        </span>
                        <strong className="text-sm font-extrabold text-[#059669]">
                          {currentCategoryGrade.firstTryCount}/
                          {currentCategoryGrade.totalCount}
                        </strong>
                      </div>
                      <div className="rounded-xl border border-[#F59E0B]/25 bg-white px-3 py-2 text-xs">
                        <span className="block text-[#64748B]">
                          Errores totales
                        </span>
                        <strong className="text-sm font-extrabold text-[#E11D48]">
                          {currentCategoryGrade.totalMistakes}
                        </strong>
                      </div>
                    </div>

                    <p className="mt-2.5 text-xs font-medium text-[#78350F]">
                      Tu nota sobre 5.0 descuenta cada error cometido antes de acertar. Saca 5.0 quien responde todo bien desde el primer intento.
                    </p>
                  </div>
                )}

                {/* High-Contrast Full-Width Next CTA Banner */}
                <button
                  type="button"
                  onClick={nextActionMeta.go}
                  className="flex w-full items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-[#059669] to-[#10B981] px-5 py-4 text-left text-white shadow-lg ring-4 ring-[#10B981]/25 transition hover:brightness-105 active:translate-y-[1px]"
                >
                  <div>
                    <span className="block text-base font-extrabold sm:text-lg">
                      {nextActionMeta.label} →
                    </span>
                    <span className="mt-0.5 block text-xs font-medium text-emerald-50">
                      {nextActionMeta.subLabel}
                    </span>
                  </div>
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/20">
                    <ArrowRight className="h-5 w-5" />
                  </span>
                </button>
              </div>
            )}
          </article>

          {/* Persistent Notes & AI Tutor Question Box */}
          <section className="mt-5 rounded-3xl border border-[#ECE5D8] bg-white p-5 shadow-2xs sm:p-6">
            <h2 className="text-sm font-extrabold text-[#1E293B]">
              Mis notas y dudas del punto {exercise.numberLabel}
            </h2>

            <div className="mt-2.5 flex flex-wrap gap-2">
              {(
                [
                  { id: 'clear', label: 'Lo entendí claro' },
                  { id: 'medium', label: 'Duda leve' },
                  { id: 'doubt', label: 'Repasar luego' },
                ] as const
              ).map((tag) => {
                const active = exState.confidence === tag.id;
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() =>
                      updateExerciseState(exercise.id, (prev) => ({
                        ...prev,
                        confidence: tag.id,
                      }))
                    }
                    className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                      active
                        ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]'
                        : 'border-[#E6DEC8] bg-[#FAF7F2] text-[#64748B] hover:border-[#2563EB]/40'
                    }`}
                  >
                    {tag.label}
                  </button>
                );
              })}
            </div>

            <textarea
              rows={2}
              value={exState.feedbackNote ?? ''}
              onChange={(e) => {
                const val = e.target.value;
                updateExerciseState(exercise.id, (prev) => ({
                  ...prev,
                  feedbackNote: val,
                }));
              }}
              placeholder="Anota aquí un recordatorio (ej: You and I = We → were)..."
              className="mt-3 w-full rounded-2xl border border-[#E6DEC8] bg-[#FAF7F2] px-3.5 py-2.5 text-xs text-[#1E293B] outline-hidden focus:border-[#2563EB]"
            />

            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={doubtDraft}
                onChange={(e) => setDoubtDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleAskTutor();
                  }
                }}
                placeholder="¿Tienes una pregunta sobre este sujeto o regla? Escríbela aquí..."
                className="flex-1 rounded-2xl border border-[#E6DEC8] bg-white px-3.5 py-2 text-xs text-[#1E293B] outline-hidden focus:border-[#2563EB]"
              />
              <button
                type="button"
                disabled={tutorLoading}
                onClick={() => void handleAskTutor()}
                className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#1E293B] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#334155] disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                {tutorLoading ? 'Consultando...' : 'Preguntar al tutor'}
              </button>
            </div>

            {exState.aiTutorReply && (
              <div className="mt-3 rounded-2xl border border-[#2563EB]/25 bg-[#EFF6FF]/60 p-3.5 text-xs leading-relaxed text-[#1E293B]">
                <span className="mb-1 block font-extrabold text-[#2563EB]">
                  Respuesta del tutor:
                </span>
                {exState.aiTutorReply}
              </div>
            )}
          </section>

          {/* Sticky Bottom CTA Bar when Solved */}
          {isSolved && (
            <div className="sticky bottom-4 z-30 mt-6">
              <button
                type="button"
                onClick={nextActionMeta.go}
                className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-[#059669] px-6 py-4 text-base font-extrabold text-white shadow-[0_14px_32px_-8px_rgba(5,150,105,0.65)] ring-4 ring-white transition hover:bg-[#047857]"
              >
                <span>{nextActionMeta.label}</span>
                <ArrowRight className="h-5 w-5" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
