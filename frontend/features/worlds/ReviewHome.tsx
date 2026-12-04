import { Link } from 'react-router';
import { useStudent } from '../../app/student-state';
import { reviewWorlds } from '../../content/review-worlds';
import './review-home.css';

export default function ReviewHome() {
  const { active } = useStudent();
  return <section className="review-home" aria-labelledby="learning-worlds">
    <header className="review-home-heading">
      <div><h1 id="learning-worlds">Learning Worlds</h1>
        <p>{active ? 'Hi, ' + active.displayName + '! Choose a lesson.' : 'Choose a lesson to practise on this device.'}</p></div>
      <a className="button primary" href="./#student">School sign-in</a>
    </header>
    <ul className="review-worlds">{reviewWorlds.map(world => <li key={world.slug}>
      <Link to={'/review/' + world.slug} className="review-world-card">
        <img src={world.image} alt="" />
        <span className="review-world-label"><strong>{world.title}</strong><span>{world.detail}</span></span>
        <span className="review-world-arrow" aria-hidden="true">›</span>
      </Link>
    </li>)}</ul>
  </section>;
}
