import { useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { useStudent } from '../../app/student-state';
import { studentAsset } from '../../content/assets';
import { audioManifest } from '../../content/audio';
import { approvedClip } from '../../domain/audio';
import { publicPractice, publishedCollections, publishedPractice } from '../../content/practice';
import { lessonPath } from '../../domain/catalog';
import { ActionLink, LessonHeader } from '../../design/components';
import { EmptyState } from '../../design/states';
import { ChallengeLinks, useLesson } from '../lesson/Lesson';
import { Journey } from './Journey';

export default function StudentPractice() {
  const { curriculum, course, unit, lesson } = useLesson();
  const { active, audio, preferences } = useStudent();
  const path = lessonPath(course, unit, lesson);
  const leaf = useLocation().pathname.split('/').at(-1);
  const [query, setQuery] = useSearchParams();
  const player = useMemo(() => ({
    listen: (cue: Parameters<typeof audio.listen>[0], speed: Parameters<typeof audio.listen>[1]) => audio.listen(cue, speed, preferences.speechRates),
    stop: audio.stop,
  }), [audio, preferences.speechRates]);
  const scope = publishedPractice.context.lessons.find(row => row.lessonId === lesson.id &&
    row.lessonVersionId === lesson.id + '.v' + lesson.version && row.curriculumId === curriculum.id);
  const collection = publishedCollections[lesson.id];
  const assignment = publicPractice(lesson.id);
  const challenge = assignment?.challenges.find(row => row.id === query.get('challenge'));
  const isSummary = ['collection', 'progress', 'practice-results'].includes(leaf ?? '');
  const title = leaf === 'collection' ? 'My Collection' : leaf === 'progress' ? 'Lesson Progress' : leaf === 'practice-results' ? 'Practice Results' :
    challenge ? 'Challenge ' + (assignment!.challenges.indexOf(challenge) + 1) : 'Assigned Practice Challenges';
  return <><LessonHeader tag="LEARNING TRAIL" title={title} detail={lesson.title} />
    {!active ? <EmptyState title="Choose a learning profile"><p>Your practice stays on this device.</p>
      <ActionLink to="/profile">Open profiles</ActionLink></EmptyState> :
      !scope || !assignment ? <EmptyState title="Activities are being prepared"><p>This lesson is waiting for approved practice content.</p>
        <ActionLink to={path}>Back to lesson</ActionLink></EmptyState> :
      !challenge && !isSummary ? <ChallengeLinks assignment={assignment} path={path} /> :
        <Journey key={[active.id, scope.lessonVersionId, leaf, challenge?.id].join(':')} profileId={active.id} scope={scope}
          bank={publishedPractice.bank.filter(q => q.lessonVersionId === scope.lessonVersionId)}
          context={publishedPractice.context} source="published"
          view={leaf === 'collection' ? 'collection' : leaf === 'progress' ? 'progress' : leaf === 'practice-results' ? 'results' : 'practice'}
          assigned={challenge ? { assignment, challenge } : undefined} tutorials onBack={() => setQuery({})}
          collection={collection} catalogCollections={publishedCollections} theme={{ ...lesson.theme,
            scene: studentAsset(lesson.theme.scene)?.url, mascot: undefined, reward: undefined }}
          audio={player} speed={preferences.speed} resolveCue={(id, approvedId, version) => audioManifest.find(row =>
            row.id === id && (!approvedId || row.id === approvedId) && row.contentVersion === version &&
            (approvedClip(audioManifest, row, 'normal') || approvedClip(audioManifest, row, 'slow')))}
          resolveAsset={id => studentAsset(lesson.assets.find(ref => ref.id === id))?.url}
          links={<><ActionLink to={path} secondary>Back to lesson</ActionLink>
            <ActionLink to="/" secondary>Continue learning</ActionLink>
            {leaf !== 'collection' && <ActionLink to={path + '/collection'} secondary>My Collection</ActionLink>}</>} />}
  </>;
}
