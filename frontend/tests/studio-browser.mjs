import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function studioBrowser({ dev, production, rpc, value, waitFor, go, see, viewport, click, choose, fill, image, bounds, enter, touch }) {
  const directory = resolve('docs/design-review/phase-6a');
  await mkdir(directory, { recursive: true });
  const review = dev + 'learning-lab.html#/review/little-artist-studio';
  const staff = dev + 'management-lab.html#/teacher/';
  const play = 'Let’s Play';
  const dialog = 'dialog[open]';
  const scroll = selector => value('document.querySelector(' + JSON.stringify(selector) + ').scrollIntoView({block:"start"})');
  const control = (name, scope = '.exercise-game') => scope + ' [data-control="' + name + '"]';
  const press = async (name, scope) => {
    const selector = JSON.stringify(control(name, scope));
    await waitFor('Boolean(document.querySelector(' + selector + '))', name);
    await value('document.querySelector(' + selector + ').dispatchEvent(new MouseEvent("click",{bubbles:true}))');
  };
  const activeGame = '.journey .exercise-game';
  const ready = () => waitFor('Boolean(document.querySelector(".journey .exercise-game[data-phase=ready]"))', 'scored studio ready');

  await viewport(1440, 1000);
  await go(review, 'Little Artist Studio');
  await see('10 activities · Start');
  await image('studio-home-1440', directory);
  await viewport(390, 950, true);
  await bounds(390);
  await image('studio-home-390', directory);
  await click('Explore Colors');
  await see('Sentence Patterns');
  await bounds(390);
  await image('studio-explore-390', directory);
  await viewport(1440, 1000);
  for (const color of ['red', 'green', 'blue', 'yellow', 'purple']) {
    await click(color, '.studio-color-tabs button');
    await waitFor('document.querySelector(".studio-large-swatch")?.ariaLabel===' + JSON.stringify(color), color + ' shown');
    await image('color-' + color + '-1440', directory);
  }
  await scroll('#studio-patterns');
  await image('sentence-patterns-1440', directory);
  await value(`window.studioSpeech = { transcript: [], cancelled: 0 };
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text=text; } };
    Object.defineProperties(speechSynthesis, {
      getVoices:{configurable:true,value:()=>[{name:"Microsoft Zira - English (United States)",voiceURI:"zira",lang:"en-US",localService:true}]},
      speak:{configurable:true,value:utterance=>{ studioSpeech.transcript.push([utterance.text,utterance.rate]); studioSpeech.current=utterance; }},
      cancel:{configurable:true,value:()=>{ studioSpeech.cancelled++; studioSpeech.current=undefined; }},
    });
    speechSynthesis.dispatchEvent(new Event("voiceschanged"));`);
  await click('Play All');
  await waitFor('studioSpeech.transcript.at(-1)?.[0]==="red"', 'red starts sequence');
  assert.equal(await value('document.querySelector(".studio-large-swatch").ariaLabel'), 'red');
  await value('studioSpeech.current.onend()');
  assert.equal(await value('studioSpeech.transcript.length'), 1);
  await waitFor('studioSpeech.transcript.at(-1)?.[0]==="green"', 'green after previous audio');
  await click('Stop');

  await go(dev + 'learning-lab.html#/profile', 'Learning profiles');
  if (!await value('Boolean(sessionStorage.getItem("mirona-v2:active-profile"))')) {
    await fill('#new-name', 'Studio Listening Test');
    await click('Create profile');
    await see('Profile created.');
  }
  await go(review, 'Little Artist Studio');
  await click('Listen and Choose10 activities · Start', '.studio-challenges button');
  await see('How to Play');
  await click(play, dialog + ' button');
  await ready();
  const localListening = `Promise.all([import('/services/practice-storage.ts'),import('/content/little-artist-studio.ts')]).then(async ([repo,studio]) =>
    (await repo.practiceStorage(studio.studioLocalPracticeContext,'lab').list('studio-review.' +
      sessionStorage.getItem('mirona-v2:active-profile'))).items.find(row=>row.session.header.assignment?.challengeId === 'listening')?.session)`;
  const listening = await value(localListening);
  assert.equal(listening.header.questions.length, 10);
  for (const [index, q] of listening.header.questions.entries()) {
    await see('Activity ' + (index + 1) + ' of 10');
    assert.ok(await value('!document.querySelector(".exercise-stimulus, .choice-board")'));
    await click('Play audio');
    await waitFor('Boolean(studioSpeech.current)', 'browser voice plays question');
    await value('studioSpeech.current.onend()');
    await press('choose-' + q.task.correctIds[0], activeGame);
    await click('Check answer');
    await click(index === 9 ? 'See my results' : 'Next activity');
  }
  await see('10 of 10 activities solved');
  assert.equal((await value(localListening)).rounds.filter(round => round.outcome === 'solved').length, 10);
  await image('listening-results-1440', directory);

  for (const width of [320, 390, 768, 1440]) {
    await viewport(width, 950, width <= 390);
    await go(review + '?view=game&exercise=coloring-game', 'Magic Paintbrush');
    await bounds(width);
    await waitFor('Array.from(document.querySelectorAll("dialog[open] button")).some(b=>b.innerText==="Let’s Play" && b.getBoundingClientRect().bottom<=innerHeight)', 'visible studio tutorial action');
    if (width === 390 || width === 1440) await image('paint-tutorial-' + width, directory);
    await click(play);
    await waitFor('Boolean(document.querySelector(".studio-canvas [data-active=true]"))', 'painting appears');
    await bounds(width);
    if (width === 390 || width === 1440) {
      await scroll('.studio-paint-board');
      await image('paint-before-' + width, directory);
    }
    if (width === 390) {
      await touch(control('pick-yellow'));
      await touch(control('place-top'));
      await waitFor('document.querySelector(".studio-canvas [data-control=place-top]")?.dataset.painted==="true"', 'mobile paint by touch');
      await rpc('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await waitFor('document.querySelector(".exercise-game")?.dataset.motion==="static"', 'reduced motion in studio');
      await rpc('Emulation.setEmulatedMedia', { features: [] });
    }
    if (width === 1440) {
      await press('pick-yellow');
      await enter(control('place-top'));
      await press('pick-purple');
      await press('place-bottom');
      await waitFor('document.querySelectorAll(".studio-canvas [data-painted=true]").length===2', 'both kite regions colored');
      await click('Check answer');
      await see('Activity complete.');
      await image('paint-after-1440', directory);
    }
    await go(review + '?view=explore', 'Explore Colors');
  }
  for (const [type, screen] of [['sorting-game', 'color-baskets'], ['hidden-objects', 'color-detective'],
    ['look-and-choose', 'look-and-choose'], ['listen-and-choose', 'listen-and-choose'], ['matching-pairs', 'paint-pairs'],
    ['memory-cards', 'color-memory'], ['treasure-hunt', 'gallery-adventure']]) {
    await go(review + '?view=game&exercise=' + type, 'How to Play');
    if (['sorting-game', 'hidden-objects', 'listen-and-choose'].includes(type)) await image(screen + '-tutorial-1440', directory);
    await click(play);
    if (type === 'listen-and-choose') {
      assert.equal(await value('Boolean(document.querySelector(".exercise-stimulus, .exercise-stage"))'), false);
      await choose('.exercise-audio select', 'slow');
      await click('Play audio');
      await waitFor('studioSpeech.transcript.at(-1)?.[0]==="red"', 'listening cue emitted');
      assert.deepEqual(await value('studioSpeech.transcript.at(-1)'), ['red', .75]);
      await value('studioSpeech.current.onend()');
      await waitFor('Boolean(document.querySelector(".choice-board .educational-mark"))', 'paint choices unlocked');
      assert.equal(await value('document.querySelector(".choice-board").innerText.trim()'), '');
    }
    await scroll('.exercise-game');
    await image(screen + '-1440', directory);
    if (type === 'sorting-game' || type === 'hidden-objects' || type === 'treasure-hunt') {
      const example = await value('import("/content/little-artist-studio.ts").then(m=>m.studioQuestions.find(q=>q.exerciseType===' + JSON.stringify(type) + '))');
      const tasks = type === 'treasure-hunt' ? example.task.steps.map(step => step.challenge) : [example.task];
      for (const [i, task] of tasks.entries()) {
        if (task.kind === 'objects') for (const id of task.correctIds) await press('choose-' + id);
        if (task.kind === 'sorting') for (const [id, bin] of Object.entries(task.destinations)) {
          await press('pick-' + id); await press('place-' + bin);
        }
        if (task.kind === 'coloring') for (const id of task.targetIds) {
          await press('pick-' + task.colors[id]); await press('place-' + id);
        }
        await click(type === 'treasure-hunt' ? 'Check clue' : 'Check answer');
        if (i < tasks.length - 1) await click('Next clue');
      }
      await see('Activity complete.');
      if (type === 'treasure-hunt') await image('gallery-adventure-finished-1440', directory);
    }
  }
  await go(staff + 'assignment-builder', 'Assignment Builder');
  await choose('select[name=assignment-scope]', 'lesson:little-artist-studio');
  await click('Use Little Artist Studio starter template');
  await see('listen-and-choose needs 10 unique questions; 0 available.');
  await image('assignment-builder-1440', directory);
  await click('Remove', 'fieldset.assignment-challenge:last-of-type button');
  await fill('input[name=challenge-count-0]', '1');
  await click('Assignment options', 'summary');
  await fill('input[maxlength="100"]', 'Studio E2E');
  await click('Publish assignment');
  await see('Assignment published in preview.');
  await go(staff + 'assignment-student', 'Assignment Lab');
  await see('Studio E2E');
  const option = await value(`Array.from(document.querySelectorAll('select[name=lab-assignment] option')).find(o=>o.textContent.includes('Studio E2E'))?.value`);
  if (option) await choose('select[name=lab-assignment]', option);
  await see('Little Artist Studio · Phase 6A review');
  await click('Explore & Learn');
  await see('Sentence Patterns');
  await click('Challenge 1');
  await see('Magic Paintbrush');
  const sessions = `Promise.all([import('/services/practice-storage.ts'),import('/features/management/assignment-data.ts')]).then(async ([repo,data]) =>
    (await repo.practiceStorage(data.originalAssignmentBank().context,'lab').list('assignment-lab.learner-01')).items
      .filter(row=>row.session.header.lessonId==='little-artist-studio').map(row=>row.session))`;
  assert.equal((await value(sessions)).length, 0);
  await click('Try It', dialog + ' button');
  await press('pick-teaching-blue', '.tutorial-sample');
  await enter(control('place-practice-moon', '.tutorial-sample'));
  await click('Check answer', '.tutorial-sample button');
  await see('Nice work! Ready to play?');
  await image('interactive-sample-1440', directory);
  assert.equal((await value(sessions)).length, 0);
  await click(play, dialog + ' button');
  await ready();
  const [first] = await value(sessions);
  const q = first.header.questions[0];
  const firstTarget = q.task.targetIds[0], firstColor = q.task.colors[firstTarget];
  await press('pick-' + firstColor, activeGame);
  await press('place-' + firstTarget, activeGame);
  await click('How to Play', '.journey-actions button');
  await see('Close Help');
  await image('in-game-help-1440', directory);
  await click('Close Help', dialog + ' button');
  const painted = 'document.querySelector(' + JSON.stringify(control('place-' + firstTarget, activeGame)) + ')?.dataset.painted==="true"';
  const selected = 'document.querySelector(' + JSON.stringify(control('pick-' + firstColor, activeGame)) + ')?.ariaPressed==="true"';
  await waitFor(painted + ' && ' + selected, 'paint and brush survive Help');
  await waitFor('(' + sessions + ').then(rows=>rows[0]?.rounds[0].snapshot?.draft?.mapping[' + JSON.stringify(firstTarget) + ']===' +
    JSON.stringify(firstColor) + ')', 'paint snapshot persisted');
  await rpc('Page.reload');
  await waitFor('document.readyState==="complete" && performance.getEntriesByType("navigation")[0]?.type==="reload"', 'reload studio');
  await see('Studio E2E');
  if (option) await choose('select[name=lab-assignment]', option);
  await click('Challenge 1');
  await waitFor(painted + ' && ' + selected, 'paint and brush survive reload');
  assert.equal((await value(sessions))[0].header.id, first.header.id);
  assert.equal(await value('Boolean(document.querySelector("dialog[open]"))'), false);
  for (const id of q.task.targetIds.slice(1)) {
    await press('pick-' + q.task.colors[id], activeGame);
    await press('place-' + id, activeGame);
  }
  await click('Check answer');
  await click('See my results');
  await see('My Art Gallery');
  await see('1 of 1 activities solved');
  await image('results-1440', directory);
  await scroll('.collection-shelf');
  await image('my-art-gallery-1440', directory);
  await viewport(390, 950, true);
  await bounds(390);
  await scroll('.journey-results');
  await image('results-390', directory);
  await click('Play again');
  await see('Try It Again');
  await click(play, dialog + ' button');
  await ready();
  const [retake, previous] = await value(sessions);
  assert.notEqual(retake.header.seed, first.header.seed);
  assert.equal(previous.header.id, first.header.id);
  assert.equal(previous.rounds[0].attempts.length, 1);
  await viewport(1440, 1000);
  await go(staff + 'assignment-results', 'Assignment Results');
  if (option) await choose('select[name=report-assignment]', option);
  await see('100%');
  await click('Demo learner 01', 'tbody button');
  await see('Attempt history');
  await image('assignment-results-1440', directory);
  await go(production + '#/review/little-artist-studio', 'This trail isn’t available');
  console.log('PASS Little Artist Studio: five colors, four widths, canonical paint, multiple regions, audio, Help, reload, retake, gallery and teacher report.');
}
