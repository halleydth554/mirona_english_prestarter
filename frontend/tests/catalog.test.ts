import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from '../content/catalog';
import { lessonEntries, lessonPath, studentCatalog } from '../domain/catalog';
import type { Curriculum, ReleaseStatus } from '../domain/catalog';

function expanded(statuses: ReleaseStatus[]): Curriculum[] {
  const original = lessonEntries(catalog)[0];
  if (!original) throw new Error('Expected a published starter.');
  return [{
    id: 'test-curriculum', title: 'Synthetic route fixture',
    courses: [{
      ...original.course,
      units: [{
        ...original.unit, lessons: [
          original.lesson,
          ...statuses.map((status, index) => ({ ...original.lesson,
            id: 'fixture-' + index, slug: 'fixture-' + index, status, order: index,
          })),
        ],
      }],
    }],
  }];
}

describe('student catalog', () => {
  it('discovers a newly registered lesson through the same selector and path builder as the UI', () => {
    const published = studentCatalog(expanded(['published']));
    const rows = lessonEntries(published);
    assert.deepEqual(rows.map(item => item.lesson.slug), ['fixture-0', 'alphabet-warmup']);
    const entry = rows[0]!;
    assert.equal(lessonPath(entry.course, entry.unit, entry.lesson), '/courses/first-adventure/units/first-letters/lessons/fixture-0');
  });

  it('excludes drafts, review content and archived lessons', () => {
    const rows = lessonEntries(studentCatalog(expanded(['draft', 'in-review', 'published', 'archived'])));
    assert.deepEqual(rows.map(item => item.lesson.id), ['fixture-2', 'alphabet-warmup']);
  });
});
