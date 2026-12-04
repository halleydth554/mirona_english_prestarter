import type { Action } from '../domain/questions/interaction';
import type { Task, Visual } from '../domain/questions/schema';

const choose = (ids: readonly string[]): Action[] => ids.map(id => ({ type: 'choose', id }));
const tokens = (ids: readonly string[]): Action[] => ids.map(id => ({ type: 'token-add', id }));
const place = (pairs: readonly (readonly [string, string])[]): Action[] =>
  pairs.flatMap(([id, target]) => [{ type: 'pick', id }, { type: 'place', id: target }]);
const reverse = <T>(list: readonly T[], wrong: boolean) => wrong ? [...list].reverse() : list;

export function answerActions(task: Task, visual: Visual, wrong = false): Action[] {
  switch (task.kind) {
    case 'choice': return choose(wrong ? [task.options.find(option => !task.correctIds.includes(option.id))!.id] : task.correctIds);
    case 'text': {
      if (!task.letters) return [{ type: 'text', value: wrong ? 'z'.repeat(task.slots ?? 2) : task.accepted[0]! }];
      const available = [...task.letters];
      const wanted = [...task.accepted[0]!];
      if (wrong) wanted[0] = available.find(letter => letter.label !== wanted[0])!.label;
      return tokens(wanted.map(letter => available.splice(available.findIndex(item => item.label === letter), 1)[0]!.id));
    }
    case 'ordering': return tokens(reverse(task.orders[0]!, wrong));
    case 'pairing': return place(Object.keys(task.pairs).map((id, index) => [id, reverse(Object.values(task.pairs), wrong)[index]!]));
    case 'sorting': return place(Object.entries(task.destinations).map(([id, bin], index) =>
      [id, wrong && index === 0 ? task.bins.find(item => item.id !== bin)!.id : bin]));
    case 'counting': return [{ type: 'count', value: task.total + Number(wrong) }];
    case 'objects': return choose(task.correctIds.map((id, index) => wrong && index === 0 && visual.kind === 'scene'
      ? visual.items.find(item => !task.correctIds.includes(item.id))!.id : id));
    case 'coloring': return place(Object.entries(task.colors).map(([region, color], index) =>
      [wrong && index === 0 ? task.palette.find(item => item.id !== color)!.id : color, region]));
    case 'placement': {
      const pieces = [...task.pieces];
      const order = task.slots.map(slot => pieces.splice(pieces.findIndex(piece => piece.shape === slot.shape), 1)[0]!.id);
      if (wrong) {
        const other = task.slots.findIndex(slot => slot.shape !== task.slots[0]!.shape);
        [order[0], order[other]] = [order[other]!, order[0]!];
      }
      return place(task.slots.map((slot, index) => [order[index]!, slot.id]));
    }
    case 'sequence': throw new Error('Choose an active stage before preparing an answer.');
  }
}
