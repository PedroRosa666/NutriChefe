import { ShieldAlert } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';

/** Selo de alergênico num registro do diário (mesma cor do selo de alergia da ficha). */
export function AllergenFlag({ allergen }: { allergen: string }) {
  const t = useTranslation();
  const label = t.allergenFlag.title.replace('{allergen}', allergen);
  return (
    <span
      title={label}
      className="inline-flex flex-shrink-0 items-center gap-1 rounded-full bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-800 dark:bg-red-900/40 dark:text-red-200"
    >
      <ShieldAlert className="h-3 w-3" aria-hidden="true" />
      <span aria-hidden="true">{allergen}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
