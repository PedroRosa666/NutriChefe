import { Link } from 'react-router-dom';
import { Home } from 'lucide-react';
import { useTranslation } from '../hooks/useTranslation';

/** Endereço que não existe. Erros de código têm a própria tela (RouteError -> ErrorScreen). */
export function NotFoundPage() {
  const t = useTranslation();

  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4 py-16">
      <div className="max-w-md text-center">
        <p className="tabular font-display text-7xl text-slate-300 dark:text-slate-700" aria-hidden="true">
          404
        </p>
        {/* O foco vai para o título ao trocar de página: sem anel em volta de um texto. */}
        <h1 className="mt-4 text-3xl text-slate-900 outline-none dark:text-white">{t.pages.notFoundTitle}</h1>
        <p className="mt-3 text-slate-600 dark:text-slate-300">{t.pages.notFoundText}</p>
        <Link
          to="/"
          className="press mt-8 inline-flex items-center justify-center gap-2 rounded-full bg-emerald-700 px-6 py-3 font-semibold text-white transition-colors hover:bg-emerald-800"
        >
          <Home className="h-5 w-5" aria-hidden="true" />
          {t.pages.home}
        </Link>
      </div>
    </div>
  );
}
