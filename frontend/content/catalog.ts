import { studentCatalog } from '../domain/catalog';
import type { Curriculum, Letter, Theme } from '../domain/catalog';
import { asset } from './assets';

// Small platform starter based on the verified alphabet examples (Lesson 01, slides 3–7).
const letters: readonly Letter[] = [
  { glyph: 'A', word: 'apple' },
  { glyph: 'B', word: 'bear' },
  { glyph: 'C', word: 'cat' },
];
export const trailTheme: Theme = {
  world: asset('letters', 'world'),
  mascot: { welcome: asset('milo', 'mascot'), success: asset('milo', 'mascot') },
  layout: 'trail', skin: 'forest', motion: 'gentle',
};

const content: readonly Curriculum[] = [{
  id: 'mirona-first-english', title: 'Mirona English',
  courses: [{
    id: 'first-adventure', slug: 'first-adventure', title: 'First English Adventure', order: 10, showOnHome: false,
    units: [{
      id: 'first-letters', slug: 'first-letters', title: 'First letters', order: 10, theme: trailTheme,
      lessons: [{
        id: 'alphabet-warmup', slug: 'alphabet-warmup', title: 'Alphabet Warm-up', order: 10, version: 1,
        status: 'published', summary: 'Meet A, B and C, then match each word to its first letter.',
        objectives: ['Recognize A, B and C', 'Match each letter with a familiar word'],
        vocabulary: ['alphabet.apple', 'alphabet.bear', 'alphabet.cat'],
        grammar: [],
        exercise: { kinds: ['explore', 'mixed'], skillIds: ['alphabet.initial-letter'] },
        practice: { documentId: 'lesson-01-alphabet', slides: [3, 4, 5, 6, 7], collectionId: 'alphabet-island' },
        theme: trailTheme, assets: [asset('letters', 'world')],
        activities: [
          { id: 'warmup-explore', title: 'Explore A, B and C', kind: 'explore', letters },
          { id: 'warmup-mixed', title: 'Match the first letter', kind: 'mixed',
            questions: [
              { id: 'apple-letter', prompt: 'Which letter starts apple?', options: ['B', 'A', 'C'], answer: 'A' },
              { id: 'bear-letter', prompt: 'Which letter starts bear?', options: ['C', 'B', 'A'], answer: 'B' },
              { id: 'cat-letter', prompt: 'Which letter starts cat?', options: ['C', 'A', 'B'], answer: 'C' },
            ] },
        ],
      }],
    }],
  }],
}];

export const catalog = studentCatalog(content);
