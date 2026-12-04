import { isLearningColor } from './colors';
import type { LearningColor } from './colors';
import type { Draft, VerifiedPools } from './generation';
import type { Label, Task } from './schema';

const tag = (value: LearningColor) => 'color.' + value;
const names = (values: readonly LearningColor[]): Label[] => values.map((label, index) => ({ id: 'word-' + index, label }));
const mark = (id: string, label: string, color: LearningColor, shape: NonNullable<Label['paint']>['mark'] = 'swatch'): Label =>
  ({ id, label, paint: { color, mark: shape } });
const scene = (items: readonly Label[]) => ({ kind: 'scene', items }) as const;
const pick = (options: readonly Label[], correct: string) => ({
  kind: 'choice', selection: 'single', options, correctIds: [correct],
} as const);

export function colorActivityCandidates(config: VerifiedPools): Draft[] {
  const colors = [...new Set((config.colors ?? []).filter(isLearningColor))];
  if (colors.length < 2) return [];
  const enabled = new Set(config.colorExercises ?? []);
  const pool: Draft[] = [];
  const palette = colors.map(color => mark(color, color, color));
  for (const [index, color] of colors.entries()) {
    const other = colors[(index + 1) % colors.length]!;
    const word = names(colors);
    const paint = mark('sample', 'Painted paper', color, 'diamond');
    const vocabularyTags = [tag(color)];
    if (enabled.has('look-and-choose')) pool.push({
      exerciseType: 'look-and-choose', variantKey: 'paint-paper-' + color, visual: scene([paint]), vocabularyTags,
      prompt: { instruction: 'Which color is the paper?' }, task: pick(word, word[index]!.id),
    });
    if (enabled.has('read-and-find')) pool.push({
      exerciseType: 'read-and-find', variantKey: 'color-word-' + color, vocabularyTags,
      prompt: { instruction: 'Find the paint with this word.', text: color }, task: pick(palette, color),
    });
    if (enabled.has('fill-in-the-blank')) pool.push({
      exerciseType: 'fill-in-the-blank', variantKey: 'paint-sentence-' + color, vocabularyTags, visual: scene([paint]),
      prompt: { instruction: 'Read the sentence and name the paint.', text: "It's ___." },
      task: { kind: 'text', rule: 'case-insensitive', accepted: [color] },
    });
    const approved = config.colorAudio?.[color];
    if (enabled.has('listen-and-choose') && approved) pool.push({
      exerciseType: 'listen-and-choose', variantKey: 'hear-paint-' + color, vocabularyTags,
      prompt: { instruction: 'Listen to a color.' }, task: pick(palette, color),
      audio: { id: approved.id, approvedAssetId: approved.clipId, locale: 'en-US', required: true, modes: ['normal', 'slow'], replay: true, failure: 'skip' },
    });
    const items = [paint, mark('other', 'Paper heart', other, 'heart')];
    const bins = [color, other].map(value => mark('basket-' + value, value + ' basket', value, 'basket'));
    const sort: Task<'sorting'> = { kind: 'sorting', items, bins, destinations: { sample: bins[0]!.id, other: bins[1]!.id } };
    const find: Task<'objects'> = { kind: 'objects', count: 1, correctIds: ['sample'] };
    if (enabled.has('hidden-objects')) pool.push({
      exerciseType: 'hidden-objects', variantKey: 'paper-search-' + color, vocabularyTags, visual: scene(items),
      prompt: { instruction: 'Find the ' + color + ' piece of paper.' }, task: find,
    });
    // One board per unordered pair. Reversing item order does not add a candidate.
    if (index >= colors.indexOf(other)) continue;
    const pairTags = [tag(color), tag(other)];
    if (enabled.has('matching-pairs')) {
      const right = names([color, other]);
      pool.push({ exerciseType: 'matching-pairs', variantKey: 'paper-pair-' + color + '-' + other, vocabularyTags: pairTags,
        prompt: { instruction: 'Match each piece of paper with its color word.' },
        task: { kind: 'pairing', left: items, right, pairs: { sample: right[0]!.id, other: right[1]!.id } },
      });
    }
    if (enabled.has('sorting-game')) pool.push({
      exerciseType: 'sorting-game', variantKey: 'paper-baskets-' + color + '-' + other, vocabularyTags: pairTags,
      prompt: { instruction: 'Put the pieces of paper in the baskets with the same colors.' }, task: sort, classification: 'extension',
    });
    if (enabled.has('treasure-hunt')) pool.push({
      exerciseType: 'treasure-hunt', variantKey: 'paper-missions-' + color + '-' + other, vocabularyTags: pairTags,
      prompt: { instruction: 'Find a piece of paper, then tidy the studio.' }, classification: 'extension',
      task: { kind: 'sequence', steps: [{ id: 'find', instruction: 'Find the ' + color + ' paper.', challenge: { ...find, visual: scene(items) } },
        { id: 'sort', instruction: 'Sort the paper.', challenge: sort }] },
    });
  }
  if (enabled.has('coloring-game')) {
    for (const board of (config.paintBoards ?? []).slice(0, 20)) {
      const target = board.regions.at(-1);
      if (!target) continue;
      for (const color of colors) pool.push({
        exerciseType: 'coloring-game', variantKey: board.sceneId + '.' + color, vocabularyTags: [tag(color)],
        visual: { ...scene(board.regions), sceneId: board.sceneId }, prompt: { instruction: 'Paint the ' + target.label + ' ' + color + '.' },
        task: { kind: 'coloring', targetIds: [target.id], palette, colors: { [target.id]: color } },
      });
    }
  }
  return pool;
}
