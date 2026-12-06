import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Clock, Crown, Star, Heart, User, UtensilsCrossed } from 'lucide-react';
import { cn } from '../lib/utils';
import { useRecipesStore } from '../store/recipes';
import { useAuthStore } from '../store/auth';
import { useTranslation } from '../hooks/useTranslation';
import type { Recipe } from '../types/recipe';

export { RECIPE_PLACEHOLDER } from '../lib/recipe-image';
import { RECIPE_PLACEHOLDER } from '../lib/recipe-image';
import { recipePath } from '../lib/recipe-url';

interface RecipeCardProps {
  recipe: Recipe;
  /** Primeira foto da grade: baixa já e com prioridade (conteúdo principal de quem está logado). */
  priority?: boolean;
}

export function RecipeCard({ recipe, priority = false }: RecipeCardProps) {
  const navigate = useNavigate();
  const { favoriteRecipes, addToFavorites, removeFromFavorites } = useRecipesStore();
  const { isAuthenticated } = useAuthStore();
  const t = useTranslation();

  // Para dificuldade
  const difficultyTranslations = t.recipe.difficultyLevels;
  const translatedDifficulty =
    difficultyTranslations[recipe.difficulty as keyof typeof difficultyTranslations] ||
    recipe.difficulty;

  // Para categorias - mapear corretamente
  const categoryTranslations = t.categories;

  const getCategoryTranslation = (category: string) => {
    const categoryMap: { [key: string]: keyof typeof categoryTranslations } = {
      vegan: 'vegan',
      lowCarb: 'lowCarb',
      'low carb': 'lowCarb',
      highProtein: 'highProtein',
      'high protein': 'highProtein',
      glutenFree: 'glutenFree',
      'gluten free': 'glutenFree',
      vegetarian: 'vegetarian',
    };

    const normalizedCategory = category.toLowerCase().replace(/\s+/g, '');
    const mappedKey = Object.keys(categoryMap).find(
      (key) => key.toLowerCase().replace(/\s+/g, '') === normalizedCategory,
    );

    if (mappedKey) {
      return categoryTranslations[categoryMap[mappedKey]];
    }

    const directKey = category as keyof typeof categoryTranslations;
    return categoryTranslations[directKey] || category;
  };

  const translatedCategory = getCategoryTranslation(recipe.category);
  const isFavorite = favoriteRecipes.includes(recipe.id);
  // "Pop" do coração só quando a pessoa favorita (nunca ao carregar a página).
  const [pop, setPop] = React.useState(false);

  const handleFavoriteClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isAuthenticated) return;
    if (!isFavorite) setPop(true);

    try {
      if (isFavorite) {
        await removeFromFavorites(recipe.id);
      } else {
        await addToFavorites(recipe.id);
      }
    } catch (error) {
      console.error('Error toggling favorite:', error);
    }
  };

  const rated = !!recipe.rating && !!recipe.reviewCount;
  const difficultyTone =
    recipe.difficulty === 'hard'
      ? 'bg-red-500'
      : recipe.difficulty === 'medium'
        ? 'bg-accent'
        : 'bg-emerald-500';

  return (
    <div
      onClick={() => navigate(recipePath(recipe))}
      className="surface lift press group relative flex h-full cursor-pointer flex-col overflow-hidden"
    >
      {/* Foto em destaque, sem moldura; só a categoria e o favorito por cima. Enquanto a foto
          carrega aparece um tom neutro com um ícone discreto (a foto cobre os dois). */}
      <div className="relative aspect-[4/3] overflow-hidden bg-gray-100 dark:bg-slate-800">
        <UtensilsCrossed
          className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 text-gray-300 dark:text-slate-600"
          aria-hidden="true"
        />
        <img
          src={recipe.image || RECIPE_PLACEHOLDER}
          alt={recipe.title}
          loading={priority ? 'eager' : 'lazy'}
          // Atributo em minúsculas: o React 18 ainda não conhece fetchPriority e avisaria no console.
          {...({ fetchpriority: priority ? 'high' : 'auto' } as Record<string, string>)}
          decoding="async"
          className="media-zoom relative h-full w-full object-cover"
          onError={(e) => {
            // Imagem quebrada: troca pela ilustração local (uma vez, sem loop).
            const target = e.currentTarget;
            if (!target.src.endsWith(RECIPE_PLACEHOLDER)) target.src = RECIPE_PLACEHOLDER;
          }}
        />
        {/* Véu que dá profundidade à foto e destaca a categoria no hover. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/25 to-transparent opacity-0 transition-opacity duration-200 ease-out group-hover:opacity-100"
        />

        <span className="absolute bottom-3 left-3 inline-flex max-w-[60%] items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-gray-900 shadow-sm dark:bg-slate-900/90 dark:text-white">
          <span className="truncate">{translatedCategory}</span>
        </span>

        {recipe.premiumOnly && (
          <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-amber-950 shadow-sm">
            <Crown className="h-3.5 w-3.5" />
            {t.clientPremium.badge}
          </span>
        )}

        {/* Botão de favorito */}
        {isAuthenticated && (
          <button
            type="button"
            onClick={handleFavoriteClick}
            aria-label={isFavorite ? t.profileUi.unfavorite : t.profileUi.favorite}
            aria-pressed={isFavorite}
            className={cn(
              'absolute right-2.5 top-2.5 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/95 shadow-sm transition-[color,transform] duration-200 ease-out-expo motion-safe:hover:scale-110 motion-safe:active:scale-90 dark:bg-slate-900/90',
              isFavorite ? 'text-rose-500' : 'text-gray-500 hover:text-rose-500 dark:text-gray-400',
            )}
          >
            <Heart
              onAnimationEnd={() => setPop(false)}
              className={cn('h-4 w-4', isFavorite && 'fill-current', pop && 'motion-safe:animate-[nc-pop_0.3s_ease-out]')}
            />
          </button>
        )}
      </div>

      <div className="flex flex-grow flex-col px-5 pb-5 pt-4">
        <h3 className="line-clamp-2 font-display text-xl font-semibold leading-snug text-gray-900 dark:text-white">
          {/* Link de verdade (buscadores e "abrir em nova aba"); o clique no cartão todo continua valendo. */}
          <Link to={recipePath(recipe)} onClick={(e) => e.stopPropagation()} className="link-reveal transition-colors duration-200 group-hover:text-emerald-800 focus-visible:outline-none dark:group-hover:text-emerald-300">
            {recipe.title}
          </Link>
        </h3>

        <p className="mt-1.5 line-clamp-2 flex-grow text-sm leading-relaxed text-gray-600 dark:text-gray-300">{recipe.description}</p>

        {/* Uma linha: tempo, nível e nota (a nota só quando existe). */}
        <p className="tabular mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-700 dark:text-gray-200">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-4 w-4 text-gray-500 dark:text-gray-400" aria-hidden="true" />
            <span className="sr-only">{t.labels.time}:</span>
            {recipe.prepTime} min
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className={cn('h-2 w-2 rounded-full', difficultyTone)} aria-hidden="true" />
            <span className="sr-only">{t.labels.level}:</span>
            {translatedDifficulty}
          </span>
          {rated && (
            <span className="inline-flex items-center gap-1">
              <Star className="h-4 w-4 fill-amber-400 text-amber-400" aria-hidden="true" />
              <span className="sr-only">{t.labels.rating}:</span>
              {recipe.rating.toFixed(1)}
              {/* Quantas pessoas avaliaram: a nota sozinha não diz se é de 1 ou de 50. */}
              <span className="text-gray-500 dark:text-gray-400">
                ({(recipe.reviewCount === 1 ? t.recipe.reviewsOne : t.recipe.reviewsMany).replace('{n}', String(recipe.reviewCount))})
              </span>
            </span>
          )}
        </p>

        {recipe.authorName && (
          <p className="mt-3 flex items-center gap-2 border-t border-gray-200/70 pt-3 text-sm text-gray-600 dark:border-slate-700/60 dark:text-gray-300">
            <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-emerald-700 to-teal-700 text-white">
              {recipe.authorAvatarUrl ? (
                <img src={recipe.authorAvatarUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <User className="h-3.5 w-3.5" />
              )}
            </span>
            <span className="truncate">
              {t.recipe.by || 'Por'} <span className="font-medium text-gray-900 dark:text-white">{recipe.authorName}</span>
            </span>
          </p>
        )}
      </div>
    </div>
  );
}
