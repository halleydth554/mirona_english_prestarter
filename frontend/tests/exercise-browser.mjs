import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';

export async function exerciseBrowser({ dev, rpc, value, waitFor, go, viewport, click, fill, choose, enter, touch, image, bounds, requests }) {
  const screenshots = resolve('docs/design-review/phase-3b');
  await mkdir(screenshots, { recursive: true });
  const route = dev + 'exercise-playground.html';
  const { outputFiles } = await build({
    stdin: { contents: `export { answerActions } from './frontend/tests/exercise-cases';
      export { exerciseFixtures as fixtures } from './frontend/features/exercise-playground/fixtures';
      export { stageTask, stageVisual } from './frontend/domain/questions/evaluation';`, resolveDir: process.cwd() },
    bundle: true, write: false, format: 'esm', platform: 'node',
  });
  const { fixtures, answerActions, stageTask, stageVisual } =
    await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

  await rpc('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (location.pathname.endsWith('/exercise-playground.html')) {
      const test = window.exerciseSpeech = { cancels: 0, rates: [], hold: false, fail: false };
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      const zira = { name: 'Microsoft Zira - English (United States)', lang: 'en-US', voiceURI: 'windows-zira', localService: true };
      Object.defineProperties(speechSynthesis, {
        getVoices: { value: () => [zira] },
        speak: { value: utterance => {
          test.rates.push(utterance.rate);
          test.current = utterance;
          if (!test.hold) setTimeout(() => {
            if (test.current !== utterance) return;
            test.current = undefined;
            if (test.fail) utterance.onerror({ error: 'audio-hardware' }); else utterance.onend();
          }, 30);
        } },
        cancel: { value: () => { test.current = undefined; test.cancels++; } },
        speaking: { get: () => Boolean(test.current) },
      });
    }` });

  await viewport(1440, 980);
  await go(route, 'Exercise Playground');
  const rendererLoaded = () => [...requests].some(url => url.includes('/features/exercises/ExerciseGame.tsx'));
  assert.equal(rendererLoaded(), false, 'renderer fetched before Generate');
  const phase = async target => {
    await waitFor('Boolean(document.querySelector(".exercise-game[data-phase=' + target + ']"))', target);
    await value('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  };
  const ctrl = name => '[data-control=' + JSON.stringify(name) + ']';
  const button = name => enter(ctrl(name));
  const readEvents = () => value('JSON.parse(document.querySelector("[data-events]").textContent)');
  const attempts = async () => (await readEvents()).filter(event => event.type === 'attempt');
  const generate = async (type, scenario = '') => {
    await choose('select[name=type]', type);
    await choose('select[name=scenario]', scenario);
    await click('Generate question');
  };
  const perform = async actions => {
    for (const action of actions) {
      if (action.type === 'count' || action.type === 'text') await fill(ctrl(action.type), String(action.value));
      else await button((action.type === 'token-add' ? 'add' : action.type) + '-' + action.id);
    }
  };
  const shots = {
    'matching-pairs': 'recognition', 'balloon-pop': 'listening', 'missing-letters': 'spelling',
    'sentence-builder': 'grammar', 'number-ordering': 'ordering', 'coloring-game': 'studio',
    'build-something': 'factory', 'treasure-hunt': 'treasure',
  };
  for (const q of fixtures.filter(item => item.difficulty === 'easy')) {
    await choose('select[name=theme]', q.exerciseType === 'coloring-game' ? 'artist' : q.exerciseType === 'build-something' ? 'factory' : 'explorer');
    await generate(q.exerciseType);
    await phase('ready');
    assert.ok(rendererLoaded());
    if (q.audio) {
      assert.ok(await value('!document.querySelector(".exercise-stage")'));
      await click('Play audio');
      await waitFor('Boolean(document.querySelector(".exercise-stage"))', 'audio unlock');
      await choose('.exercise-audio select', 'slow');
      await click('Replay audio');
      await waitFor('!exerciseSpeech.current && exerciseSpeech.rates.at(-1) === 0.75', 'slow replay');
    }
    const shot = shots[q.exerciseType];
    if (shot) await image(shot + '-1440', screenshots);
    if (q.task.kind === 'pairing' && q.exerciseType === 'memory-cards') {
      const pairs = Object.entries(q.task.pairs);
      await button('flip-left:' + pairs[0][0]);
      await button('flip-right:' + pairs[1][1]);
      await phase('retry');
      await value('document.querySelector(' + JSON.stringify(ctrl('flip-left:' + pairs[1][0])) + ').click()');
      assert.equal((await attempts()).length, 1, 'locked third flip');
      await phase('playing');
      for (const [index, [left, right]] of pairs.entries()) {
        await button('flip-left:' + left);
        await button('flip-right:' + right);
        await phase(index + 1 === pairs.length ? 'completed' : 'playing');
      }
      assert.equal((await attempts())[1].firstAttempt, false);
    } else if (q.task.kind === 'sequence') {
      for (const [index, step] of q.task.steps.entries()) {
        const task = stageTask(step), visual = stageVisual(step);
        if (index === 0) {
          await perform(answerActions(task, visual, true));
          await click('Check clue');
          await phase('retry');
          await click('Try again');
        }
        assert.ok(await value('!document.querySelector(".exercise-reward")'));
        await perform(answerActions(task, visual));
        await click('Check clue');
        if (index + 1 < q.task.steps.length) {
          await phase('correct');
          await click('Next clue');
        }
      }
      await phase('completed');
      assert.deepEqual((await attempts()).map(event => event.firstAttempt), [true, false, true]);
    } else {
      const incorrect = answerActions(q.task, q.visual, true);
      await perform(incorrect);
      await click('Check answer');
      await phase('retry');
      assert.equal((await attempts()).length, 1, q.exerciseType);
      await click('Try again');
      for (const action of incorrect) {
        if (action.type === 'token-add') await button('remove-' + action.id);
        if (action.type === 'choose') await button('choose-' + action.id);
      }
      await perform(answerActions(q.task, q.visual));
      await click('Check answer');
      await phase('completed');
      assert.deepEqual((await attempts()).map(event => [event.result, event.firstAttempt]), [['incorrect', true], ['correct', false]], q.exerciseType);
    }
    assert.ok(await value('Boolean(document.querySelector(".exercise-reward"))'));
    await click('Reset interaction');
    await phase('ready');
    assert.equal((await readEvents()).at(-1).type, 'reset');
    await click('Next fixture');
    await phase('ready');
    assert.ok(await value('document.querySelector(".playground details p").textContent.includes(' + JSON.stringify(q.questionId.slice(0, -1) + '1') + ')'));
    console.log('PASS exercise: ' + q.exerciseType);
  }

  for (const type of ['listen-and-choose', 'balloon-pop', 'listen-and-count', 'listen-and-do']) {
    await generate(type);
    await phase('ready');
    await value('exerciseSpeech.fail = true');
    await click('Play audio');
    await phase('audio-unavailable');
    assert.ok(await value('!document.querySelector(".exercise-stage")'));
    await click('Skip activity');
    await phase('interrupted');
    assert.deepEqual((await readEvents()).map(event => [event.type, event.reason]), [
      ['technical', 'audio-unavailable'], ['skipped', 'audio-unavailable'],
    ]);
  }
  await value('exerciseSpeech.fail = false; exerciseSpeech.hold = true');
  await generate('listen-and-choose');
  await phase('ready');
  await click('Play audio');
  await waitFor('Boolean(exerciseSpeech.current)', 'active playback');
  await click('Stop audio');
  assert.ok(await value('!exerciseSpeech.current && !document.querySelector(".exercise-stage")'));
  await click('Play audio');
  await waitFor('Boolean(exerciseSpeech.current)', 'restarted playback');
  await click('Next fixture');
  await phase('ready');
  assert.ok(await value('!exerciseSpeech.current && !document.querySelector(".exercise-stage")'));

  await generate('look-and-choose', 'asset');
  await phase('error');
  await click('Skip activity');
  await phase('interrupted');
  assert.deepEqual((await readEvents()).map(event => event.type), ['technical', 'skipped']);
  await generate('look-and-choose', 'invalid');
  await waitFor('document.body.innerText.includes("Validation blocked this question")', 'invalid payload blocked');
  assert.ok(await value('!document.querySelector(".exercise-game")'));

  await choose('select[name=type]', 'alphabet-ordering');
  await choose('select[name=scenario]', '');
  const lesson = await value('document.querySelector("select[name=lesson] option:nth-child(2)")?.value');
  assert.ok(lesson, 'the dynamic catalog supplies a lesson fixture');
  await choose('select[name=lesson]', lesson);
  await fill('input[name=seed]', 'other-seed');
  await click('Generate question');
  await phase('ready');
  assert.ok(await value('!document.querySelector(".playground details p").textContent.includes("playground.alphabet-ordering")'));

  for (const width of [320, 390, 768, 1440, 844]) {
    await viewport(width, width === 844 ? 390 : 925, width <= 390 || width === 844);
    await choose('select[name=theme]', 'artist');
    await generate('coloring-game');
    await phase('ready');
    await bounds(width);
    if (width === 390) {
      await value('document.querySelector(".exercise-game").scrollIntoView()');
      await image('studio-390', screenshots);
      await touch(ctrl('pick-red'));
      await waitFor('document.querySelector(' + JSON.stringify(ctrl('pick-red')) + ').getAttribute("aria-pressed") === "true"', 'palette touch');
      await enter(ctrl('place-opt-0'));
      await waitFor('Boolean(document.querySelector("[data-painted=true]"))', 'SVG keyboard target');
      await generate('memory-cards');
      await phase('ready');
      await value('document.querySelector(".exercise-game").scrollIntoView()');
      await image('memory-390', screenshots);
      await touch('.memory-card');
      await waitFor('Boolean(document.querySelector("[data-flipped=true]"))', 'card touch');
    }
  }
  await rpc('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'forced-colors', value: 'active' }] });
  await waitFor('Boolean(document.querySelector("[data-motion=static]")) && matchMedia("(forced-colors: active)").matches', 'reduced motion & forced colors');
  await value('document.documentElement.style.fontSize = "200%"');
  await bounds(844);
  assert.ok(await value('[...document.querySelectorAll(".exercise-tile")].every(tile => tile.getBoundingClientRect().height >= 44)'));
  await rpc('Emulation.setEmulatedMedia', { features: [] });
  await viewport(1440, 980);
}
