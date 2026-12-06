export type WasWereCategoryId =
  | 'afirmativa'
  | 'negativa'
  | 'interrogativa'
  | 'errores';

export type WasWereExerciseKind =
  | 'subject-choice'
  | 'image-choice'
  | 'audio-choice'
  | 'transform-type'
  | 'word-order'
  | 'audio-short-answer'
  | 'error-spot'
  | 'correct-spot';

export interface WasWereOption {
  id: string;
  label: string;
  subLabel?: string;
}

export interface WasWereSubjectMapping {
  id: string;
  groupLabel: string;
  examples: string[];
  pronoun: string;
  affirmative: 'was' | 'were';
  negative: "wasn't" | "weren't";
  interrogative: 'Was' | 'Were';
  exampleEn: string;
  exampleEs: string;
}

export interface WasWereRuleCard {
  id: string;
  category: WasWereCategoryId;
  badge: string;
  title: string;
  formula: string;
  noteEs: string;
  exampleEn: string;
  exampleEs: string;
}

export interface WasWereExercise {
  id: string;
  sectionId: WasWereCategoryId;
  kind: WasWereExerciseKind;
  numberLabel: string;
  subjectLabel: string;
  pronounEquivalent: string;
  subjectNote: string;
  promptEs: string;
  sentenceParts?: { before: string; after: string };
  affirmativeCue?: string;
  imageUrl?: string;
  imageAlt?: string;
  wordTokens?: string[];
  shortAnswerCue?: { label: string; positive: boolean };
  options?: WasWereOption[];
  correctAnswer: string;
  acceptedAnswers: string[];
  spokenEnglish: string;
  progressiveHints: [string, string, string];
  feedbackEs: string;
  translationEs: string;
  correctedSentence?: string;
  errorCategoryLabel?: string;
}

export interface WasWereCategoryGrade {
  grade: number;
  solvedCount: number;
  totalCount: number;
  firstTryCount: number;
  totalMistakes: number;
  completed: boolean;
  labelEs: string;
  tone: 'emerald' | 'blue' | 'amber' | 'rose';
}

export interface WasWereSection {
  id: WasWereCategoryId;
  badge: string;
  title: string;
  subtitle: string;
  exercises: WasWereExercise[];
}
