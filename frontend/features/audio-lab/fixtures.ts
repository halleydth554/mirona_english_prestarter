import { cue } from '../../domain/audio';
import type { AudioCue } from '../../domain/audio';

export interface Candidate {
  id: string;
  provider: 'Microsoft' | 'Google' | 'Browser' | 'Local file' | 'Piper offline';
  voiceId: string;
  locale: string;
}

export const recordingCandidate: Candidate = {
  id: 'local-recording', provider: 'Local file', voiceId: 'Bản thu có sẵn', locale: 'en-US',
};

export const piperCandidate: Candidate = {
  id: 'piper-en-us-lessac-medium', provider: 'Piper offline', voiceId: 'en_US-lessac-medium', locale: 'en-US',
};

export const neuralCandidates: readonly Candidate[] = [
  ...['Jenny', 'Aria', 'Guy'].map(name => ({
    id: 'azure-' + name.toLowerCase(), provider: 'Microsoft' as const, voiceId: 'en-US-' + name + 'Neural', locale: 'en-US',
  })),
  ...['C', 'D', 'F'].map(name => ({
    id: 'google-neural2-' + name.toLowerCase(), provider: 'Google' as const, voiceId: 'en-US-Neural2-' + name, locale: 'en-US',
  })),
];

export interface PronunciationSample { cue: AudioCue; listenFor: string }

const words = [
  ['cat', 'Âm cuối /t/, không thêm nguyên âm.'],
  ['red', 'Âm cuối /d/.'],
  ['book', 'Âm cuối /k/.'],
  ['bag', 'Âm cuối /ɡ/.'],
  ['fish', 'Âm cuối /ʃ/.'],
  ['pink', 'Cụm cuối /ŋk/.'],
  ['fox', 'Cụm cuối /ks/.'],
  ['watch', 'Âm cuối /tʃ/.'],
  ['orange', 'Trọng âm đầu và âm cuối /dʒ/.'],
  ['five', 'Âm hữu thanh /v/ cuối từ.'],
  ['six', 'Cụm cuối /ks/.'],
  ['heart', 'Âm /r/ theo giọng Mỹ và âm cuối /t/.'],
  ['books', 'Cụm /ks/, đuôi số nhiều /s/.'],
  ['pens', 'Cụm /nz/, đuôi số nhiều /z/.'],
  ['pencils', 'Trọng âm đầu và đuôi số nhiều /z/.'],
  ['rulers', 'Trọng âm đầu và đuôi số nhiều /z/.'],
  ['rectangle', 'Trọng âm đầu và chuyển tiếp giữa các âm tiết.'],
  ['triangle', 'Trọng âm đầu và cụm âm ở âm tiết cuối.'],
] as const;
const sentences = [
  ['what-letter', 'What letter is it?', 'Ngữ điệu câu hỏi, nối “letter is it”.'],
  ['what-number', 'What number is it?', 'Trọng âm “number”, nối “is it”.'],
  ['what-color', 'What color is it?', 'Ngữ điệu và nối “color is it”.'],
  ['red-book', 'It is a red book.', 'Nối “it is a”, giữ âm cuối của “red” và “book”.'],
  ['an-oval', 'It is an oval.', 'Nối “an oval”, trọng âm “oval”.'],
  ['three-books', 'There are three books.', 'Nối “there are”, giữ cụm /ks/ cuối “books”.'],
  ['color-the-kite-purple', 'Color the kite purple.', 'Nhịp câu lệnh, âm cuối “kite”, trọng âm “purple”.'],
  ['pick-a-shape', 'Pick a shape.', 'Nối “pick a”, giữ /p/ cuối “shape”.'],
  ['pencil-case', 'I have a pencil case.', 'Nối “have a”, trọng âm “pencil”, /s/ cuối “case”.'],
] as const;

export const pronunciationSamples: readonly PronunciationSample[] = [
  ...words.map(([word, listenFor]) => ({ cue: cue(word, word, 'word'), listenFor })),
  ...sentences.map(([id, text, listenFor]) => ({ cue: cue(id, text), listenFor })),
];
