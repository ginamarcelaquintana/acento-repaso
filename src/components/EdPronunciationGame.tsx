'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Eye,
  Flame,
  Headphones,
  HelpCircle,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type {
  EdGameExercise,
  EdGameSection,
  EdSoundKey,
} from '@/types/ed-pronunciation-game';
import {
  ED_GAME_SECTIONS,
  ED_PRONUNCIATION_RULES,
  PDF_REGULAR_VERBS,
  TOTAL_ED_EXERCISES,
} from '@/data/ed-pronunciation-game';
import { PRAISE_EN, PhraseDeck } from '@/data/tutor-phrases';
import {
  ED_SOUND_META,
  ED_THREE_CHOICES,
  diagnoseEdPronunciationMistake,
} from '@/lib/ed-pronunciation-utils';
import { voiceEngine } from '@/lib/voice-engine';
import { PointingHandCue } from './EditorialIllustrations';
import { TutorBubble, type TutorMood } from './TutorBubble';

const ED_STORAGE_KEY = 'accento_ed_game_v1';

type ConfidenceRating = 'clear' | 'medium' | 'doubt';
type GuideTab = 'rules' | 'verbs';

interface EdExerciseState {
  solved?: boolean;
  revealed?: boolean;
  attempts?: number;
  hintLevel?: 0 | 1 | 2 | 3;
  selectedOption?: string;
  listenedOptionIds?: string[];
  confidence?: ConfidenceRating;
  feedbackNote?: string;
  aiTutorReply?: string;
}

interface EdGameStore {
  streak: number;
  items: Record<string, EdExerciseState>;
}

interface EdPronunciationGameProps {
  voiceMuted?: boolean;
  onBack: () => void;
}

const DEFAULT_STORE: EdGameStore = {
  streak: 0,
  items: {},
};

function loadEdStore(): EdGameStore {
  if (typeof window === 'undefined') return DEFAULT_STORE;
  try {
    const raw = window.localStorage.getItem(ED_STORAGE_KEY);
    if (!raw) return DEFAULT_STORE;
    const parsed = JSON.parse(raw) as Partial<EdGameStore> | null;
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

function saveEdStore(store: EdGameStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ED_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

function renderHighlightedSentence(sentence: string, highlight?: string) {
  if (!highlight) return <span>{sentence}</span>;
  const regex = new RegExp(`(\\b${highlight}\\b)`, 'i');
  const parts = sentence.split(regex);
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === highlight.toLowerCase() ? (
          <mark
            key={`${part}-${i}`}
            className="rounded-lg bg-[#FEF3C7] px-2 py-0.5 font-extrabold text-[#B45309]"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={`${part}-${i}`}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

export function EdPronunciationGame({
  voiceMuted = false,
  onBack,
}: EdPronunciationGameProps) {
  const [sectionId, setSectionId] = useState<string>(ED_GAME_SECTIONS[0].id);
  const [exerciseIdx, setExerciseIdx] = useState(0);
  const [showSummary, setShowSummary] = useState(false);

  // Collapsible PDF reference drawer
  const [showPdfGuide, setShowPdfGuide] = useState(false);
  const [guideTab, setGuideTab] = useState<GuideTab>('rules');
  const [soundFilter, setSoundFilter] = useState<EdSoundKey | 'all'>('all');
  const [verbQuery, setVerbQuery] = useState('');

  const [store, setStore] = useState<EdGameStore>(DEFAULT_STORE);
  const [hydrated, setHydrated] = useState(false);

  const [tutorMessage, setTutorMessage] = useState(
    'Analiza el último sonido del verbo base o escucha los audios con calma para distinguir /t/, /d/ e /ɪd/.'
  );
  const [tutorMood, setTutorMood] = useState<TutorMood>('neutral');
  const [activeClue, setActiveClue] = useState<string | undefined>(undefined);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const [doubtDraft, setDoubtDraft] = useState('');
  const [tutorLoading, setTutorLoading] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);

  // Silent inactivity tracker — never exposed or displayed anywhere in the UI
  const lastActivityRef = useRef<number>(0);
  const praiseDeckRef = useRef(new PhraseDeck(PRAISE_EN));

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      setStore(loadEdStore());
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
      saveEdStore(store);
    }
  }, [store, hydrated]);

  const currentSection: EdGameSection = useMemo(
    () =>
      ED_GAME_SECTIONS.find((s) => s.id === sectionId) ?? ED_GAME_SECTIONS[0],
    [sectionId]
  );

  const exercises = currentSection.exercises;
  const exercise: EdGameExercise | undefined =
    exercises[exerciseIdx] ?? exercises[0];

  const exState: EdExerciseState = useMemo(
    () => (exercise ? store.items[exercise.id] ?? {} : {}),
    [store.items, exercise]
  );

  const isSolved = Boolean(exState.solved);
  const hintLevel: 0 | 1 | 2 | 3 = exState.hintLevel ?? 0;

  const updateExerciseState = useCallback(
    (
      exId: string,
      updater: (prev: EdExerciseState) => EdExerciseState,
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

  const registerActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
  }, []);

  const speakEnglish = useCallback((phrase: string, slow = false) => {
    voiceEngine.speak({
      text: phrase,
      mode: 'en',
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

  // Silent automatic coaching every 30s of inactivity — zero timer or countdown shown anywhere
  useEffect(() => {
    if (!hydrated || !exercise || isSolved || showSummary) return;

    const intervalId = window.setInterval(() => {
      const idleGap = Math.floor((Date.now() - lastActivityRef.current) / 1000);

      if (idleGap >= 90 && hintLevel < 3) {
        const clue = exercise.progressiveHints[2];
        updateExerciseState(exercise.id, (prev) => ({ ...prev, hintLevel: 3 }));
        speakCoach(
          'Vamos a resolverlo juntos con esta guía directa sin regalarte la respuesta:',
          'coaching',
          clue
        );
      } else if (idleGap >= 60 && hintLevel < 2) {
        const clue = exercise.progressiveHints[1];
        updateExerciseState(exercise.id, (prev) => ({ ...prev, hintLevel: 2 }));
        speakCoach(
          'Fíjate en esta segunda pista sonora para decidir con seguridad:',
          'coaching',
          clue
        );
      } else if (idleGap >= 30 && hintLevel < 1) {
        const clue = exercise.progressiveHints[0];
        updateExerciseState(exercise.id, (prev) => ({ ...prev, hintLevel: 1 }));
        speakCoach(
          'Tómate tu ritmo con tranquilidad. Aquí tienes una pista para orientarte:',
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
    (nextSectionId: string, nextIdx: number) => {
      voiceEngine.stop();
      lastActivityRef.current = Date.now();
      setSectionId(nextSectionId);
      setExerciseIdx(nextIdx);
      setShowSummary(false);
      setDoubtDraft('');
      setTutorMood('neutral');
      setActiveClue(undefined);
      setTutorMessage(
        'Analiza el último sonido del verbo base o escucha los audios con calma para distinguir /t/, /d/ e /ɪd/.'
      );
    },
    []
  );

  const handleSelectOption = (optionId: string) => {
    if (!exercise || isSolved) return;
    registerActivity();
    updateExerciseState(exercise.id, (prev) => ({
      ...prev,
      selectedOption: optionId,
    }));
  };

  const handlePlayAudioOption = (optionId: string, spokenText: string) => {
    if (!exercise) return;
    registerActivity();
    updateExerciseState(exercise.id, (prev) => {
      const currentListened = prev.listenedOptionIds ?? [];
      return currentListened.includes(optionId)
        ? prev
        : { ...prev, listenedOptionIds: [...currentListened, optionId] };
    });
    speakEnglish(spokenText, false);
  };

  const handleCheckAnswer = () => {
    if (!exercise) return;
    registerActivity();
    const chosen = exState.selectedOption ?? '';
    if (!chosen) return;

    const isCorrect = chosen === exercise.correctAnswer;

    if (isCorrect) {
      updateExerciseState(
        exercise.id,
        (prev) => ({
          ...prev,
          solved: true,
          revealed: false,
          attempts: (prev.attempts ?? 0) + 1,
        }),
        (prevStreak) => prevStreak + 1
      );
      const praise = praiseDeckRef.current.next();
      setTutorMessage(`${praise.display} ${exercise.feedbackEs}`);
      setTutorMood('celebration');
      setActiveClue(
        `${exercise.past} · ${ED_SOUND_META[exercise.sound].symbol}`
      );
      if (!voiceMuted) {
        voiceEngine.speak({
          text: `${praise.speakText} {en:${exercise.spokenEnglish}}`,
          mode: 'mixed-en',
          targetLang: 'en',
          muted: false,
          onStart: () => setIsSpeaking(true),
          onEnd: () => setIsSpeaking(false),
        });
      }
    } else {
      const nextHint = Math.min(3, Math.max(1, hintLevel + 1)) as 1 | 2 | 3;
      const diagnostic = diagnoseEdPronunciationMistake(chosen, exercise);
      updateExerciseState(
        exercise.id,
        (prev) => ({
          ...prev,
          attempts: (prev.attempts ?? 0) + 1,
          hintLevel: nextHint,
        }),
        0
      );
      speakCoach(diagnostic, 'coaching', exercise.progressiveHints[nextHint - 1]);
    }
  };

  const handleRevealSolution = () => {
    if (!exercise) return;
    registerActivity();
    updateExerciseState(
      exercise.id,
      (prev) => ({
        ...prev,
        solved: true,
        revealed: true,
        hintLevel: 3,
        selectedOption: exercise.correctAnswer,
      }),
      0
    );
    speakCoach(
      `Explicación guiada: ${exercise.feedbackEs}`,
      'neutral',
      `${exercise.past} · ${ED_SOUND_META[exercise.sound].symbol}`
    );
  };

  const handleResetExercise = () => {
    if (!exercise) return;
    registerActivity();
    updateExerciseState(exercise.id, (prev) => ({
      confidence: prev.confidence,
      feedbackNote: prev.feedbackNote,
      aiTutorReply: prev.aiTutorReply,
    }));
    setTutorMood('neutral');
    setActiveClue(undefined);
    setTutorMessage(
      'Reiniciamos este punto. Escucha o analiza de nuevo la terminación sin afán.'
    );
  };

  const handleAskTutor = async () => {
    if (!exercise) return;
    const cleanDoubt =
      doubtDraft.trim() ||
      `¿Por qué el pasado "${exercise.past}" se pronuncia con sonido ${
        ED_SOUND_META[exercise.sound].symbol
      }?`;
    registerActivity();
    setTutorLoading(true);
    try {
      const response = await fetch('/api/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ask',
          topicSlug: 'en-a1-regular-past-ed',
          topicTitle: 'Pronunciación de verbos regulares (-ed)',
          language: 'en',
          level: 'A1',
          questionPrompt: `${exercise.numberLabel} · Verbo "${exercise.infinitive} → ${exercise.past}" (${exercise.meaningEs}): ${exercise.promptEs}`,
          studentDoubt: cleanDoubt,
          currentHint: exercise.progressiveHints[Math.min(2, hintLevel)],
          currentExplanation: isSolved
            ? exercise.feedbackEs
            : exercise.progressiveHints[Math.min(2, hintLevel)],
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

  const filteredPdfVerbs = useMemo(() => {
    const q = verbQuery.trim().toLowerCase();
    return PDF_REGULAR_VERBS.filter((row) => {
      if (soundFilter !== 'all' && row.sound !== soundFilter) return false;
      if (!q) return true;
      return (
        row.infinitive.toLowerCase().includes(q) ||
        row.past.toLowerCase().includes(q) ||
        row.meaningEs.toLowerCase().includes(q) ||
        row.pastEs.toLowerCase().includes(q) ||
        row.pdfGroup.toLowerCase().includes(q)
      );
    });
  }, [soundFilter, verbQuery]);

  const soundCounts = useMemo(() => {
    let t = 0;
    let d = 0;
    let id = 0;
    for (const v of PDF_REGULAR_VERBS) {
      if (v.sound === 't') t++;
      else if (v.sound === 'd') d++;
      else id++;
    }
    return { t, d, id, total: PDF_REGULAR_VERBS.length };
  }, []);

  const solvedCount = useMemo(
    () =>
      ED_GAME_SECTIONS.reduce(
        (acc, sec) =>
          acc + sec.exercises.filter((ex) => store.items[ex.id]?.solved).length,
        0
      ),
    [store.items]
  );

  const solvedCleanCount = useMemo(
    () =>
      ED_GAME_SECTIONS.reduce(
        (acc, sec) =>
          acc +
          sec.exercises.filter(
            (ex) => store.items[ex.id]?.solved && !store.items[ex.id]?.revealed
          ).length,
        0
      ),
    [store.items]
  );

  const goNextExercise = () => {
    if (exerciseIdx + 1 < exercises.length) {
      navigateToExercise(currentSection.id, exerciseIdx + 1);
      return;
    }
    const secIdx = ED_GAME_SECTIONS.findIndex(
      (s) => s.id === currentSection.id
    );
    if (secIdx >= 0 && secIdx + 1 < ED_GAME_SECTIONS.length) {
      navigateToExercise(ED_GAME_SECTIONS[secIdx + 1].id, 0);
    } else {
      setShowSummary(true);
    }
  };

  const copySummaryReport = async () => {
    const lines: string[] = [
      'ACCENTO — Juego de Pronunciación: Verbos Regulares (-ed)',
      `Ejercicios completados: ${solvedCount}/${TOTAL_ED_EXERCISES} (${solvedCleanCount} resueltos de forma autónoma)`,
      `Racha actual de aciertos seguidos: ${store.streak}`,
      '',
    ];
    for (const sec of ED_GAME_SECTIONS) {
      const doneInSec = sec.exercises.filter(
        (ex) => store.items[ex.id]?.solved
      ).length;
      lines.push(`${sec.badge}: ${doneInSec}/${sec.exercises.length}`);
      for (const ex of sec.exercises) {
        const st = store.items[ex.id];
        if (st?.confidence === 'doubt' || st?.feedbackNote) {
          lines.push(
            `  - ${ex.numberLabel} (${ex.infinitive} → ${ex.past}, ${
              ED_SOUND_META[ex.sound].symbol
            }): ${st.confidence === 'doubt' ? '[Tengo duda] ' : ''}${
              st.feedbackNote ?? ''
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
      // Clipboard unsupported
    }
  };

  if (!exercise) return null;

  const isThreeSoundMode =
    exercise.kind === 'classify-sound' ||
    exercise.kind === 'listen-ending' ||
    exercise.kind === 'context-sound';

  const canRevealFallback =
    !isSolved && ((exState.attempts ?? 0) >= 2 || hintLevel >= 3);

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      {/* Top Game Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#ECE5D8] bg-white px-5 py-4 shadow-xs">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#ECE5D8] bg-[#FBF9F5] px-3.5 py-2 text-xs font-bold text-[#1E293B] transition hover:border-[#2563EB]/40 hover:bg-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Volver</span>
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FFFBEB] px-2.5 py-0.5 text-[11px] font-bold text-[#B45309]">
                <Headphones className="h-3 w-3" />
                Inglés Nivel I · Universidad de Pamplona
              </span>
              <span className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-bold text-[#2563EB]">
                Resueltos: {solvedCount} / {TOTAL_ED_EXERCISES}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-bold text-[#047857]">
                <Flame className="h-3 w-3" />
                Aciertos seguidos: {store.streak}
              </span>
            </div>
            <h1 className="mt-1 font-serif text-lg font-bold text-[#1E293B] sm:text-xl">
              Juego de Pronunciación: Verbos Regulares (-ed)
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              registerActivity();
              setShowPdfGuide((prev) => !prev);
            }}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition ${
              showPdfGuide
                ? 'border-[#2563EB] bg-[#2563EB] text-white'
                : 'border-[#2563EB]/30 bg-[#EFF6FF] text-[#2563EB] hover:bg-white'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Reglas y lista del PDF</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSummary((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition ${
              showSummary
                ? 'border-[#1E293B] bg-[#1E293B] text-white'
                : 'border-[#ECE5D8] bg-[#FBF9F5] text-[#1E293B] hover:border-[#1E293B]/35'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{showSummary ? 'Volver al juego' : 'Resumen'}</span>
          </button>
        </div>
      </div>

      {/* Collapsible PDF Guide Drawer */}
      {showPdfGuide && (
        <section className="mt-4 rounded-3xl border border-[#2563EB]/25 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1ECE2] pb-4">
            <div>
              <h2 className="font-serif text-lg font-bold text-[#1E293B]">
                Guía fonética y lista completa de verbos regulares del PDF
              </h2>
              <p className="text-xs text-[#64748B]">
                Los {soundCounts.total} verbos regulares en pasado del documento &ldquo;Full List of Verbs&rdquo;, organizados por su sonido final (/t/, /d/, /ɪd/).
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'rules', label: 'Reglas /t/ · /d/ · /ɪd/' },
                  {
                    id: 'verbs',
                    label: `Lista del PDF (${soundCounts.total})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    registerActivity();
                    setGuideTab(tab.id);
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    guideTab === tab.id
                      ? 'bg-[#2563EB] text-white'
                      : 'border border-[#ECE5D8] bg-[#FBF9F5] text-[#475569] hover:border-[#2563EB]/40'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {guideTab === 'rules' && (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {ED_PRONUNCIATION_RULES.map((rule) => (
                <div
                  key={rule.id}
                  className={`flex flex-col justify-between rounded-2xl border p-4 ${
                    rule.variant === 'warning'
                      ? 'border-[#E63946]/30 bg-[#FEF2F2]/60'
                      : 'border-[#ECE5D8] bg-[#FBF9F5]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-block rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-[#1E293B] shadow-2xs">
                        {rule.badge}
                      </span>
                      <span className="font-mono text-sm font-extrabold text-[#2563EB]">
                        {rule.soundSymbol}
                      </span>
                    </div>
                    <h3 className="mt-2 text-sm font-bold text-[#1E293B]">
                      {rule.title}
                    </h3>
                    <p className="mt-1 text-xs text-[#475569]">{rule.ruleEs}</p>
                    <p className="mt-2 rounded-xl bg-white px-3 py-2 text-xs font-medium text-[#B45309]">
                      {rule.trickEs}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#ECE5D8] pt-3">
                    <div className="flex flex-wrap gap-1.5">
                      {rule.exampleVerbs.map((exVerb) => (
                        <span
                          key={exVerb}
                          className="rounded-lg bg-white px-2 py-0.5 text-xs font-bold text-[#1E293B]"
                        >
                          {exVerb}
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => speakEnglish(rule.spokenExample)}
                      aria-label={`Escuchar ejemplos ${rule.title}`}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-[#2563EB]/30 bg-white px-3 text-xs font-bold text-[#2563EB] transition hover:bg-[#EFF6FF]"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>Oír</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {guideTab === 'verbs' && (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSoundFilter('all')}
                    className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                      soundFilter === 'all'
                        ? 'bg-[#1E293B] text-white'
                        : 'border border-[#ECE5D8] bg-[#FBF9F5] text-[#475569]'
                    }`}
                  >
                    Todos ({soundCounts.total})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSoundFilter('t')}
                    className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                      soundFilter === 't'
                        ? 'border-[#1E293B] bg-[#1E293B] text-white'
                        : 'border-[#F59E0B]/45 bg-[#FFFBEB] text-[#B45309]'
                    }`}
                  >
                    Sonido /t/ ({soundCounts.t})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSoundFilter('d')}
                    className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                      soundFilter === 'd'
                        ? 'border-[#1E293B] bg-[#1E293B] text-white'
                        : 'border-[#2563EB]/35 bg-[#EFF6FF] text-[#1D4ED8]'
                    }`}
                  >
                    Sonido /d/ ({soundCounts.d})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSoundFilter('id')}
                    className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                      soundFilter === 'id'
                        ? 'border-[#1E293B] bg-[#1E293B] text-white'
                        : 'border-[#10B981]/40 bg-[#ECFDF5] text-[#047857]'
                    }`}
                  >
                    Sonido /ɪd/ ({soundCounts.id})
                  </button>
                </div>

                <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
                  <input
                    type="text"
                    value={verbQuery}
                    onChange={(e) => setVerbQuery(e.target.value)}
                    placeholder="Buscar verbo, grupo o traducción..."
                    className="w-full rounded-full border border-[#ECE5D8] bg-[#FBF9F5] py-1.5 pr-3 pl-8 text-xs text-[#1E293B] outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              <div className="max-h-80 overflow-y-auto rounded-2xl border border-[#ECE5D8]">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#FBF9F5] text-[11px] font-bold text-[#475569]">
                    <tr className="border-b border-[#ECE5D8]">
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Infinitivo</th>
                      <th className="px-3 py-2">Pasado (-ed)</th>
                      <th className="px-3 py-2">Sonido</th>
                      <th className="px-3 py-2">Grupo PDF</th>
                      <th className="px-3 py-2">Español</th>
                      <th className="px-3 py-2 text-right">Audio</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1ECE2]">
                    {filteredPdfVerbs.map((row) => (
                      <tr key={row.pdfNumber} className="bg-white">
                        <td className="px-3 py-2 font-mono text-[#64748B]">
                          {row.pdfNumber}
                        </td>
                        <td className="px-3 py-2 font-semibold text-[#1E293B]">
                          {row.infinitive}
                          <span className="block text-[10px] font-normal text-[#64748B]">
                            base: {row.finalBasePhoneme}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-bold text-[#2563EB]">
                          {row.past}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                              ED_SOUND_META[row.sound].badgeClass
                            }`}
                          >
                            {ED_SOUND_META[row.sound].symbol}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-[11px] text-[#64748B]">
                          {row.pdfGroup}
                        </td>
                        <td className="px-3 py-2 text-[#475569]">
                          {row.meaningEs} → <strong>{row.pastEs}</strong>
                          {row.note && (
                            <span className="block text-[10px] text-[#B45309]">
                              {row.note}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => speakEnglish(row.past)}
                            aria-label={`Pronunciar ${row.past}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#ECE5D8] text-[#2563EB] transition hover:bg-[#EFF6FF]"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Summary View */}
      {showSummary ? (
        <section className="mt-5 rounded-3xl border border-[#ECE5D8] bg-white p-6 shadow-xs sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#F1ECE2] pb-5">
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-3 py-1 text-xs font-bold text-[#059669]">
                <Sparkles className="h-3.5 w-3.5" />
                Progreso del juego
              </span>
              <h2 className="mt-2 font-serif text-2xl font-bold text-[#1E293B]">
                Resumen · Pronunciación -ed ({solvedCount}/{TOTAL_ED_EXERCISES})
              </h2>
              <p className="mt-1 text-sm text-[#475569]">
                Resueltos de forma autónoma sin ver explicación:{' '}
                <strong>{solvedCleanCount}</strong> de {TOTAL_ED_EXERCISES}.
              </p>
            </div>

            <button
              type="button"
              onClick={copySummaryReport}
              className="inline-flex items-center gap-2 rounded-full bg-[#2563EB] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#1D4ED8]"
            >
              {copiedReport ? (
                <>
                  <Check className="h-4 w-4" />
                  <span>¡Resumen copiado!</span>
                </>
              ) : (
                <>
                  <ClipboardCopy className="h-4 w-4" />
                  <span>Copiar resumen de práctica</span>
                </>
              )}
            </button>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {ED_GAME_SECTIONS.map((sec) => {
              const secSolved = sec.exercises.filter(
                (ex) => store.items[ex.id]?.solved
              ).length;
              return (
                <div
                  key={sec.id}
                  className="rounded-2xl border border-[#ECE5D8] bg-[#FBF9F5] p-4"
                >
                  <p className="text-xs font-bold text-[#2563EB]">{sec.badge}</p>
                  <p className="mt-1 font-serif text-lg font-bold text-[#1E293B]">
                    {secSolved} / {sec.exercises.length} resueltos
                  </p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {sec.exercises.map((ex, i) => {
                      const st = store.items[ex.id];
                      return (
                        <button
                          key={ex.id}
                          type="button"
                          onClick={() => navigateToExercise(sec.id, i)}
                          className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                            st?.solved && !st?.revealed
                              ? 'bg-[#ECFDF5] text-[#047857]'
                              : st?.solved
                              ? 'bg-[#FFF5E9] text-[#B45309]'
                              : 'border border-[#ECE5D8] bg-white text-[#475569]'
                          }`}
                        >
                          {ex.numberLabel} · {ex.past}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <>
          {/* 5 Game Mode Tabs */}
          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {ED_GAME_SECTIONS.map((sec, idx) => {
              const doneInSec = sec.exercises.filter(
                (ex) => store.items[ex.id]?.solved
              ).length;
              const active = sec.id === currentSection.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => navigateToExercise(sec.id, 0)}
                  className={`flex flex-col items-start rounded-2xl border px-3.5 py-2.5 text-left transition ${
                    active
                      ? 'border-[#2563EB] bg-[#2563EB] text-white shadow-xs'
                      : 'border-[#ECE5D8] bg-white text-[#1E293B] hover:border-[#2563EB]/40'
                  }`}
                >
                  <span
                    className={`text-[10px] font-bold ${
                      active ? 'text-[#BFDBFE]' : 'text-[#64748B]'
                    }`}
                  >
                    Modo {idx + 1} · {doneInSec}/{sec.exercises.length}
                  </span>
                  <span className="mt-0.5 line-clamp-1 text-xs font-bold">
                    {sec.badge.replace(/^Modo \d+ · /, '')}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Active Exercise Stage */}
          <main className="mt-4 rounded-3xl border border-[#ECE5D8] bg-white p-5 shadow-xs sm:p-7">
            {/* Section Title & Exercise Number Pills */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1ECE2] pb-4">
              <div>
                <p className="text-xs font-bold text-[#E63946]">
                  {currentSection.badge}
                </p>
                <h2 className="mt-0.5 font-serif text-xl font-bold text-[#1E293B]">
                  {currentSection.title}
                </h2>
                <p className="text-xs text-[#64748B]">
                  {currentSection.subtitle}
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {exercises.map((item, idx) => {
                  const st = store.items[item.id];
                  const isCurr = idx === exerciseIdx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateToExercise(currentSection.id, idx)}
                      className={`inline-flex h-8 min-w-[2.4rem] items-center justify-center rounded-xl border px-2 text-xs font-bold transition ${
                        isCurr
                          ? 'border-[#E63946] bg-[#FEF2F2] text-[#E63946]'
                          : st?.solved
                          ? 'border-[#10B981]/40 bg-[#ECFDF5] text-[#047857]'
                          : 'border-[#ECE5D8] bg-[#FBF9F5] text-[#475569] hover:border-[#2563EB]/40'
                      }`}
                    >
                      {st?.solved && !isCurr ? (
                        <Check className="mr-0.5 h-3 w-3" />
                      ) : null}
                      {item.numberLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Automatic Silent Coaching Bubble (NO help button, NO stopwatch UI) */}
            <div className="mt-5 space-y-3">
              <TutorBubble
                message={tutorMessage}
                mood={tutorMood}
                isSpeaking={isSpeaking}
                clueLabel={activeClue}
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {canRevealFallback && (
                    <button
                      type="button"
                      onClick={handleRevealSolution}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-xs font-bold text-[#475569] transition hover:border-[#1E293B]"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Ver explicación guiada</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleResetExercise}
                  className="inline-flex items-center gap-1 rounded-full border border-[#ECE5D8] bg-[#FBF9F5] px-3 py-1.5 text-xs font-bold text-[#64748B] transition hover:text-[#1E293B]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reiniciar</span>
                </button>
              </div>
            </div>

            {/* Question Card */}
            <div className="mt-5 rounded-3xl border border-[#ECE5D8] bg-[#FBF9F5] p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-[#1E293B] shadow-2xs">
                  Reto {exercise.numberLabel}
                </span>

                {exercise.kind === 'listen-ending' ? (
                  <span className="rounded-full border border-[#ECE5D8] bg-white px-3 py-1 text-xs font-medium text-[#475569]">
                    Significado: <strong>{exercise.pastEs}</strong> (
                    {exercise.meaningEs})
                  </span>
                ) : (
                  <span className="rounded-full border border-[#ECE5D8] bg-white px-3 py-1 text-xs font-medium text-[#475569]">
                    Significado: <strong>{exercise.meaningEs}</strong> →{' '}
                    <strong>{exercise.pastEs}</strong>
                  </span>
                )}
              </div>

              <p className="mt-3 text-base font-bold text-[#1E293B]">
                {exercise.promptEs}
              </p>

              {/* MODE 1: CLASSIFY SOUND — Verb Header */}
              {exercise.kind === 'classify-sound' && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#ECE5D8] bg-white p-4">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                      Verbo regular del listado
                    </span>
                    <p className="mt-0.5 text-2xl font-extrabold text-[#1E293B]">
                      {exercise.infinitive} →{' '}
                      <span className="text-[#2563EB]">{exercise.past}</span>
                    </p>
                  </div>

                  {isSolved && (
                    <button
                      type="button"
                      onClick={() => speakEnglish(exercise.spokenEnglish)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#2563EB]/30 bg-[#EFF6FF] px-3.5 py-2 text-xs font-bold text-[#2563EB] transition hover:bg-white"
                    >
                      <Volume2 className="h-4 w-4" />
                      <span>Escuchar pronunciación</span>
                    </button>
                  )}
                </div>
              )}

              {/* MODE 2: LISTEN ENDING — Audio Player (Verb hidden until solved) */}
              {exercise.kind === 'listen-ending' && (
                <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-[#2563EB]/25 bg-white p-4">
                  <button
                    type="button"
                    onClick={() => {
                      registerActivity();
                      speakEnglish(exercise.spokenEnglish, false);
                    }}
                    className="inline-flex items-center gap-2 rounded-full bg-[#2563EB] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#1D4ED8]"
                  >
                    <Volume2 className="h-4 w-4" />
                    <span>Escuchar verbo</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      registerActivity();
                      speakEnglish(exercise.spokenEnglish, true);
                    }}
                    className="inline-flex items-center gap-2 rounded-full border border-[#2563EB]/30 bg-[#EFF6FF] px-4 py-2 text-xs font-bold text-[#2563EB] transition hover:bg-white"
                  >
                    <Volume2 className="h-4 w-4" />
                    <span>Escuchar despacio</span>
                  </button>

                  {isSolved ? (
                    <p className="w-full pt-1 text-sm font-bold text-[#047857]">
                      Palabra del audio: {exercise.infinitive} →{' '}
                      <span className="underline">{exercise.past}</span> (
                      {ED_SOUND_META[exercise.sound].symbol})
                    </p>
                  ) : (
                    <p className="w-full text-xs text-[#64748B]">
                      La escritura del verbo aparecerá cuando compruebes tu respuesta.
                    </p>
                  )}
                </div>
              )}

              {/* MODE 5: CONTEXT SOUND — Sentence Stage + Audio */}
              {exercise.kind === 'context-sound' && exercise.sentenceEn && (
                <div className="mt-4 space-y-3 rounded-2xl border border-[#2563EB]/25 bg-white p-4 sm:p-5">
                  <p className="text-lg font-bold text-[#1E293B] sm:text-xl">
                    {renderHighlightedSentence(
                      exercise.sentenceEn,
                      exercise.sentenceHighlight
                    )}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        registerActivity();
                        speakEnglish(exercise.spokenEnglish, false);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#2563EB] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#1D4ED8]"
                    >
                      <Volume2 className="h-4 w-4" />
                      <span>Escuchar oración</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        registerActivity();
                        speakEnglish(exercise.spokenEnglish, true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#2563EB]/30 bg-[#EFF6FF] px-4 py-2 text-xs font-bold text-[#2563EB] transition hover:bg-white"
                    >
                      <Volume2 className="h-4 w-4" />
                      <span>Escuchar despacio</span>
                    </button>
                  </div>
                </div>
              )}

              {/* 3 SOUND CARDS (Modes 1, 2 & 5) */}
              {isThreeSoundMode && (
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  {ED_THREE_CHOICES.map((soundKey) => {
                    const meta = ED_SOUND_META[soundKey];
                    const selected = exState.selectedOption === soundKey;
                    const isRightOpt =
                      isSolved && soundKey === exercise.correctAnswer;
                    return (
                      <button
                        key={soundKey}
                        type="button"
                        disabled={isSolved}
                        onClick={() => handleSelectOption(soundKey)}
                        className={`flex flex-col justify-between gap-2 rounded-2xl border p-4 text-left transition ${
                          isRightOpt
                            ? 'border-[#10B981] bg-[#ECFDF5] text-[#047857]'
                            : selected
                            ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E293B] shadow-xs'
                            : 'border-[#ECE5D8] bg-white text-[#1E293B] hover:border-[#2563EB]/45'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-2xl font-extrabold text-[#1E293B]">
                            {meta.symbol}
                          </span>
                          {selected && !isSolved && (
                            <PointingHandCue className="h-5 w-5 shrink-0" />
                          )}
                          {isRightOpt && (
                            <CheckCircle2 className="h-5 w-5 shrink-0 text-[#059669]" />
                          )}
                        </div>
                        <div>
                          <p className="text-xs font-bold">{meta.shortLabel}</p>
                          <p className="mt-0.5 text-[11px] text-[#64748B]">
                            {meta.descriptionEs}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* MODE 3: CHOOSE FROM 4 AUDIO VARIANTS (/t/, /d/, /ɪd/, /ed/) */}
              {exercise.kind === 'choose-audio-4' && exercise.audioOptions && (
                <div className="mt-4 space-y-4">
                  <div className="rounded-2xl border border-[#ECE5D8] bg-white p-4">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                      Verbo escrito con -ed
                    </span>
                    <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
                      <span className="text-3xl font-extrabold text-[#1E293B]">
                        {exercise.past}
                      </span>
                      <span className="text-xs font-semibold text-[#64748B]">
                        (de &ldquo;{exercise.infinitive}&rdquo; → {exercise.pastEs})
                      </span>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {exercise.audioOptions.map((opt) => {
                      const selected = exState.selectedOption === opt.id;
                      const listened = (
                        exState.listenedOptionIds ?? []
                      ).includes(opt.id);
                      const isRightOpt =
                        isSolved && opt.id === exercise.correctAnswer;
                      const variantMeta = ED_SOUND_META[opt.variant];

                      return (
                        <div
                          key={opt.id}
                          role="button"
                          tabIndex={isSolved ? -1 : 0}
                          onClick={() => handleSelectOption(opt.id)}
                          onKeyDown={(e) => {
                            if (
                              !isSolved &&
                              (e.key === 'Enter' || e.key === ' ')
                            ) {
                              e.preventDefault();
                              handleSelectOption(opt.id);
                            }
                          }}
                          className={`flex items-center justify-between gap-3 rounded-2xl border p-4 transition ${
                            isRightOpt
                              ? 'border-[#10B981] bg-[#ECFDF5]'
                              : selected
                              ? 'border-[#2563EB] bg-[#EFF6FF] shadow-xs'
                              : 'cursor-pointer border-[#ECE5D8] bg-white hover:border-[#2563EB]/45'
                          }`}
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-base font-extrabold text-[#1E293B]">
                                {opt.slotLabel}
                              </span>
                              {listened && !isSolved && (
                                <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10px] font-bold text-[#475569]">
                                  Escuchado
                                </span>
                              )}
                              {isSolved && (
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${variantMeta.badgeClass}`}
                                >
                                  {variantMeta.symbol}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-[#64748B]">
                              {isSolved
                                ? variantMeta.shortLabel
                                : selected
                                ? 'Opción seleccionada'
                                : 'Toca para elegir este audio'}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePlayAudioOption(opt.id, opt.spokenText);
                              }}
                              aria-label={`Escuchar ${opt.slotLabel}`}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[#2563EB]/30 bg-[#EFF6FF] px-3 py-1.5 text-xs font-bold text-[#2563EB] transition hover:bg-white"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                              <span>Escuchar</span>
                            </button>

                            {selected && !isSolved && (
                              <PointingHandCue className="h-5 w-5 shrink-0" />
                            )}
                            {isRightOpt && (
                              <CheckCircle2 className="h-5 w-5 shrink-0 text-[#059669]" />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* MODE 4: ODD SOUND OUT */}
              {exercise.kind === 'odd-sound-out' && exercise.oddOptions && (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {exercise.oddOptions.map((opt) => {
                    const selected = exState.selectedOption === opt.id;
                    const isRightOpt =
                      isSolved && opt.id === exercise.correctAnswer;
                    const soundMeta = ED_SOUND_META[opt.sound];

                    return (
                      <div
                        key={opt.id}
                        role="button"
                        tabIndex={isSolved ? -1 : 0}
                        onClick={() => handleSelectOption(opt.id)}
                        onKeyDown={(e) => {
                          if (
                            !isSolved &&
                            (e.key === 'Enter' || e.key === ' ')
                          ) {
                            e.preventDefault();
                            handleSelectOption(opt.id);
                          }
                        }}
                        className={`flex items-center justify-between gap-3 rounded-2xl border p-4 transition ${
                          isRightOpt
                            ? 'border-[#10B981] bg-[#ECFDF5]'
                            : selected
                            ? 'border-[#2563EB] bg-[#EFF6FF] shadow-xs'
                            : 'cursor-pointer border-[#ECE5D8] bg-white hover:border-[#2563EB]/45'
                        }`}
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-lg font-extrabold text-[#1E293B]">
                              {opt.past}
                            </span>
                            {isSolved && (
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${soundMeta.badgeClass}`}
                              >
                                {soundMeta.symbol}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[#64748B]">
                            {opt.infinitive} → {opt.meaningEs}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              registerActivity();
                              speakEnglish(opt.spokenText, false);
                            }}
                            aria-label={`Escuchar ${opt.past}`}
                            className="inline-flex items-center gap-1 rounded-full border border-[#2563EB]/30 bg-[#EFF6FF] px-3 py-1.5 text-xs font-bold text-[#2563EB] transition hover:bg-white"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                            <span>Escuchar</span>
                          </button>

                          {selected && !isSolved && (
                            <PointingHandCue className="h-5 w-5 shrink-0" />
                          )}
                          {isRightOpt && (
                            <CheckCircle2 className="h-5 w-5 shrink-0 text-[#059669]" />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Check / Next Action Bar */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                {!isSolved ? (
                  <button
                    type="button"
                    disabled={!exState.selectedOption}
                    onClick={handleCheckAnswer}
                    className="inline-flex items-center gap-2 rounded-full bg-[#E63946] px-6 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#D62839] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Check className="h-4 w-4" />
                    <span>Comprobar respuesta</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={goNextExercise}
                    className="inline-flex items-center gap-2 rounded-full bg-[#059669] px-6 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#047857]"
                  >
                    <span>
                      {exerciseIdx + 1 < exercises.length
                        ? 'Siguiente ejercicio'
                        : 'Ir al siguiente modo'}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}

                {exState.attempts && !isSolved ? (
                  <span className="text-xs font-medium text-[#64748B]">
                    Intentos en este punto: {exState.attempts}
                  </span>
                ) : null}
              </div>

              {/* Immediate Pedagogical Feedback Banner */}
              {isSolved && (
                <div className="mt-4 rounded-2xl border border-[#10B981]/35 bg-[#ECFDF5] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-[#047857]">
                        Retroalimentación inmediata ·{' '}
                        {ED_SOUND_META[exercise.sound].shortLabel} (
                        {ED_SOUND_META[exercise.sound].symbol})
                      </p>
                      <p className="mt-1 text-sm font-semibold text-[#1E293B]">
                        {exercise.feedbackEs}
                      </p>
                      <p className="mt-1 text-xs font-bold text-[#2563EB]">
                        Pronunciación real: &ldquo;{exercise.spokenEnglish}&rdquo;
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => speakEnglish(exercise.spokenEnglish)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#10B981]/40 bg-white px-3 py-1.5 text-xs font-bold text-[#047857] transition hover:bg-[#F0FDF4]"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>Escuchar</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Persistent Feedback & Notes Space */}
            <section className="mt-5 rounded-3xl border border-[#ECE5D8] bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#1E293B]">
                    Espacio de retroalimentación y dudas
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Anota cómo percibiste este sonido o pregúntale tu duda al tutor.
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'clear', label: '¡Lo dominé!' },
                      { id: 'medium', label: 'Aún me confunde' },
                      { id: 'doubt', label: 'Tengo duda' },
                    ] as const
                  ).map((item) => {
                    const active = exState.confidence === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          registerActivity();
                          updateExerciseState(exercise.id, (prev) => ({
                            ...prev,
                            confidence: item.id,
                          }));
                        }}
                        className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                          active
                            ? 'border-[#2563EB] bg-[#2563EB] text-white'
                            : 'border-[#ECE5D8] bg-[#FBF9F5] text-[#475569] hover:border-[#2563EB]/40'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#475569]">
                    Mis apuntes de este verbo
                  </label>
                  <textarea
                    rows={2}
                    value={exState.feedbackNote ?? ''}
                    onChange={(e) => {
                      registerActivity();
                      const val = e.target.value;
                      updateExerciseState(exercise.id, (prev) => ({
                        ...prev,
                        feedbackNote: val,
                      }));
                    }}
                    placeholder="Ej. Recordar que decided añade sílaba porque decide termina en /d/..."
                    className="w-full rounded-2xl border border-[#ECE5D8] bg-[#FBF9F5] p-3 text-xs text-[#1E293B] outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#475569]">
                    Consulta rápida al tutor
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={doubtDraft}
                      onChange={(e) => {
                        registerActivity();
                        setDoubtDraft(e.target.value);
                      }}
                      placeholder="Ej. ¿Por qué closed suena con /d/ si termina en s?"
                      className="flex-1 rounded-2xl border border-[#ECE5D8] bg-[#FBF9F5] px-3 py-2 text-xs text-[#1E293B] outline-none focus:border-[#2563EB] focus:bg-white"
                    />
                    <button
                      type="button"
                      disabled={tutorLoading}
                      onClick={handleAskTutor}
                      className="inline-flex items-center gap-1.5 rounded-2xl bg-[#2563EB] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#1D4ED8] disabled:opacity-50"
                    >
                      {tutorLoading ? (
                        <HelpCircle className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      <span>Consultar</span>
                    </button>
                  </div>
                  {exState.aiTutorReply && (
                    <p className="mt-2 rounded-2xl border border-[#2563EB]/20 bg-[#EFF6FF] p-2.5 text-xs text-[#1E293B]">
                      {exState.aiTutorReply}
                    </p>
                  )}
                </div>
              </div>
            </section>
          </main>
        </>
      )}
    </div>
  );
}
