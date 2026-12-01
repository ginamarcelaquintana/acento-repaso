import type {
  EdAudioVariantKey,
  EdGameExercise,
  EdSoundKey,
} from '@/types/ed-pronunciation-game';

export const ED_SOUND_META: Record<
  EdAudioVariantKey,
  {
    symbol: string;
    shortLabel: string;
    descriptionEs: string;
    badgeClass: string;
  }
> = {
  t: {
    symbol: '/t/',
    shortLabel: 'Sonido /t/',
    descriptionEs:
      'Consonantes sordas sin vibración (/p/, /k/, /f/, /s/, /ʃ/, /tʃ/, /ks/)',
    badgeClass: 'border-[#F59E0B]/45 bg-[#FFFBEB] text-[#B45309]',
  },
  d: {
    symbol: '/d/',
    shortLabel: 'Sonido /d/',
    descriptionEs:
      'Vocales, diptongos y consonantes sonoras con vibración (/b/, /g/, /l/, /m/, /n/, /r/, /v/, /z/, /dʒ/, /ð/)',
    badgeClass: 'border-[#2563EB]/35 bg-[#EFF6FF] text-[#1D4ED8]',
  },
  id: {
    symbol: '/ɪd/',
    shortLabel: 'Sonido /ɪd/',
    descriptionEs:
      'Sílaba extra únicamente cuando el verbo base termina en sonido /t/ o /d/',
    badgeClass: 'border-[#10B981]/40 bg-[#ECFDF5] text-[#047857]',
  },
  ed: {
    symbol: '/ed/',
    shortLabel: 'Error común /ed/',
    descriptionEs:
      'Lectura literal del español; en inglés regular nunca se pronuncia así',
    badgeClass: 'border-[#E63946]/35 bg-[#FEF2F2] text-[#BE123C]',
  },
};

export const ED_THREE_CHOICES: EdSoundKey[] = ['t', 'd', 'id'];

export function diagnoseEdPronunciationMistake(
  selectedId: string,
  exercise: EdGameExercise
): string {
  if (!selectedId) {
    return 'Selecciona primero una opción para comprobar tu respuesta.';
  }

  if (exercise.kind === 'listen-ipa' && exercise.ipaOptions) {
    const picked = exercise.ipaOptions.find((opt) => opt.id === selectedId);
    if (!picked) return exercise.progressiveHints[0];

    if (picked.variant === 'ed') {
      return `¡Ojo con la trampa del español! En inglés la terminación -ed nunca se transcribe ni se pronuncia literal como /ed/. Escucha cuántos golpes de voz oyes realmente.`;
    }

    if (picked.variant === 'id' && exercise.sound !== 'id') {
      return `La transcripción ${picked.ipa} agrega una sílaba extra /ɪd/, pero solo ocurre cuando el verbo base termina en sonido /t/ o /d/. Escucha de nuevo cuántas sílabas suenan.`;
    }

    if (picked.variant !== 'id' && exercise.sound === 'id') {
      return `Escucha con calma el final del verbo: la base termina sonoramente en /t/ o /d/, así que la transcripción necesita la sílaba extra /ɪd/.`;
    }

    return `¡Muy cerca! La transcripción ${picked.ipa} cambia la vibración final. Escúchalo despacio: si vibra en la garganta termina en /d/; si es aire seco termina en /t/.`;
  }

  if (exercise.kind === 'choose-audio-4' && exercise.audioOptions) {
    const picked = exercise.audioOptions.find((opt) => opt.id === selectedId);
    if (!picked) return exercise.progressiveHints[0];

    if (picked.variant === 'ed') {
      return `¡Ojo con la trampa del español! Leer -ed literalmente como "ed" nunca ocurre en los verbos regulares en inglés. Escucha el último sonido del verbo base.`;
    }

    if (picked.variant === 'id' && exercise.sound !== 'id') {
      return `Ese audio agrega una sílaba extra /ɪd/, pero "${exercise.infinitive}" no termina en sonido /t/ ni /d/. Busca una terminación corta en un solo golpe de voz.`;
    }

    if (picked.variant !== 'id' && exercise.sound === 'id') {
      return `Escucha con atención la base "${exercise.infinitive}": su último sonido hablado es /t/ o /d/, así que el pasado debe escucharse con sílaba extra /ɪd/.`;
    }

    return `¡Muy cerca! Ese audio cambia si el final vibra o no. Pon tu mano en la garganta al decir "${exercise.infinitive}": si vibra busca /d/; si solo sale aire busca /t/.`;
  }

  if (exercise.kind === 'odd-sound-out' && exercise.oddOptions) {
    const pickedVerb = exercise.oddOptions.find((opt) => opt.id === selectedId);
    if (pickedVerb && pickedVerb.sound !== exercise.sound) {
      const pickedMeta = ED_SOUND_META[pickedVerb.sound];
      return `"${pickedVerb.past}" comparte el sonido ${pickedMeta.symbol} con otras dos tarjetas del grupo. Escucha los cuatro audios y ubica la única palabra diferente.`;
    }
    return exercise.progressiveHints[0];
  }

  const chosenSound = selectedId as EdSoundKey;
  const silentENote = exercise.infinitive.endsWith('e')
    ? ` Recuerda que la "-e" final en "${exercise.infinitive}" es muda; cuenta el sonido justo anterior.`
    : '';

  if (chosenSound === 'id' && exercise.sound !== 'id') {
    return `¡Cuidado! El sonido /ɪd/ agrega una sílaba extra y solo ocurre cuando el verbo base termina en sonido /t/ o /d/.${silentENote}`;
  }

  if (chosenSound !== 'id' && exercise.sound === 'id') {
    return `Fíjate en la base "${exercise.infinitive}": su último sonido real es /t/ o /d/, por eso forma obligatoriamente la sílaba extra /ɪd/.${silentENote}`;
  }

  if (
    (chosenSound === 't' && exercise.sound === 'd') ||
    (chosenSound === 'd' && exercise.sound === 't')
  ) {
    return `¡Casi! Ambos suenan cortos sin sílaba extra, pero revisa la vibración en tu garganta al decir "${exercise.infinitive}": si vibra es /d/ y si solo sale aire es /t/.${silentENote}`;
  }

  return exercise.progressiveHints[0];
}
