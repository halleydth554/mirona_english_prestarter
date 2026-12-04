import { alphabetCards, islandLesson, islandLocalBank } from './alphabet-island';
import { numberCards, numberLesson, numberPatterns, numberQA } from './number-express';
import { studioColors, studioLesson, studioQA } from './little-artist-studio';
import { colorWorlds, safariStory } from './color-worlds';

export const localReviews = [
  { lesson: islandLesson, bank: islandLocalBank,
    reading: alphabetCards.map(card => ({ text: card.upper + ' is for ' + card.word, example: card.letter.text })) },
  { lesson: numberLesson, bank: numberQA.questions,
    reading: [...numberCards.map(card => ({ text: card.n + ' - ' + card.word, example: card.audio.text })),
      ...numberPatterns.map(pattern => ({ text: pattern.question.text, example: pattern.answer.text }))] },
  { lesson: studioLesson, bank: studioQA.questions,
    reading: studioColors.map(card => ({ text: card.color, example: card.answer.text })) },
  ...colorWorlds.map(world => ({ lesson: world.lesson, bank: world.labBank,
    reading: [...world.cards.map(card => ({ text: card.color, example: card.answer.text })),
      ...(world.lesson.slug.includes('safari') ? safariStory.map(page => ({ text: page.text })) : [])] })),
];
