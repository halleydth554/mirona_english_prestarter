import type { Label, Question, Task, TextRule } from './schema';

export const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export const sorted = (values: Iterable<string>) => [...values].sort(compare);
export const normalizeLabel = (value: string) => value.normalize('NFC').trim().replace(/\s+/gu, ' ');

export function normalizeAnswer(value: string, rule: TextRule): string {
  if (rule === 'exact') return value.normalize('NFC').trim();
  const normalized = normalizeLabel(value).toLowerCase();
  return rule === 'sentence' ? normalized.replace(/[.!?]+$/u, '').trimEnd() : normalized;
}

export const labelFor = (items: readonly Label[], id: string) => normalizeLabel(items.find(item => item.id === id)?.label ?? '');

function signature(task: Task, question: Pick<Question, 'visual'>): unknown {
  const scene = question.visual.kind === 'scene' ? question.visual.items : [];
  switch (task.kind) {
    case 'choice': return sorted(task.correctIds.map(id => labelFor(task.options, id)));
    case 'text': return [task.rule, sorted(task.accepted.map(value => normalizeAnswer(value, task.rule)))];
    case 'pairing': return sorted(Object.entries(task.pairs).map(([a, b]) => JSON.stringify([labelFor(task.left, a), labelFor(task.right, b)])));
    case 'ordering': return sorted(new Set(task.orders.map(order => JSON.stringify(order.map(id => labelFor(task.tokens, id))))));
    case 'sorting': return sorted(Object.entries(task.destinations).map(([a, b]) => JSON.stringify([labelFor(task.items, a), labelFor(task.bins, b)])));
    case 'counting': return [task.target, task.total];
    case 'coloring': return sorted(Object.entries(task.colors).map(([id, color]) => JSON.stringify([labelFor(scene, id), labelFor(task.palette, color)])));
    case 'objects': return sorted(task.correctIds.map(id => labelFor(scene, id)));
    case 'placement': return sorted(task.slots.map(slot => slot.shape));
    case 'sequence': return task.steps.map(step => [normalizeLabel(step.instruction), step.challenge
      ? 'visual' in step.challenge && step.challenge.kind !== 'counting'
        ? [signature(step.challenge, step.challenge), sceneStimulus(step.challenge.visual)]
        : signature(step.challenge, { visual: 'visual' in step.challenge ? step.challenge.visual : { kind: 'none' } })
      : sorted(step.correctIds.map(id => labelFor(step.options, id)))]);
  }
}

function sceneStimulus(visual: Extract<Question['visual'], { kind: 'scene' }>) {
  const parts = sorted(visual.items.map(item => item.paint
    ? JSON.stringify([normalizeLabel(item.label), item.paint.color, item.paint.mark, ...(item.paint.secondary ? [item.paint.secondary] : [])])
    : normalizeLabel(item.label)));
  return visual.sceneId ? [visual.sceneId, parts] : parts;
}

// No candidate order, labels for distractors or ephemeral presentation IDs enter this key.
export function contentKey(question: Pick<Question, 'prompt' | 'visual' | 'audio' | 'task'>): string {
  const { prompt, visual, audio, task } = question;
  const stimulus = visual.kind === 'asset' ? visual.assetId : visual.kind === 'scene' && task.kind !== 'counting'
    ? sceneStimulus(visual) : null;
  return JSON.stringify([task.kind, normalizeLabel(prompt.instruction), normalizeLabel(prompt.text ?? ''),
    stimulus, audio?.id ?? null, signature(task, question)]);
}

export function stableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  return hash >>> 0;
}

export function seeded(seed: string) {
  let state = stableHash(seed) || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

export function shuffle<T>(values: readonly T[], random: () => number): T[] {
  const output = [...values];
  for (let index = output.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [output[index], output[other]] = [output[other]!, output[index]!];
  }
  return output;
}
