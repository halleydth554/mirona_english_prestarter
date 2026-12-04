import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function assignmentsBrowser({ dev, production, lesson, rpc, value, waitFor, go, see, viewport, click, fill, choose, image, bounds }) {
  const base = dev + 'management-lab.html#';
  const screenshots = resolve('docs/design-review/phase-3d');
  await mkdir(screenshots, { recursive: true });
  await viewport(1440, 1050);
  await go(base + '/teacher/assignment-builder', 'Assignment Builder');
  await click('Use Alphabet Island starter template');
  await fill('input[name=challenge-count-0]', '100');
  await see('100 unique questions');
  assert.ok(await value('[...document.querySelectorAll("button")].find(e=>e.textContent==="Publish assignment").disabled'));
  await fill('input[name=challenge-count-0]', '2');
  // Keep a short representative assignment. The builder also validates the full template.
  for (let count = await value('document.querySelectorAll(".assignment-challenge").length'); count > 1; count--) {
    await value('[...document.querySelectorAll(".assignment-challenge:last-of-type button")].find(b=>b.textContent==="Remove").click()');
    await waitFor('document.querySelectorAll(".assignment-challenge").length === ' + (count - 1), 'challenge removed');
  }
  await click('Preview student view');
  await see('Student view preview');
  await image('teacher-builder-1440', screenshots);
  await click('Publish assignment');
  await see('Assignment published in preview.');
  await go(base + '/teacher/assignment-student', 'Class practice');
  await choose('select[name=lab-student]', 'learner-06');
  await see('No assignments for this learner');
  await choose('select[name=lab-student]', 'learner-01');
  await click('Explore & Learn');
  await see('Letters');
  assert.equal(await value('document.querySelectorAll(".letter-choice").length'), 26);
  await click('Z');
  await see('Z z');
  await click('Challenge 1');
  await see('Activity 1 of 2');
  const load = `Promise.all([
    import('/services/practice-storage.ts'), import('/features/management/assignment-data.ts')
  ]).then(async ([storage, data]) => (await storage.practiceStorage(data.originalAssignmentBank().context, 'lab')
    .list('assignment-lab.learner-01')).items[0].session)`;
  const first = await value(load);
  await click('Pause trail');
  await see('Your trail is paused.');
  await rpc('Page.reload');
  await waitFor('performance.getEntriesByType("navigation")[0]?.type === "reload" && document.readyState === "complete"', 'Lab reload');
  await click('Challenge 1');
  await click('Resume trail');
  await waitFor('document.querySelector(".exercise-game")?.dataset.phase === "ready"', 'restored question');
  assert.deepEqual((await value(load)).header.questions, first.header.questions);
  for (const [index, question] of first.header.questions.entries()) {
    await see('Activity ' + (index + 1) + ' of 2');
    const correct = question.task.correctIds[0];
    await waitFor('Boolean(document.querySelector(' + JSON.stringify('[data-control="choose-' + correct + '"]') + '))', 'assigned option');
    await value('document.querySelector(' + JSON.stringify('[data-control="choose-' + correct + '"]') + ').click()');
    await click('Check answer');
    await click(index === 0 ? 'Next activity' : 'See my results');
  }
  await see('2 of 2 activities solved');
  await click('Play again');
  await see('Activity 1 of 2');
  assert.notEqual((await value(load)).header.seed, first.header.seed);
  await click('Pause trail');
  await see('Your trail is paused.');
  await go(base + '/teacher/assignment-results', '100%');
  await image('teacher-results-1440', screenshots);
  await click('Demo learner 01', 'tbody button');
  await see('Attempt history');
  await go(base + '/teacher/assignment-builder', 'Edit version 1');
  await click('Edit version 1');
  await fill('input[name=challenge-count-0]', '3');
  await click('Publish assignment');
  await see('Class practice · v2');
  await go(base + '/teacher/assignment-student', 'Class practice');
  await waitFor('Boolean(document.querySelector("select[name=lab-assignment] option:nth-child(2)"))', 'historical assignment version');
  assert.equal((await value(load)).header.questions.length, 2);

  await go(base + '/admin/bank-editor', 'Question Bank Editor');
  await fill('[name=bank-json]', '{');
  await click('Validate JSON');
  await see('The document is not valid JSON');
  await click('New from example');
  const document = await value('JSON.parse(document.querySelector("[name=bank-json]").value)');
  document.questions[0].prompt.instruction += ' Try this!';
  const updated = await value(`import('/domain/questions/keys.ts').then(keys => {const input=${JSON.stringify(document)}; input.questions[0].contentKey=keys.contentKey(input.questions[0]); return JSON.stringify(input);})`);
  await fill('[name=bank-json]', updated);
  await click('Validate JSON');
  await see('1 valid draft questions');
  await click('Save draft questions');
  await see('Saved in the development workspace');
  await fill('input[type=search]', 'Try this!');
  await click(document.questions[0].prompt.instruction, 'tbody button');
  await click('Send to review');
  await click('Publish question');
  await click('Archive question');

  await go(base + '/teacher/assignment-builder', 'Assignment Builder');
  await choose('select[name=assignment-class]', 'class-02');
  await choose('select[name=assignment-scope]', 'lesson:qa-contracts');
  await click('Add challenge');
  await choose('select[name=challenge-exercise-0]', 'listen-and-choose');
  await click('Publish assignment');
  await see('Assignment published in preview.');
  await go(base + '/teacher/assignment-student', 'Assignment Lab');
  await choose('select[name=lab-student]', 'learner-06');
  await see('Simulate audio failure');
  await value('[...document.querySelectorAll("label")].find(row=>row.textContent.trim()==="Simulate audio failure").querySelector("input").click()');
  await click('Challenge 1');
  await click('Play audio');
  await see('Audio unavailable.');
  assert.ok(await value('!document.querySelector(".exercise-stage")'));
  await click('Skip activity');
  await click('See my results');
  await see('1 skipped');
  await choose('select[name=lab-student]', 'learner-01');
  await see('Alphabet Island');

  for (const width of [320, 390, 768, 1440]) {
    await viewport(width, 950, width <= 390);
    await go(production + '#' + lesson, 'Assigned Practice Challenges');
    await see('Start Challenge 1');
    await bounds(width);
    assert.ok(await value('!document.querySelector("select[name=mode],select[name=difficulty],a[href*=management]")'));
    if (width === 390 || width === 1440) await image('student-lesson-' + width, screenshots);
    await go(base + '/teacher/assignment-student', 'Class practice');
    await bounds(width);
    if (width === 390 || width === 1440) await image('student-assignment-' + width, screenshots);
  }
  console.log('PASS assignments: builder, class isolation, full Explore, resume, completion, reports, versioning, CMS and four widths.');
}
