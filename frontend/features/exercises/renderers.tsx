import { seeded, shuffle } from '../../domain/questions/keys';
import type { ExerciseType, Task, Visual } from '../../domain/questions/schema';
import type { Action, ExerciseState } from '../../domain/questions/interaction';
import { colorOf, LabelArt, Shape, shapePath, Tile, TokenBoard } from './primitives';
import { learningColors } from '../../domain/questions/colors';
import type { Label } from '../../domain/questions/schema';
import type { PaintingScene } from '../../content/studio-scenes';

export interface RendererInput {
  task: Task; visual: Visual; state: ExerciseState; send: (action: Action) => void; seed: string; kind: ExerciseType;
  objects?: Readonly<Record<string, string>>;
  leadPiece?: { src: string; alt: string };
  countRange?: readonly [number, number];
  paintings?: Readonly<Record<string, PaintingScene>>;
}
export const rendererVariants = {
  'balloon-pop': 'balloons', 'read-and-find': 'reading', 'find-the-mistake': 'proofread',
  'yes-or-no': 'binary', 'odd-one-out': 'odd-one', 'sentence-builder': 'sentence',
  'unscramble-words': 'spelling', 'alphabet-ordering': 'alphabet', 'number-ordering': 'numbers',
  'memory-cards': 'memory', 'listen-and-do': 'instruction-scene', 'hidden-objects': 'hidden-scene',
} as const satisfies Partial<Record<ExerciseType, string>>;
const variant = (type: ExerciseType) => (rendererVariants as Partial<Record<ExerciseType, string>>)[type] ?? type;
const order = <T extends { id: string }>(items: readonly T[], seed: string, role: string) =>
  shuffle([...items].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0), seeded(seed + ':' + role));

function Choice({ task, state, send, seed, kind }: RendererInput & { task: Task<'choice'> }) {
  return <ChoiceOptions options={kind === 'find-the-mistake' ? task.options : order(task.options, seed, 'choices')}
    kind={kind} selected={state.draft.selected} completed={state.phase === 'completed'} choose={id => send({ type: 'choose', id })} />;
}

export function ChoiceOptions({ options, kind, selected, completed, choose }: {
  options: readonly Label[]; kind: ExerciseType; selected: readonly string[]; completed?: boolean; choose: (id: string) => void;
}) {
  const proofread = kind === 'find-the-mistake';
  return <div role="group" aria-label={proofread ? 'Find the word or segment to fix' : 'Answer options'}
    className={'choice-board ' + variant(kind)}>
    {options.map((option, index) => <Tile key={option.id}
      label={option.paint ? 'Color option ' + (index + 1) : option.label}
      className={completed && selected.includes(option.id) ? 'answer-pop' : ''}
      test={'choose-' + option.id} selected={selected.includes(option.id)}
      click={() => choose(option.id)}>{proofread ? <span className="proofread-token">{option.label}</span> : <LabelArt item={option} />}</Tile>)}
  </div>;
}

function Tokens({ task, state, send, seed, kind, leadPiece }: RendererInput & { task: Task<'ordering' | 'text'> }) {
  const items = task.kind === 'ordering' ? task.tokens : task.letters;
  if (!items) {
    const slots = kind === 'missing-letters' ? task.kind === 'text' ? task.slots ?? 1 : 1 : undefined;
    return <label className="text-answer">Your answer
      {slots && <span className="letter-count" aria-live="polite">{state.draft.text.length} / {slots} letters</span>}
      <input type="text" data-control="text" autoComplete="off" autoCapitalize="off" spellCheck={false}
        value={state.draft.text} maxLength={task.kind === 'text' ? task.slots ?? 512 : 512}
        inputMode={leadPiece && kind === 'fill-in-the-blank' ? 'numeric' : undefined}
        onChange={event => send({ type: 'text', value: event.target.value })} /></label>;
  }
  return <TokenBoard items={items} order={order(items, seed, 'tokens').map(item => item.id)} selected={state.draft.tokens}
    add={id => send({ type: 'token-add', id })} remove={id => send({ type: 'token-remove', id })}
    move={(id, direction) => send({ type: 'token-move', id, direction })} mode={variant(kind)}
    leadPiece={task.kind === 'ordering' ? leadPiece : undefined}
    slots={task.kind === 'text' ? task.slots ?? 1 : task.tokens.length} />;
}

function Memory({ task, state, send, seed }: RendererInput & { task: Task<'pairing'> }) {
  const cards = order([
    ...task.left.map(item => ({ ...item, id: 'left:' + item.id, side: 'left' as const, cardId: item.id })),
    ...task.right.map(item => ({ ...item, id: 'right:' + item.id, side: 'right' as const, cardId: item.id })),
  ], seed, 'cards');
  return <div className="memory-board" role="group" aria-label="Memory cards">{cards.map((card, index) => {
    const matched = state.matched.includes(card.id);
    const revealed = matched || state.open.some(open => open.side === card.side && open.id === card.cardId);
    return <button type="button" className="exercise-tile memory-card" data-flipped={revealed}
      data-matched={matched} aria-label={revealed ? (matched ? 'Matched ' : 'Revealed ') + card.label : 'Card ' + (index + 1)}
      aria-disabled={matched || state.open.length > 1} data-control={'flip-' + card.id}
      key={card.id} onClick={() => send({ type: 'flip', card: { side: card.side, id: card.cardId } })}>
      {revealed ? <LabelArt item={card} /> : <span aria-hidden="true" className="card-mark" />}
    </button>;
  })}</div>;
}

function Place({ task, state, send, seed }: RendererInput & { task: Task<'pairing' | 'sorting' | 'placement'> }) {
  const source = task.kind === 'pairing' ? task.left : task.kind === 'sorting' ? task.items : task.pieces;
  const targets = task.kind === 'pairing' ? order(task.right, seed, 'right') : task.kind === 'sorting' ? task.bins : task.slots;
  const { anchor, mapping } = state.draft;
  const label = (id: string, list: typeof source) => list.find(item => item.id === id)?.label;
  const visual = (item: Label) => item.paint ? <LabelArt item={item} /> : item.label;
  const sourceOrder = order(source, seed, 'sources');
  return <div className={'placement-board ' + task.kind}>
    <div className="placement-tray" role="group" aria-label={task.kind === 'placement' ? 'Shape pieces' : 'Items to place'}>
      {sourceOrder.map(item => <Tile key={item.id} label={item.label} test={'pick-' + item.id} selected={anchor === item.id}
        click={() => send({ type: 'pick', id: item.id })}>{task.kind === 'placement' &&
          <Shape name={task.pieces.find(piece => piece.id === item.id)?.shape ?? ''} />}{visual(item)}
        {task.kind !== 'placement' && mapping[item.id] && <small> → {label(mapping[item.id]!, targets)}</small>}</Tile>)}
    </div>
    <div className="placement-targets" role="group" aria-label="Place targets">
      {targets.map(target => {
        const placed = task.kind === 'placement' ? (mapping[target.id] ? [mapping[target.id]!] : []) :
          Object.entries(mapping).filter(([, value]) => value === target.id).map(([key]) => key);
        return <div className="placement-slot" key={target.id}>
          <Tile label={target.label} test={'place-' + target.id} className="drop-zone" click={() => send({ type: 'place', id: target.id })}>
            {task.kind === 'placement' && <Shape outline={!placed.length} name={placed.length
              ? task.pieces.find(piece => piece.id === placed[0])?.shape ?? '' : task.slots.find(slot => slot.id === target.id)?.shape ?? ''} />}
            <span>{visual(target)}</span><small>{placed.map(id => label(id, source)).join(', ') || 'Empty'}</small>
          </Tile>
          {placed.map(id => <button type="button" key={id} className="return-piece"
            onClick={() => send({ type: 'clear', id: task.kind === 'placement' ? target.id : id })}>Return {label(id, source)}</button>)}
        </div>;
      })}
    </div>
  </div>;
}

function Scene({ visual, state, send, task, kind, objects, countRange, seed }: RendererInput & { task: Task<'counting' | 'objects'> }) {
  if (visual.kind !== 'scene') return null;
  const groups = visual.groups ?? [{ label: task.kind === 'counting' ? 'Countable objects' : 'Scene objects', itemIds: visual.items.map(item => item.id) }];
  const tickets = task.kind === 'counting' && countRange ? (() => {
    const [minimum, maximum] = countRange;
    const distractors = Array.from({ length: maximum - minimum + 1 }, (_, i) => minimum + i)
      .filter(n => n !== task.total).sort((a, b) => Math.abs(a - task.total) - Math.abs(b - task.total)).slice(0, 6);
    return shuffle([task.total, ...shuffle(distractors, seeded(seed + ':count-distractors')).slice(0, 3)], seeded(seed + ':count-tickets'));
  })() : undefined;
  return <div className={'scene-board ' + variant(kind)}>
    <div className="scene-groups">
      {groups.map((group, index) => <div key={index} className="scene-group" role="group" aria-label={group.label}>
        {visual.groups && <strong>{group.label}</strong>}<div className="scene-objects">
          {(task.kind === 'objects' && visual.items.some(item => item.paint)
            ? shuffle(group.itemIds, seeded(seed + ':scene:' + index)) : group.itemIds).map(id => {
            const item = visual.items.find(object => object.id === id)!;
            return <Tile key={id} label={item.label + ' ' + (visual.items.indexOf(item) + 1)} test={'choose-' + id}
              className="scene-object" selected={state.draft.selected.includes(id)} click={() => send({ type: 'choose', id })}>
              {item.paint ? <LabelArt item={item} /> : objects?.[item.label] ? <img src={objects[item.label]} alt="" /> : <Shape name={item.label} />}
              <span>{item.label}</span>
            </Tile>;
          })}
        </div>
      </div>)}
    </div>
    {tickets && <div className="count-tickets" role="group" aria-label="Number tickets">
      {tickets.map(n => <Tile key={n} label={String(n)} test={'count-' + n} selected={state.draft.count === n}
        click={() => send({ type: 'count', value: n })} />)}
    </div>}
    {task.kind === 'counting' && <div className="count-controls">
      {!tickets && <button aria-label="Count one less" type="button" onClick={() => send({ type: 'count', value: (state.draft.count ?? 0) - 1 })}>−</button>}
      <label>Count<input data-control="count" type="number" min="0" max={countRange?.[1] ?? 256} value={state.draft.count ?? ''}
        onChange={event => send({ type: 'count', value: Number(event.target.value) })} /></label>
      {!tickets && <button aria-label="Count one more" type="button" onClick={() => send({ type: 'count', value: (state.draft.count ?? 0) + 1 })}>+</button>}
    </div>}
  </div>;
}

function Paint({ task, state, visual, send, paintings }: RendererInput & { task: Task<'coloring'> }) {
  if (visual.kind !== 'scene') return null;
  const targets = visual.items.filter(item => task.targetIds.includes(item.id));
  const scene = visual.sceneId && paintings?.[visual.sceneId];
  const pickColor = (id: string) => task.palette.find(entry => entry.id === id);
  const fill = (color: Label | undefined) => color?.paint ? learningColors[color.paint.color] : color ? colorOf(color.label) : '#fffaf0';
  return <div className={scene ? 'paint-board studio-paint-board' : 'paint-board'}>
    {scene ? <div className="studio-canvas">
      <svg viewBox="0 0 160 125" aria-label={scene.title} stroke="#443543" strokeWidth="2.5" strokeLinejoin="round">
        {scene.regions.map(region => {
          const active = task.targetIds.includes(region.id);
          const color = pickColor(state.draft.mapping[region.id] ?? '');
          const paint = () => send({ type: 'place', id: region.id });
          return <path key={region.id} d={region.path} fillRule="evenodd" fill={fill(color)}
            role={active ? 'button' : undefined} tabIndex={active ? 0 : undefined}
            aria-label={active ? 'Paint ' + region.label : undefined} data-active={active} data-painted={Boolean(color)}
            data-control={active ? 'place-' + region.id : undefined} onClick={active ? paint : undefined}
            onKeyDown={active ? event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); paint(); } } : undefined} />;
        })}
        {scene.lines && <path pointerEvents="none" d={scene.lines} fill="none" aria-hidden="true" />}
      </svg>
      <div className="studio-region-actions" role="group" aria-label="Paintable regions">
        {targets.map(item => <div key={item.id}>
          <button type="button" onClick={() => send({ type: 'place', id: item.id })}>Paint {item.label}</button>
          {state.draft.mapping[item.id] && <button type="button" onClick={() => send({ type: 'clear', id: item.id })}>Clear {item.label}</button>}
        </div>)}
        {scene.editControls && <div>
          <button type="button" disabled={!state.draft.paintHistory?.length} onClick={() => send({ type: 'undo-paint' })}>Undo paint</button>
          <button type="button" disabled={!Object.keys(state.draft.mapping).length} onClick={() => send({ type: 'clear-paint' })}>Clear painting</button>
        </div>}
      </div>
    </div> : <div className="paint-canvas">
      {targets.map((item, index) => {
        const color = task.palette.find(entry => entry.id === state.draft.mapping[item.id]);
        const name = 'Paint ' + item.label + ' ' + (index + 1);
        const apply = () => send({ type: 'place', id: item.id });
        return <div key={item.id} className="svg-region">
          <svg viewBox="0 0 64 64" aria-label={name}>
            <g role="button" tabIndex={0} aria-label={name} data-control={'place-' + item.id} data-painted={Boolean(color)}
              fill={color ? colorOf(color.label) : '#fff9e7'} stroke="#30483c" strokeWidth="3" strokeLinejoin="round"
              onClick={apply} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); apply(); } }}>
              {shapePath(item.label)}
            </g>
          </svg><small>{color ? color.label : 'Unpainted'}</small>
        </div>;
      })}
    </div>}
    <div className="paint-palette" role="group" aria-label="Paint palette">
      {task.palette.map(color => <Tile key={color.id} label={color.label} test={'pick-' + color.id}
        selected={state.draft.anchor === color.id} click={() => send({ type: 'pick', id: color.id })}>
        <span className="swatch" style={{ background: fill(color) }} aria-hidden="true" />{color.label}
      </Tile>)}
    </div>
  </div>;
}

export function RenderExercise(props: RendererInput) {
  const { task } = props;
  switch (task.kind) {
    case 'choice': return <Choice {...props} task={task} />;
    case 'text': case 'ordering': return <Tokens {...props} task={task} />;
    case 'pairing': return props.kind === 'memory-cards' ? <Memory {...props} task={task} /> : <Place {...props} task={task} />;
    case 'sorting': case 'placement': return <Place {...props} task={task} />;
    case 'objects': case 'counting': return <Scene {...props} task={task} />;
    case 'coloring': return <Paint {...props} task={task} />;
    case 'sequence': return null; // The host presents a single existing renderer for the active stage.
  }
}

export type AssetResolver = (assetId: string) => string | undefined;
export function ExerciseVisual({ question, resolveAsset, onError, objects }: {
  question: { visual: Visual; task: { kind: Task['kind'] } }; resolveAsset: AssetResolver; onError: () => void; objects?: Readonly<Record<string, string>>;
}) {
  const { visual, task } = question;
  if (visual.kind === 'asset') {
    const url = resolveAsset(visual.assetId);
    return url ? <img className="exercise-visual" src={url} alt={visual.alt} onError={onError} /> : null;
  }
  if (visual.kind !== 'scene' || task.kind === 'counting' || task.kind === 'objects' || task.kind === 'coloring' || task.kind === 'sequence') return null;
  const groups = visual.groups ?? [{ label: 'Objects', itemIds: visual.items.map(item => item.id) }];
  const items = new Map(visual.items.map(item => [item.id, item.label]));
  return <div className="scene-groups exercise-static-scene">
    {groups.map(group => <div className="scene-group" key={group.label} role="group" aria-label={group.label}>
      <strong>{group.label}</strong>
      <ul className="scene-objects">{group.itemIds.map(id => {
        const label = items.get(id) ?? '';
        const item = visual.items.find(row => row.id === id);
        return <li key={id}>{item?.paint ? <LabelArt item={item} /> : objects?.[label] ? <img src={objects[label]} alt={label} onError={onError} /> :
          <span role="img" aria-label={label}><Shape name={label} /></span>}</li>;
      })}</ul>
    </div>)}
  </div>;
}
