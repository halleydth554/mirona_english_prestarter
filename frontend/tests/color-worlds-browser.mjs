import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function colorWorldsBrowser({ dev, production, rpc, value, waitFor, go, see, viewport, click, fill, choose, image, bounds, enter, touch }) {
  const directory = resolve('docs/design-review/phase-6bc');
  await mkdir(directory, { recursive: true });
  const game = '.journey .exercise-game';
  const staff = dev + 'management-lab.html#/teacher/';
  const garden = dev + 'learning-lab.html#/review/butterfly-garden';
  const safari = dev + 'learning-lab.html#/review/rainbow-safari';
  const capture = name => image(name, directory);
  const play = () => click('Let’s Play', 'dialog[open] button');
  const focus = selector => value('document.querySelector(' + JSON.stringify(selector) + ').scrollIntoView({block:"start"})');
  async function control(name, scope = game) {
    const selector = JSON.stringify(scope + ' [data-control="' + name + '"]');
    await waitFor('Boolean(document.querySelector(' + selector + '))', name);
    await value('document.querySelector(' + selector + ').dispatchEvent(new MouseEvent("click",{bubbles:true}))');
  }
  const voice = `window.colorSpeech = [];
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text=text; } };
    Object.defineProperties(speechSynthesis, {
      getVoices:{configurable:true,value:()=>[{name:"Microsoft Zira - English (United States)",voiceURI:"zira",lang:"en-US",localService:true}]},
      speak:{configurable:true,value:u=>{colorSpeech.push(u.text); queueMicrotask(()=>u.onend?.());}},
      cancel:{configurable:true,value:()=>{}}
    });
    speechSynthesis.dispatchEvent(new Event("voiceschanged"));`;
  const gallery = [
    [garden, 'Butterfly Garden', 'garden', 'Explore Colors', [
      ['listen-and-choose', 'Butterfly Catch'], ['coloring-game', 'Paint the Butterfly'], ['matching-pairs', 'Find My Flower'],
      ['hidden-objects', 'Garden Detective'], ['memory-cards', 'Butterfly Twins'], ['sentence-builder', 'Favorite Color'],
    ]],
    [safari, 'Rainbow Safari', 'safari', 'Explore & Review', [
      ['listen-and-choose', 'Safari Listening'], ['unscramble-words', 'Color Spelling'], ['sentence-builder', 'Grammar Forest'],
      ['coloring-game', 'Paint the Safari'], ['sorting-game', 'Animal Rescue'], ['hidden-objects', 'Rainbow Detective'],
      ['treasure-hunt', 'Rainbow Treasure Hunt'],
    ]],
  ];
  for (const [url, name, key, explore, games] of gallery) {
    for (const width of [320, 390, 768, 1440]) {
      await viewport(width, 1000, width <= 390);
      await go(url, name);
      await bounds(width);
      if (width === 390 || width === 1440) await capture(key + '-home-' + width);
      await click(explore);
      await see('Sentence Patterns');
      await bounds(width);
      const expected = key === 'garden' ? 6 : 11;
      assert.equal(await value('document.querySelectorAll("[aria-label=Colors] button").length'), expected);
      if (width === 390 || width === 1440) await capture(key + '-explore-' + width);
    }
    await value(voice);
    await click('pink', '[aria-label="Choose a favorite color"] button');
    await see('I like pink.');
    await waitFor('colorSpeech.includes("I like pink.")', 'favorite color spoken');
    await focus('#studio-patterns');
    await capture(key + '-grammar');
    if (key === 'safari') {
      await see("It's red and green.");
      await focus('#color-descriptions');
      await capture('safari-two-colors');
      await focus('#safari-story');
      await capture('safari-story');
    }
    for (const [exercise, gameTitle] of games) {
      await go(url + '?view=game&exercise=' + exercise, gameTitle);
      await capture(key + '-' + exercise + '-tutorial');
      await play();
      await waitFor('Boolean(document.querySelector(".exercise-game[data-phase=ready]"))', gameTitle + ' loaded');
      if (exercise === 'listen-and-choose') {
        assert.equal(await value('Boolean(document.querySelector(".choice-board,.exercise-stimulus"))'), false);
        await value(voice);
        await click('Play audio');
        await waitFor('Boolean(document.querySelector(".choice-board"))', 'options after audio');
      }
      await bounds(1440);
      await focus('.exercise-game');
      await capture(key + '-' + exercise);
    }
  }
  for (const width of [320, 390, 768]) {
    await viewport(width, 900, width <= 390);
    await go(garden + '?view=game&exercise=coloring-game', 'Paint the Butterfly');
    await play();
    await waitFor('Boolean(document.querySelector("[data-control=pick-pink]"))', 'paint palette');
    await enter('[data-control=pick-pink]');
    await waitFor('Boolean(document.querySelector("[data-control=place-left-wing]"))', 'tap or keyboard painting region');
    if (width <= 390) await touch('[data-control=place-left-wing]');
    else await enter('[data-control=place-left-wing]');
    await waitFor('document.querySelector("[data-control=place-left-wing]")?.dataset.painted === "true"', 'paint applied');
    await bounds(width);
    if (width === 390) await capture('garden-paint-mobile');
    await go(safari + '?view=game&exercise=sorting-game', 'Animal Rescue');
    await play();
    await waitFor('Boolean(document.querySelector(".placement-board.sorting"))', 'Safari sorting board');
    await bounds(width);
    if (width === 390) await capture('safari-sorting-mobile');
  }
  await viewport(1440, 1000);

  async function assign(slug, exercise, name, count = '1') {
    await go(staff + 'assignment-builder', 'Assignment Builder');
    await choose('select[name=assignment-scope]', 'lesson:' + slug);
    await click('Use ' + name + ' starter template');
    await see('unique questions available');
    await capture(slug + '-builder-template');
    assert.ok(await value('[...document.querySelectorAll("button")].find(e=>e.textContent==="Publish assignment").disabled'));
    while (await value('document.querySelectorAll(".assignment-challenge").length') > 1) {
      await click('Remove', '.assignment-challenge:last-of-type button');
    }
    await choose('select[name=challenge-exercise-0]', exercise);
    await fill('input[name=challenge-count-0]', count);
    await click('Assignment options', 'details summary');
    await fill('input[maxlength="100"]', name + ' browser practice');
    if (exercise === 'mixed-review') {
      await see('Coverage estimate');
      await capture('teacher-mixed-review');
    }
    await click('Publish assignment');
    await see('Assignment published in preview.');
    await go(staff + 'assignment-student', name + ' browser practice');
    await choose('select[name=lab-student]', 'learner-01');
    const option = await value('[...document.querySelectorAll("select[name=lab-assignment] option")].find(row=>row.textContent.includes(' +
      JSON.stringify(name + ' browser practice') + '))?.value');
    if (option) await choose('select[name=lab-assignment]', option);
    await click('Explore & Learn');
    await see('Sentence Patterns');
    await click('Challenge 1');
    await see('How to Play').catch(async error => {
      throw new Error(error.message + '\n' + await value('document.querySelector("main").innerText.slice(-950)'));
    });
    await play();
    await see('Activity 1 of ' + count);
    return option;
  }
  const load = name => `Promise.all([
    import('/services/practice-storage.ts'), import('/features/management/assignment-data.ts')
  ]).then(async ([storage,data])=>(await storage.practiceStorage(data.originalAssignmentBank().context,'lab').list('assignment-lab.learner-01'))
    .items.find(row=>row.session.header.assignment?.assignmentTitle===${JSON.stringify(name + ' browser practice')})?.session)`;
  async function answer(task, type) {
    if (task.kind === 'choice' || task.kind === 'objects') for (const id of task.correctIds) await control('choose-' + id);
    if (task.kind === 'ordering') for (const id of task.orders[0]) await control('add-' + id);
    if (task.kind === 'text') {
      if (task.letters) {
        for (const letter of task.accepted[0]) await control('add-' + task.letters.find(row => row.label === letter).id);
      } else await fill(game + ' [data-control=text]', task.accepted[0]);
    }
    if (task.kind === 'coloring') {
      for (const [target, paint] of Object.entries(task.colors)) {
        await control('pick-' + paint);
        await control('place-' + target);
      }
    }
    if (task.kind === 'sorting' || task.kind === 'pairing') for (const [from, to] of Object.entries(task.destinations ?? task.pairs)) {
      if (type === 'memory-cards') {
        const card = JSON.stringify(game + ' [data-control="flip-left:' + from + '"]');
        await waitFor('document.querySelector(' + card + ')?.getAttribute("aria-disabled") === "false"', 'next memory pair ready');
        await control('flip-left:' + from);
        await control('flip-right:' + to);
        await waitFor('document.querySelector(' + JSON.stringify('[data-control="flip-left:' + from + '"]') + ')?.dataset.matched === "true"', 'match accepted');
      } else {
        await control('pick-' + from);
        await control('place-' + to);
      }
    }
  }
  await assign('butterfly-garden', 'coloring-game', 'Butterfly Garden');
  const gardenSession = await value(load('Butterfly Garden'));
  await answer(gardenSession.header.questions[0].task, 'coloring-game');
  await click('How to Play');
  await click('Close Help', 'dialog[open] button');
  await click('Check answer');
  await click('See my results');
  await see('1 of 1 activities solved');
  await capture('garden-results');

  const assignmentOption = await assign('rainbow-safari', 'mixed-review', 'Rainbow Safari', '5');
  const saved = await value(load('Rainbow Safari'));
  assert.equal(saved.header.questions.length, 5);
  assert.ok(new Set(saved.header.questions.map(q => q.exerciseType)).size > 1);
  await capture('safari-mixed');
  await click('Pause trail');
  await see('Your trail is paused.');
  await rpc('Page.reload');
  await see('Assignment Lab');
  if (assignmentOption) await choose('select[name=lab-assignment]', assignmentOption);
  await click('Challenge 1');
  await click('Resume trail');
  assert.deepEqual((await value(load('Rainbow Safari'))).header.questions, saved.header.questions);
  for (const [index, question] of saved.header.questions.entries()) {
    await see('Activity ' + (index + 1) + ' of 5');
    if (question.task.kind === 'sequence') {
      for (const [stepIndex, step] of question.task.steps.entries()) {
        await see('Safari station ' + (stepIndex + 1) + ' of ' + question.task.steps.length);
        await answer(step.challenge ?? { kind: 'choice', correctIds: step.correctIds }, question.exerciseType);
        await click('Check clue');
        if (stepIndex < question.task.steps.length - 1) await click('Next clue');
      }
    } else {
      await answer(question.task, question.exerciseType);
      if (question.exerciseType !== 'memory-cards') await click('Check answer');
    }
    await click(index === 4 ? 'See my results' : 'Next activity');
  }
  await see('5 of 5 activities solved');
  await capture('safari-results');
  await go(staff + 'assignment-results', 'Rainbow Safari browser practice');
  await click('Demo learner 01', 'tbody button');
  const report = JSON.stringify('details:has([aria-label="Curriculum coverage"]) summary');
  await waitFor('Boolean(document.querySelector(' + report + '))', 'Safari coverage report');
  await value('document.querySelector(' + report + ').click()');
  await see('Curriculum coverage');
  await capture('teacher-coverage');
  for (const slug of ['butterfly-garden', 'rainbow-safari']) await go(production + '#/review/' + slug, 'This trail isn’t available');
  console.log('PASS Color Worlds: responsive Explore, tutorials, local class assignments, Mixed Review resume, results and unpublished routes.');
}
