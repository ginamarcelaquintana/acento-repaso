export type EdSoundKey = 't' | 'd' | 'id';

export type EdAudioVariantKey = 't' | 'd' | 'id' | 'ed';

export type EdGameKind =
  | 'context-sound'
  | 'listen-ipa'
  | 'choose-audio-4'
  | 'odd-sound-out';

export interface EdRuleCard {
  id: string;
  badge: string;
  title: string;
  soundSymbol: string;
  ruleEs: string;
  trickEs: string;
  exampleVerbs: string[];
  spokenExample: string;
  variant: 't' | 'd' | 'id' | 'warning';
}

export interface PdfRegularVerb {
  pdfNumber: number;
  infinitive: string;
  thirdPerson: string;
  past: string;
  meaningEs: string;
  pastEs: string;
  pdfGroup: string;
  sound: EdSoundKey;
  finalBasePhoneme: string;
  note?: string;
}

export interface EdIpaOption {
  id: string;
  ipa: string;
  variant: EdAudioVariantKey;
}

export interface EdAudioOption {
  id: string;
  slotLabel: string;
  variant: EdAudioVariantKey;
  spokenText: string;
}

export interface EdOddVerbOption {
  id: string;
  infinitive: string;
  past: string;
  meaningEs: string;
  sound: EdSoundKey;
  spokenText: string;
}

export interface EdGameExercise {
  id: string;
  sectionId: string;
  kind: EdGameKind;
  numberLabel: string;
  infinitive: string;
  past: string;
  meaningEs: string;
  pastEs: string;
  sound: EdSoundKey;
  promptEs: string;
  sentenceEn?: string;
  sentenceHighlight?: string;
  sentenceEs?: string;
  ipaOptions?: EdIpaOption[];
  audioOptions?: EdAudioOption[];
  oddOptions?: EdOddVerbOption[];
  correctAnswer: string;
  spokenEnglish: string;
  progressiveHints: [string, string, string];
  feedbackEs: string;
}

export interface EdGameSection {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  kind: EdGameKind;
  exercises: EdGameExercise[];
}
