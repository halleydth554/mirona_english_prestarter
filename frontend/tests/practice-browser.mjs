import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';

export async function practiceBrowser({ production, dev, lesson, rpc, value, waitFor, go, see, viewport, click, fill, choose, enter, image, bounds }) {
  const directory = resolve('docs/design-review/phase-3c');
  await mkdir(directory, { recursive: true });
  const route = production + '#' + lesson;
  const lab = dev + 'practice-lab.html';
  const phase = target => waitFor('Boolean(document.querySelector(".exercise-game[data-phase=' + target + ']"))', target);
  const ctrl = name => '[data-control=' + JSON.stringify(name) + ']';
  const control = name => enter(ctrl(name));
  await viewport(1440, 1000);
  await go(route + '/practice', 'Assigned Practice Challenges');
  await bounds(1440);
  assert.ok(await value('!document.querySelector("select[name=mode],select[name=difficulty]")'));
  await image('practice-setup-1440', directory);
  await click('Start Challenge 1');
  await click('Let’s Play');
  await phase('ready');
  const word = () => value('document.querySelector(".exercise-instruction h2").textContent.match(/starts ([a-z]+)/)[1]');
  const answer = { apple: 'A', bear: 'B', cat: 'C' };
  const firstWord = await word();
  const wrong = ['A', 'B', 'C'].find(letter => letter !== answer[firstWord]);
  await click(wrong, '.exercise-game button');
  await click('Check answer');
  await phase('retry');
  await click('Pause trail');
  await see('Your trail is paused.');
  await rpc('Page.reload');
  await click('Resume trail');
  await phase('ready');
  assert.equal(await word(), firstWord);
  for (let i = 0; i < 3; i++) {
    await see('Activity ' + (i + 1) + ' of 3');
    await phase('ready');
    const correct = answer[await word()];
    await click(correct, '.exercise-game button');
    await click('Check answer');
    await click(i === 2 ? 'See my results' : 'Next activity');
  }
  await see('Look how far you came!');
  await see('67% right on the first try');
  await see('A letter tile');
  await image('results-1440', directory);
  await viewport(390, 900, true);
  await bounds(390);
  await image('results-390', directory);
  assert.ok(await value('!document.querySelector("select[name=mode]")'));
  await go(route + '/collection', '1 of 26 collected');
  await bounds(390);
  await image('collection-390', directory);
  await go(route + '/practice-results', 'A letter tile');
  await see('1 of 26 collected');
  await go(route + '/progress', '3 of 4 questions explored');
  for (const width of [320, 768]) {
    await viewport(width, 900, width === 320);
    await bounds(width);
    await go(route + '/mini-games', 'Assigned Practice Challenges');
    assert.ok(await value('!document.querySelector("select[name=mode]")'));
    await bounds(width);
  }

  await viewport(1440, 1000);
  await go(lab, 'Practice Lab');
  await choose('select[name=fixture]', 'fixture-lesson-02');
  await choose('select[name=mode]', 'endless');
  await value('document.querySelector("[name=empty-pool]").click()');
  await click('Start practice');
  await see('No activities match');
  await value('document.querySelector("[name=empty-pool]").click()');
  await choose('select[name=mode]', 'quick');
  await click('Start practice');
  await phase('ready');
  const inspect = () => value('JSON.parse(document.querySelector("[data-practice-inspect]").textContent)');
  const trail = (await inspect()).session;
  assert.equal(trail.header.questions.length, 10);
  assert.ok(new Set(trail.header.questions.map(q => q.exerciseType)).size > 1, 'representative mixed practice');
  await image('practice-lab-1440', directory);

  const { outputFiles } = await build({ entryPoints: ['frontend/tests/exercise-cases.ts'], bundle: true, format: 'esm', platform: 'node', write: false });
  const { answerActions } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
  for (const [index, q] of trail.header.questions.entries()) {
    await see('Activity ' + (index + 1) + ' of 10');
    await phase('ready');
    for (const action of answerActions(q.task, q.visual)) {
      if (action.type === 'text' || action.type === 'count') await fill(ctrl(action.type), String(action.value));
      else await control((action.type === 'token-add' ? 'add' : action.type) + '-' + action.id);
    }
    await click('Check answer');
    await click(index === trail.header.questions.length - 1 ? 'See my results' : 'Next activity');
  }
  await see('10 of 10 activities solved');
  const labResult = await inspect();
  assert.equal(labResult.assessment.completionRate, 1);
  assert.ok(labResult.rewards.some(row => row.collectionId === 'number-express'));

  await choose('select[name=fixture]', 'qa-contracts');
  await value('document.querySelector("[name=audio-failure]").click()');
  await choose('select[name=mode]', 'exercise');
  await choose('select[name=exercise]', 'listen-and-choose');
  await click('Start practice');
  await click('Play audio');
  await phase('audio-unavailable');
  assert.ok(await value('!document.querySelector(".exercise-stage")'));
  await click('Skip activity');
  await click('Next activity');
  await see('Activity 2 of 2');
  await click('Play audio');
  await click('Skip activity');
  await click('See my results');
  assert.equal((await inspect()).assessment.incorrect, 0);
  assert.equal((await inspect()).assessment.technical, 2);
  assert.equal((await inspect()).assessment.completionRate, null);

  // Competing transactions read the same revision. Only one can commit.
  const databaseTest = await value(`Promise.all([
    import('/services/practice-storage.ts'), import('/features/exercise-playground/fixtures.ts'),
  ]).then(async ([service, fixtures]) => {
    const repo = service.practiceStorage(fixtures.exerciseFixtureContext, 'lab');
    const {items} = await repo.list('fixture-learner-1');
    const completed = items.find(row => row.session.status === 'completed').record.header;
    const base = await repo.create({...completed, id:'concurrent-trail', createdAt:Date.now()});
    const results = await Promise.allSettled([
      repo.append(base, [{type:'pause', at:Date.now()}]),
      repo.append(base, [{type:'pause', at:Date.now()}]),
    ]);
    const isolated = await repo.list('fixture-learner-2');
    return { accepted: results.filter(res=>res.status==='fulfilled').length,
      conflict: results.some(res=>res.status==='rejected' && res.reason.message.includes('another tab')),
      isolated: isolated.items.length };
  })`);
  assert.deepEqual(databaseTest, { accepted: 1, conflict: true, isolated: 0 });
  await choose('select[name=fixture-profile]', 'fixture-learner-2');
  await see('Choose your trail');
  assert.ok(await value('!document.body.innerText.includes("See last results")'));
  await viewport(1440, 980);
  console.log('PASS practice: student retry/resume/results/collection, mixed session, audio skip, profile isolation and IndexedDB CAS.');
}
