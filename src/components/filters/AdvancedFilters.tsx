import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Filter, X, Star, Clock, ChefHat } from 'lucide-react';
import { useDialog } from '../../hooks/useDialog';
import { useFiltersStore } from '../../store/filters';
import { useTranslation } from '../../hooks/useTranslation';
import { cn } from '../../lib/utils';

// Cor por significado (pedido do Pedro, 13/12): fácil/rápido em verde, médio em âmbar,
// difícil/longo em vermelho, avaliação em amarelo. Fora de seleção: texto e fundo leves no tom;
// selecionado: cor cheia. O texto continua dizendo o que é (cor nunca é o único sinal).
type Tone = 'green' | 'amber' | 'red';
const TONE: Record<Tone, { idle: string; active: string; dot: string }> = {
  green: {
    idle: 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:bg-emerald-900/25 dark:text-emerald-200 dark:hover:bg-emerald-900/45',
    active: 'bg-emerald-600 text-white shadow-sm dark:bg-emerald-500 dark:text-emerald-950',
    dot: 'bg-emerald-500',
  },
  amber: {
    idle: 'bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-900/25 dark:text-amber-200 dark:hover:bg-amber-900/45',
    active: 'bg-amber-400 text-amber-950 shadow-sm dark:bg-amber-400 dark:text-amber-950',
    dot: 'bg-amber-400',
  },
  red: {
    idle: 'bg-rose-100 text-rose-800 hover:bg-rose-200 dark:bg-rose-900/25 dark:text-rose-200 dark:hover:bg-rose-900/45',
    active: 'bg-rose-600 text-white shadow-sm dark:bg-rose-500 dark:text-rose-950',
    dot: 'bg-rose-500',
  },
};

/** Cinco estrelas preenchidas até `value` (meia estrela quando a nota termina em ,5). */
function StarRow({ value, active }: { value: number; active: boolean }) {
  const on = active ? 'fill-amber-950 text-amber-950' : 'fill-amber-400 text-amber-500';
  const off = active ? 'text-amber-950/40' : 'text-amber-500/50';
  return (
    <span aria-hidden="true" className="flex flex-shrink-0 items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => {
        const fill = Math.max(0, Math.min(1, value - (n - 1)));
        return (
          <span key={n} className="relative h-3.5 w-3.5">
            <Star className={cn('absolute inset-0 h-3.5 w-3.5', off)} />
            {fill > 0 && (
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star className={cn('h-3.5 w-3.5', on)} />
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

export function AdvancedFilters() {
  const [isOpen, setIsOpen] = useState(false);
  const [dropdownPosition, setDropdownPosition] = useState<'left' | 'right'>('right');
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  
  const {
    difficulty,
    prepTimeRange,
    minRating,
    setDifficulty,
    setPrepTimeRange,
    setMinRating,
    resetFilters
  } = useFiltersStore();
  const t = useTranslation();

  const prepTimeOptions = [
    { value: 'quick', label: t.filters.prepTime.quick, max: 15, tone: 'green' as Tone },
    { value: 'medium', label: t.filters.prepTime.medium, max: 30, tone: 'amber' as Tone },
    { value: 'long', label: t.filters.prepTime.long, max: null, tone: 'red' as Tone }
  ];

  const difficultyOptions = [
    { value: 'easy', label: t.recipe.difficultyLevels.easy, tone: 'green' as Tone },
    { value: 'medium', label: t.recipe.difficultyLevels.medium, tone: 'amber' as Tone },
    { value: 'hard', label: t.recipe.difficultyLevels.hard, tone: 'red' as Tone }
  ];

  const ratingOptions = [
    { value: 4, label: '4+', ...t.filters.ratingLevels.good },
    { value: 4.5, label: '4.5+', ...t.filters.ratingLevels.great },
    { value: 5, label: '5', ...t.filters.ratingLevels.top }
  ];

  const hasActiveFilters = difficulty || prepTimeRange || minRating;

  // Calcular posição do dropdown baseado no espaço disponível
  useEffect(() => {
    if (isOpen && buttonRef.current) {
      const buttonRect = buttonRef.current.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const dropdownWidth = 384; // largura aproximada do dropdown
      const margin = 16; // margem de segurança
      
      // Se não há espaço suficiente à direita, posicionar à esquerda
      if (buttonRect.right + dropdownWidth + margin > viewportWidth) {
        setDropdownPosition('left');
      } else {
        setDropdownPosition('right');
      }
    }
  }, [isOpen]);

  // Fechar dropdown ao clicar fora
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current && 
        !dropdownRef.current.contains(event.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen]);

  // Esc fecha, o Tab fica dentro dos filtros e o foco volta ao botão que abriu.
  useDialog(dropdownRef, { onClose: () => setIsOpen(false), active: isOpen });

  return (
    <div className="relative">
      <motion.button
        ref={buttonRef}
        onClick={() => setIsOpen(!isOpen)}
        className={cn(
          "group flex items-center gap-2 px-3.5 py-2 rounded-full border transition-colors duration-200 whitespace-nowrap text-sm font-medium",
          hasActiveFilters
            ? "bg-emerald-50 border-emerald-500 text-emerald-700 dark:bg-emerald-900/30 dark:border-emerald-400 dark:text-emerald-300"
            : "bg-white border-slate-200 text-slate-700 hover:border-emerald-400 dark:bg-slate-700/60 dark:border-slate-600 dark:text-slate-100 dark:hover:border-emerald-400"
        )}
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.98 }}
        transition={{ duration: 0.2 }}
      >
        <Filter className={cn(
          "w-4 h-4 flex-shrink-0 transition-colors duration-200",
          "text-emerald-600 dark:text-emerald-400"
        )} />
        <span className="hidden sm:inline">{t.filters.advanced}</span>
        <span className="sm:hidden">{t.filters.short}</span>
        {hasActiveFilters && (
          <motion.span
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className="bg-emerald-600 dark:bg-emerald-500 text-white text-xs rounded-full min-w-[18px] h-[18px] px-1 flex items-center justify-center flex-shrink-0 font-medium"
          >
            {[difficulty, prepTimeRange, minRating].filter(Boolean).length}
          </motion.span>
        )}
      </motion.button>

      <AnimatePresence>
        {isOpen && (
          // No celular o painel abre como folha de baixo para cima (acima da barra de navegação),
          // rolando por dentro; antes ele descia pela página e ficava cortado atrás da barra.
          <motion.div
            key="filters-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-[60] bg-slate-900/40 backdrop-blur-[2px] sm:hidden"
            aria-hidden="true"
          />
        )}
        {isOpen && (
          <motion.div
            key="filters-panel"
            ref={dropdownRef}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.18 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="filters-dialog-title"
            className={cn(
              "bg-white dark:bg-slate-900 shadow-lg border border-slate-200 dark:border-slate-700 p-5 overflow-y-auto overscroll-contain",
              "fixed inset-x-0 bottom-0 z-[61] max-h-[85dvh] rounded-t-2xl pb-[calc(1.25rem+env(safe-area-inset-bottom))]",
              "sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-full sm:z-50 sm:mt-2 sm:max-h-[80vh] sm:w-96 sm:rounded-xl sm:pb-5",
              dropdownPosition === 'left' && "sm:right-0 sm:left-auto",
              dropdownPosition === 'right' && "sm:left-0 sm:right-auto"
            )}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 id="filters-dialog-title" className="font-semibold text-slate-800 dark:text-slate-100 text-sm">
                {t.filters.advanced}
              </h3>
              <motion.button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label={t.common.close}
                className="inline-flex h-10 w-10 items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
              >
                <X className="w-4 h-4" />
              </motion.button>
            </div>

            <div className="space-y-5">
              {/* Difficulty Filter */}
              <div className="space-y-2.5">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <ChefHat className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  {t.recipe.difficulty}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {difficultyOptions.map((option) => (
                    <motion.button
                      key={option.value}
                      type="button"
                      aria-pressed={difficulty === option.value}
                      onClick={() => setDifficulty(difficulty === option.value ? null : option.value)}
                      className={cn(
                        "inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-2 rounded-lg text-xs font-semibold transition-colors duration-150 text-center",
                        difficulty === option.value ? TONE[option.tone].active : TONE[option.tone].idle
                      )}
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                    >
                      {option.label}
                    </motion.button>
                  ))}
                </div>
              </div>

              {/* Prep Time Filter */}
              <div className="space-y-2.5">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <Clock className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  {t.recipe.prepTime}
                </label>
                <div className="space-y-1.5">
                  {prepTimeOptions.map((option) => (
                    <motion.button
                      key={option.value}
                      type="button"
                      aria-pressed={prepTimeRange === option.value}
                      onClick={() => setPrepTimeRange(prepTimeRange === option.value ? null : option.value)}
                      className={cn(
                        "flex w-full items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors duration-150 text-left",
                        prepTimeRange === option.value ? TONE[option.tone].active : TONE[option.tone].idle
                      )}
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.99 }}
                    >
                      <span aria-hidden="true" className={cn('h-2 w-2 flex-shrink-0 rounded-full', prepTimeRange === option.value ? 'bg-current' : TONE[option.tone].dot)} />
                      {option.label}
                    </motion.button>
                  ))}
                </div>
              </div>

              {/* Rating Filter */}
              <div className="space-y-2.5">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <Star className="w-4 h-4 fill-amber-400 text-amber-500" aria-hidden="true" />
                  {t.filters.minRating}
                </label>
                <div className="space-y-1.5">
                  {ratingOptions.map((option) => (
                    <motion.button
                      key={option.value}
                      type="button"
                      aria-pressed={minRating === option.value}
                      onClick={() => setMinRating(minRating === option.value ? null : option.value)}
                      className={cn(
                        "flex w-full items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors duration-150",
                        minRating === option.value ? TONE.amber.active : TONE.amber.idle
                      )}
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.99 }}
                    >
                      {/* Nota em destaque e as 5 estrelas preenchidas até ela (meia estrela no 4,5). */}
                      <span className="w-9 flex-shrink-0 font-display text-lg leading-none">{option.label}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold leading-tight">{option.title}</span>
                        <span className={cn('block text-xs leading-tight', minRating === option.value ? 'text-amber-950/80' : 'opacity-80')}>
                          {option.hint}
                        </span>
                      </span>
                      <StarRow value={option.value} active={minRating === option.value} />
                    </motion.button>
                  ))}
                </div>
              </div>

              {/* Reset Button */}
              {hasActiveFilters && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="pt-3 border-t border-slate-100 dark:border-slate-800"
                >
                  <motion.button
                    onClick={() => {
                      resetFilters();
                      setIsOpen(false);
                    }}
                    className="w-full px-3 py-2 bg-slate-50 text-slate-600 rounded-lg hover:bg-slate-100 transition-colors duration-150 dark:bg-slate-800/50 dark:text-slate-400 dark:hover:bg-slate-700/50 text-xs font-medium"
                    whileHover={{ scale: 1.01 }}
                    whileTap={{ scale: 0.99 }}
                  >
                    {t.filters.clearAll}
                  </motion.button>
                </motion.div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}