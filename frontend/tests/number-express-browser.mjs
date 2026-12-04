import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function numberExpressBrowser({ dev, production, rpc, value, waitFor, go, see, viewport, click, choose, fill, image, bounds }) {
  const directory = resolve('docs/design-review/phase-5');
  await mkdir(directory, { recursive: true });
  const review = dev + 'learning-lab.html#/review/number-express';
  const staff = dev + 'management-lab.html#/teacher/';
  const game = '.journey .exercise-game';
  const dialog = 'dialog[open]';
  const playLabel = 'Let’s Play';
  const ready = () => waitFor('Boolean(document.querySelector("' + game + '[data-phase=ready]"))', 'scored game ready');
  const scrollTo = selector => value('document.querySelector(' + JSON.stringify(selector) + ').scrollIntoView({block:"start"})');
  await viewport(1440, 1000);
  await go(dev + 'learning-lab.html#/', 'Learning Worlds');
  assert.equal(await value('document.body.innerText.includes("Visit world")'), false);
  await go(review, 'Number Express');
  await image('number-express-1440', directory);
  await viewport(390, 950, true);
  await bounds(390);
  await image('number-express-390', directory);
  await viewport(1440, 1000);
  await click('Explore Numbers 1–20');
  await see('Number Library');
  assert.equal(await value('document.querySelectorAll(".number-picker button").length'), 20);
  for (const n of [11, 12, 15, 18, 20, 1, 5]) {
    await click(String(n), '.number-picker button');
    await waitFor('document.querySelector(".number-load").querySelectorAll("img").length === ' + n, n + ' exact crates');
  }
  await click('20', '.number-picker button');
  await image('numbers-and-counting-1440', directory);
  await scrollTo('.number-patterns');
  await image('sentence-patterns-1440', directory);
  await scrollTo('[aria-label="Addition Explorer"]');
  await image('addition-train-1440', directory);
  assert.equal(await value(`document.querySelectorAll('[aria-label="Addition Explorer"] .number-load img').length`), 14);
  await go(review + '?view=game&exercise=fill-in-the-blank&skill=addition', 'Addition Train');
  await click(playLabel);
  await waitFor('document.querySelectorAll(".exercise-static-scene img").length === 14', 'two exact cargo groups in the game');
  await fill('.exercise-game input[data-control=text]', '14');
  await click('Check answer');
  await see('Activity complete.');
  await image('addition-game-1440', directory);
  await go(review + '?view=explore', 'Number Library');
  for (const width of [320, 390, 768, 1440]) {
    await viewport(width, 950, width <= 390);
    await scrollTo('.number-explore');
    await bounds(width);
    if (width === 390) await image('numbers-and-counting-390', directory);
    await go(review + '?view=game&exercise=number-ordering', 'Train Builder');
    await bounds(width);
    await waitFor('Boolean(document.querySelector("dialog[open]"))', 'How to Play dialog open');
    assert.ok(await value('Array.from(document.querySelectorAll("dialog button")).some(b=>b.innerText==="Let’s Play" && b.getBoundingClientRect().bottom<=innerHeight)'));
    if (width === 390) await image('train-builder-tutorial-390', directory);
    if (width === 1440) await image('train-builder-tutorial-1440', directory);
    await click(playLabel);
    await waitFor('Boolean(document.querySelector(".token-lead-piece"))', 'locomotive visible');
    await bounds(width);
    if (width === 390) await image('train-builder-390', directory);
    if (width === 1440) await image('train-builder-1440', directory);
    await go(review + '?view=explore', 'Number Library');
  }
  for (const [type, name] of [['count-and-match', 'cargo-train'], ['matching-pairs', 'ticket-match'],
    ['listen-and-choose', 'find-the-station'], ['balloon-pop', 'balloon-pop'], ['treasure-hunt', 'railway-treasure-hunt']]) {
    await go(review + '?view=game&exercise=' + type, 'How to Play');
    if (type === 'count-and-match' || type === 'listen-and-choose') await image(name + '-tutorial-1440', directory);
    if (type === 'listen-and-choose') {
      await value(`window.railSpeech = { spoken: [], cancel: 0 };
        window.SpeechSynthesisUtterance = class { constructor(text) { this.text=text; } };
        Object.defineProperties(speechSynthesis, {
          getVoices:{configurable:true,value:()=>[{name:"Microsoft Zira - English (United States)",voiceURI:"zira",lang:"en-US",localService:true}]},
          speak:{configurable:true,value:utterance=>{ railSpeech.spoken.push([utterance.text,utterance.rate]); railSpeech.current=utterance; }},
          cancel:{configurable:true,value:()=>{ railSpeech.cancel++; railSpeech.current=undefined; }},
        });`);
      await click('Listen to instructions', dialog + ' button');
      await waitFor('Boolean(railSpeech.current)', 'instruction audio playing');
      await click(playLabel);
      await waitFor('!railSpeech.current && railSpeech.cancel>0', 'instruction audio stopped before listening task');
      assert.ok(await value('!document.querySelector(".exercise-stimulus")'));
      await choose('.exercise-audio select', 'slow');
      await click('Play audio');
      await waitFor('railSpeech.spoken.at(-1)[0]==="one"', 'number name audio');
      assert.deepEqual(await value('railSpeech.spoken.at(-1)'), ['one', .75]);
      await value('railSpeech.current.onend()');
      await waitFor('Boolean(document.querySelector(".choice-board"))', 'station options after audio');
    } else await click(playLabel);
    await scrollTo('.exercise-game');
    await image(name + '-1440', directory);
    if (type === 'treasure-hunt') {
      await see('Station 1 of 3');
      await fill('.exercise-game input[data-control=count]', '11');
      await click('Check clue');
      await click('Next clue');
      await see('Station 2 of 3');
      await click('12', '.exercise-game button');
      await click('Check clue');
      await click('Next clue');
      await see('Station 3 of 3');
      for (const n of [10, 11, 12]) await click(String(n), '.exercise-game .tile-tray button');
      await click('Check clue');
      await waitFor('document.querySelector(".exercise-reward img")?.alt === "Railway treasure found"', 'treasure revealed');
      await image('railway-treasure-revealed-1440', directory);
    }
  }
  await go(staff + 'assignment-builder', 'Assignment Builder');
  await choose('select[name=assignment-scope]', 'lesson:number-express');
  await click('Use Number Express starter template');
  assert.ok(await value('Array.from(document.querySelectorAll("select[name^=challenge-exercise] option")).every(o=>!o.value.startsWith("listen-and-"))'));
  await image('teacher-number-express-1440', directory);
  await choose('select[name=challenge-exercise-0]', 'count-and-match');
  await fill('input[name=challenge-count-0]', '1');
  await click('Assignment options', 'summary');
  await fill('input[maxlength="100"]', 'Number Express E2E');
  await click('Publish assignment');
  await see('Assignment published in preview.');
  await go(staff + 'assignment-student', 'Assignment Lab');
  const assignmentOption = () => value(`Array.from(document.querySelectorAll('select[name=lab-assignment] option')).find(option=>option.textContent.includes("Number Express E2E"))?.value`);
  await see('Number Express E2E');
  const option = await assignmentOption();
  if (option) await choose('select[name=lab-assignment]', option);
  await see('Number Express · Phase 5 review');
  await click('Explore & Learn');
  await see('Number Library');
  await click('Challenge 1');
  await see('Cargo Train');

  const sessions = `Promise.all([import('/services/practice-storage.ts'),import('/features/management/assignment-data.ts')]).then(async ([repo,data]) =>
    (await repo.practiceStorage(data.originalAssignmentBank().context,'lab').list('assignment-lab.learner-01')).items
      .filter(row=>row.session.header.lessonId==='number-express').map(row=>row.session))`;
  assert.equal((await value(sessions)).length, 0);
  await click('Try It', dialog + ' button');
  await waitFor('Boolean(document.querySelector(".tutorial-sample input[data-control=count]"))', 'counting sample');
  await fill('.tutorial-sample input[data-control=count]', '3');
  await click('Check answer', '.tutorial-sample button');
  await see('Nice work! Ready to play?');
  await image('interactive-sample-1440', directory);
  assert.equal((await value(sessions)).length, 0);
  await click('Skip Practice', dialog + ' button');
  await click(playLabel, dialog + ' button');
  await ready();
  const [first] = await value(sessions);
  assert.equal(first.header.requested, 1);
  assert.equal(first.rounds[0].attempts.length, 0);
  assert.equal(first.rounds[0].activeMs, 0);
  const q = first.header.questions[0];
  await fill(game + ' input[data-control=count]', String(q.task.total));
  await click('How to Play', '.journey-actions button');
  await see('Close Help');
  await image('in-game-help-1440', directory);
  await click('Close Help', dialog + ' button');
  assert.equal(await value('document.querySelector(".journey input[data-control=count]").value'), String(q.task.total));
  await rpc('Page.reload');
  await waitFor('document.readyState==="complete" && performance.getEntriesByType("navigation")[0]?.type==="reload"', 'assignment reload');
  await see('Number Express E2E');
  if (option) await choose('select[name=lab-assignment]', option);
  await click('Challenge 1');
  await waitFor('Boolean(document.querySelector(".journey input[data-control=count]"))', 'resume original exercise');
  assert.equal((await value(sessions))[0].header.id, first.header.id);
  assert.equal(await value('document.querySelector(".journey input[data-control=count]").value'), String(q.task.total));
  assert.equal(await value('Boolean(document.querySelector("dialog[open]"))'), false);
  await click('Check answer');
  await click('See my results');
  await see('1 of 1 activities solved');
  await image('results-1440', directory);
  await scrollTo('.collection-shelf');
  await image('train-collection-1440', directory);
  await scrollTo('.journey-results');
  await click('Play again');
  await see('Try It Again');
  await click(playLabel, dialog + ' button');
  await ready();
  const [retake, finished] = await value(sessions);
  assert.notEqual(retake.header.seed, first.header.seed);
  assert.equal(finished.header.id, first.header.id);
  assert.equal(finished.rounds[0].attempts.length, 1);
  assert.notEqual(retake.header.questions[0].questionId, q.questionId);
  await go(staff + 'assignment-results', 'Assignment Results');
  if (option) await choose('select[name=report-assignment]', option);
  await see('100%');
  await click('Demo learner 01', 'tbody button');
  await see('Attempt history');
  await image('teacher-results-1440', directory);
  await go(production + '#/review/number-express', 'This trail isn’t available');
  console.log('PASS Number Express: four widths, exact quantities, 1–20, assignment, isolated tutorial, Help, resume, retake and reporting.');
}
