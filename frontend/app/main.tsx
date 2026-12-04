import { StrictMode, Suspense, lazy, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Link, NavLink, Outlet, Route, Routes, useLocation } from 'react-router';
import { asset } from '../content/assets';
import { Picture } from '../design/components';
import { LoadingState } from '../design/states';
import { CoursePage, Home, MissingPage, RewardsPage, UnitPage } from '../features/worlds/Worlds';
import { ExplorePage, LessonLayout, LessonPage } from '../features/lesson/Lesson';
import { MixedPage, ResultsPage } from '../features/practice/Practice';
import { ProfilePage } from '../features/profile/Profile';
import { StudentProvider, useStudent } from './student-state';
import '../design/styles.css';

const ReviewHome = import.meta.env.DEV ? lazy(() => import('../features/worlds/ReviewHome')) : null;
const AlphabetReview = import.meta.env.DEV ? lazy(() => import('../features/lesson/AlphabetReview')) : null;
const NumberReview = import.meta.env.DEV ? lazy(() => import('../features/lesson/NumberReview')) : null;
const StudioReview = import.meta.env.DEV ? lazy(() => import('../features/lesson/StudioReview')) : null;
const ColorWorldReview = import.meta.env.DEV ? lazy(() => import('../features/lesson/ColorWorldReview')) : null;
const StudentPractice = lazy(() => import('../features/practice/StudentPractice'));
const lessonPractice = <Suspense fallback={<LoadingState />}><StudentPractice /></Suspense>;

function Navigation() {
  const { active } = useStudent();
  return <header className="site-header"><div className="shell header-inner">
    <Link className="brand" to="/" aria-label="Mirona English, Learning Worlds">
      <Picture asset={asset('mark', 'branding')} /><span>Mirona <small>English</small></span>
    </Link>
    <nav className="navigation" aria-label="Student navigation">
      <NavLink end to="/">Learning Worlds</NavLink>{!import.meta.env.DEV && <NavLink to="/rewards">Rewards</NavLink>}
    </nav>
    <NavLink className="profile-link" to="/profile"><Picture asset={asset('milo', 'mascot')} alt="" />
      <span>{active?.displayName ?? 'Profile'}</span></NavLink>
  </div></header>;
}

function Shell() {
  const { pathname } = useLocation();
  const { active, audio } = useStudent();
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
    return audio.stop;
  }, [pathname, audio, active?.id]);
  useEffect(() => {
    window.addEventListener('pagehide', audio.stop);
    return () => window.removeEventListener('pagehide', audio.stop);
  }, [audio]);
  return <>
    <a className="skip-link" href="#main" onClick={event => { event.preventDefault(); main.current?.focus(); }}>Skip to content</a>
    <Navigation />
    <main className="shell page" id="main" tabIndex={-1} ref={main}><Outlet /></main>
    <footer className="shell footer">Mirona English · Learning Worlds</footer>
  </>;
}

function App() {
  return <Routes>
    <Route element={<Shell />}>
      <Route index element={ReviewHome ? <Suspense fallback={<LoadingState />}><ReviewHome /></Suspense> : <Home />} />
      <Route path="profile" element={<ProfilePage />} />
      <Route path="rewards" element={<RewardsPage />} />
      <Route path="courses/:courseSlug" element={<CoursePage />} />
      <Route path="courses/:courseSlug/units/:unitSlug" element={<UnitPage />} />
      <Route path="courses/:courseSlug/units/:unitSlug/lessons/:lessonSlug" element={<LessonLayout />}>
        <Route index element={<LessonPage />} />
        <Route path="explore" element={<ExplorePage />} />
        <Route path="mini-games" element={lessonPractice} />
        <Route path="mixed" element={<MixedPage />} />
        <Route path="practice" element={lessonPractice} />
        <Route path="practice-results" element={lessonPractice} />
        <Route path="skills" element={lessonPractice} />
        <Route path="mistakes" element={lessonPractice} />
        <Route path="collection" element={lessonPractice} />
        <Route path="progress" element={lessonPractice} />
        <Route path="results" element={<ResultsPage />} />
      </Route>
      {AlphabetReview && <Route path="review/alphabet-island" element={<Suspense fallback={<LoadingState />}><AlphabetReview /></Suspense>} />}
      {NumberReview && <Route path="review/number-express" element={<Suspense fallback={<LoadingState />}><NumberReview /></Suspense>} />}
      {StudioReview && <Route path="review/little-artist-studio" element={<Suspense fallback={<LoadingState />}><StudioReview /></Suspense>} />}
      {ColorWorldReview && <Route path="review/:world" element={<Suspense fallback={<LoadingState />}><ColorWorldReview /></Suspense>} />}
      <Route path="*" element={<MissingPage />} />
    </Route>
  </Routes>;
}

const root = document.getElementById('root');
if (!root) throw new Error('Mirona entry root is missing.');
createRoot(root).render(<StrictMode><HashRouter><StudentProvider><App /></StudentProvider></HashRouter></StrictMode>);
