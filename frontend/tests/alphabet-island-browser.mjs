import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';

export async function alphabetIslandBrowser({ dev, production, rpc, value, waitFor, go, see, viewport, click, choose, touch, image, bounds }) {
  const directory = resolve('docs/design-review/phase-4');
  await mkdir(directory, { recursive: true });
  const review = dev + 'learning-lab.html#/review/alphabet-island';
  const explore = review + '?view=explore';
  await viewport(1440, 1010);
  await go(review, 'Follow the island trail from A to Z.');
  await bounds(1440);
  await image('alphabet-island-1440', directory);
  await go(explore, 'Explore A–Z');
  assert.equal(await value('document.querySelectorAll(".letter-choice").length'), 26);
  await waitFor('document.querySelector(".explore-vocabulary")?.naturalWidth > 0', 'apple artwork');
  await image('explore-a-1440', directory);
  await click('Z');
  await see('Z z');
  await waitFor('document.querySelector(".explore-vocabulary")?.alt === "zoo" && document.querySelector(".explore-vocabulary")?.naturalWidth > 0', 'zoo artwork');
  await image('explore-z-1440', directory);
  for (const width of [320, 390, 768, 1440]) {
    await viewport(width, 950, width <= 390);
    await go(review, 'Practice challenges');
    await bounds(width);
    if (width === 390) await image('alphabet-island-390', directory);
    await go(explore, 'Explore A–Z');
    await bounds(width);
    if (width === 390) {
      await touch('.letter-choice:nth-child(24)');
      await see('Fox ends with X.');
      await waitFor('document.querySelector(".explore-vocabulary")?.alt === "fox" && document.querySelector(".explore-vocabulary")?.naturalWidth > 0', 'fox artwork');
      await value('document.querySelector(".alphabet-stage").scrollIntoView({block:"start"})');
      await image('explore-x-390', directory);
    } else if (width === 1440) {
      await click('I');
      await see('I i');
      await waitFor('document.querySelector(".explore-vocabulary")?.alt === "insect" && document.querySelector(".explore-vocabulary")?.naturalWidth > 0', 'insect artwork');
      await image('explore-i-1440', directory);
    }
  }

  await value(`(() => {
    const voice = {name:'Microsoft Zira - English (United States)', lang:'en-US', voiceURI:'windows-zira', localService:true};
    const test = window.islandSpeech = {voices:[], spoken:[], current:undefined, cancels:0};
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    Object.defineProperties(speechSynthesis, {
      getVoices:{configurable:true,value:()=>test.voices},
      speak:{configurable:true,value:u=>{ test.current=u; test.spoken.push([u.text,u.rate]); }},
      cancel:{configurable:true,value:()=>{ test.current=undefined; test.cancels++; }},
    });
    speechSynthesis.dispatchEvent(new Event('voiceschanged'));
    window.islandVoice = voice;
  })()`);
  await see('Audio unavailable. Follow the words on screen.');
  await value('islandSpeech.voices=[islandVoice];speechSynthesis.dispatchEvent(new Event("voiceschanged"))');
  await click('A');
  await click('Listen to letter name');
  assert.deepEqual(await value('islandSpeech.spoken.at(-1)'), ['A', .9]);
  await value('islandSpeech.current.onend()');
  await choose('.island-review select', 'slow');
  await click('Listen to the word');
  assert.deepEqual(await value('islandSpeech.spoken.at(-1)'), ['apple', .75]);
  await value('islandSpeech.current.onend()');
  for (const [question, answer] of [['What letter is it?', "It's letter A."],
    ['How do you spell your name?', 'C, H, E, R, R, Y.']]) {
    await click(question);
    await click('Listen to the question');
    assert.deepEqual(await value('islandSpeech.spoken.at(-1)'), [question, .75]);
    await value('islandSpeech.current.onend()');
    await click('Listen to the answer');
    assert.deepEqual(await value('islandSpeech.spoken.at(-1)'), [answer, .75]);
    await value('islandSpeech.current.onend()');
  }
  await click('Play all letter names');
  const start = await value('islandSpeech.spoken.length');
  await value('islandSpeech.current.onend()');
  assert.equal(await value('islandSpeech.spoken.length'), start);
  await waitFor('islandSpeech.spoken.at(-1)[0] === "B"', 'next letter after 800ms gap');
  await click('Back to Alphabet Island');
  await waitFor('!islandSpeech.current && islandSpeech.cancels > 0', 'stopped speaking after leaving Explore');

  const staff = dev + 'management-lab.html#';
  await go(staff + '/teacher/assignment-builder', 'Assignment Builder');
  await choose('select[name=assignment-scope]', 'lesson:alphabet-island');
  await click('Use Alphabet Island A–Z review template');
  assert.deepEqual(await value('[...document.querySelectorAll("input[name^=challenge-count]")].map(node=>node.valueAsNumber)'), [10, 5, 10]);
  await image('teacher-alphabet-template-1440', directory);
  await click('Add challenge');
  await choose('select[name=challenge-exercise-3]', 'alphabet-ordering');
  await click('Add challenge');
  await choose('select[name=challenge-exercise-4]', 'treasure-hunt');
  await click('Publish assignment');
  await see('Assignment published in preview.');
  await go(staff + '/teacher/assignment-student', 'Alphabet Island · Phase 4 review');
  await click('Explore & Learn');
  await see('Explore A–Z');
  assert.equal(await value('document.querySelectorAll(".letter-choice").length'), 26);
  await click('Z');
  await see('Z z');
  await waitFor('document.querySelector(".explore-vocabulary")?.naturalWidth > 0', 'full assigned lesson artwork');

  const { outputFiles } = await build({ entryPoints: ['frontend/tests/exercise-cases.ts'], bundle: true, format: 'esm', platform: 'node', write: false });
  const { answerActions } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
  const session = `Promise.all([import('/services/practice-storage.ts'),import('/features/management/assignment-data.ts')]).then(async ([repo,data]) =>
    (await repo.practiceStorage(data.originalAssignmentBank().context,'lab').list('assignment-lab.learner-01')).items
      .find(row=>row.session.header.lessonId==='alphabet-island').session)`;
  const ready = () => waitFor('Boolean(document.querySelector(".exercise-game[data-phase=ready],.exercise-game[data-phase=playing]"))', 'island exercise ready');
  const apply = async actions => {
    for (const action of actions) {
      const label = (action.type === 'token-add' ? 'add' : action.type) + '-' + action.id;
      const target = JSON.stringify('[data-control="' + label + '"]');
      await waitFor('Boolean(document.querySelector(' + target + '))', label);
      await value('document.querySelector(' + target + ').click()');
    }
  };
  const shots = ['balloon-pop', 'matching-pairs', 'missing-letters', 'alphabet-ordering', 'treasure-hunt'];
  for (const [index, count] of [10, 5, 10, 1, 1].entries()) {
    await click('Challenge ' + (index + 1));
    await see('How to Play');
    if (index < 2) await image('how-to-play-' + shots[index] + '-1440', directory);
    await click('Let’s Play');
    await see('Activity 1 of ' + count);
    await ready();
    const stored = await value(session);
    assert.equal(stored.header.questions.length, count);
    await value('document.querySelector(".exercise-game").scrollIntoView({block:"center"})');
    await image(shots[index] + '-1440', directory);
    if (index === 0) {
      await click('Pause trail');
      await see('Your trail is paused.');
      await rpc('Page.reload');
      await waitFor('performance.getEntriesByType("navigation")[0]?.type==="reload" && document.readyState==="complete"', 'reload');
      await click('Challenge 1');
      await click('Resume trail');
      await ready();
      assert.deepEqual((await value(session)).header.questions, stored.header.questions);
    }
    for (const [questionIndex, q] of stored.header.questions.entries()) {
      await see('Activity ' + (questionIndex + 1) + ' of ' + count);
      await ready();
      if (q.task.kind === 'sequence') {
        for (const [i, step] of q.task.steps.entries()) {
          const task = step.challenge ?? { kind: 'choice', options: step.options, correctIds: step.correctIds };
          await apply(answerActions(task, { kind: 'none' }));
          await click('Check clue');
          if (i + 1 < q.task.steps.length) await click('Next clue');
        }
      } else {
        if (index === 0 && questionIndex === 0) {
          await click('Show hint');
          await apply(answerActions(q.task, q.visual, true));
          await click('Check answer');
          await click('Try again');
        }
        await apply(answerActions(q.task, q.visual));
        await click('Check answer');
      }
      await click(questionIndex + 1 === count ? 'See my results' : 'Next activity');
    }
    await see(count + ' of ' + count + ' activities solved');
    if (index === 0) {
      await see('90% right on the first try');
      assert.equal((await value(session)).rounds[0].hints, 1);
      await value('document.querySelector(".journey-results").scrollIntoView({block:"start"})');
      await image('results-1440', directory);
    }
    if (index === 4) {
      await see('5 of 26 collected');
      await value('document.querySelector(".collection-shelf").scrollIntoView({block:"center"})');
      await image('alphabet-collection-1440', directory);
    }
    await click('Back to challenges');
  }
  await go(staff + '/teacher/assignment-results', '5 / 5');
  await click('Demo learner 01', 'tbody button');
  await see('Attempt history');
  await image('teacher-alphabet-results-1440', directory);
  await go(review + '?view=game&exercise=memory-cards', 'How to Play');
  await image('how-to-play-memory-cards-1440', directory);
  await go(production + '#/review/alphabet-island', 'This trail isn’t available');
  console.log('PASS Alphabet Island: art, full A–Z, voice fallback, scoped assignment, five completed challenges and teacher history.');
}
