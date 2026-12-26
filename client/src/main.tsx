import { createRoot } from 'react-dom/client';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <main className="mx-auto grid min-h-dvh max-w-4xl content-center gap-4 px-6 py-16">
    <h1 className="text-5xl font-bold tracking-tight sm:text-7xl">Krikbuzz Live</h1>
    <p className="text-lg text-emerald-100">Live cricket scores are coming soon.</p>
  </main>,
);
