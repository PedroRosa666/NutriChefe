import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Clock, Crown, Star, Heart, User } from 'lucide-react';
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
}

export function RecipeCard({ recipe }: RecipeCardProps) {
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

  const handleFavoriteClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isAuthenticated) return;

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

  // Função para exibir rating ou texto "Sem avaliações" com tradução
  const displayRating = () => {
    const noReviewsLabel = t.recipe.noReviews;

    if (!recipe.rating || !recipe.reviewCount) {
      return noReviewsLabel;
    }

    return recipe.rating.toFixed(1);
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
      className="surface group relative flex h-full cursor-pointer flex-col overflow-hidden transition-[transform,box-shadow] duration-300 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-1 hover:shadow-[0_24px_48px_-24px_rgb(var(--nc-shadow)/0.4)]"
    >
      {/* Foto em destaque, sem moldura; só a categoria e o favorito por cima. */}
      <div className="relative overflow-hidden">
        <img
          src={recipe.image || RECIPE_PLACEHOLDER}
          alt={recipe.title}
          loading="lazy"
          decoding="async"
          className="aspect-[4/3] w-full bg-emerald-50 object-cover transition-transform duration-700 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04] dark:bg-slate-800"
          onError={(e) => {
            // Imagem quebrada: troca pela ilustração local (uma vez, sem loop).
            const target = e.currentTarget;
            if (!target.src.endsWith(RECIPE_PLACEHOLDER)) target.src = RECIPE_PLACEHOLDER;
          }}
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
              'absolute right-2.5 top-2.5 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/95 shadow-sm transition-[color,transform] duration-200 active:scale-90 dark:bg-slate-900/90',
              isFavorite ? 'text-rose-500' : 'text-gray-500 hover:text-rose-500 dark:text-gray-400',
            )}
          >
            <Heart className={cn('h-4 w-4 transition-transform', isFavorite && 'scale-110 fill-current')} />
          </button>
        )}
      </div>

      <div className="flex flex-grow flex-col px-5 pb-5 pt-4">
        <h3 className="line-clamp-2 font-display text-xl font-semibold leading-snug text-gray-900 dark:text-white">
          {/* Link de verdade (buscadores e "abrir em nova aba"); o clique no cartão todo continua valendo. */}
          <Link to={recipePath(recipe)} onClick={(e) => e.stopPropagation()} className="focus-visible:underline focus-visible:outline-none">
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
          <span className="inline-flex items-center gap-1">
            <Star className={cn('h-4 w-4', rated ? 'fill-amber-400 text-amber-400' : 'text-gray-400')} aria-hidden="true" />
            <span className="sr-only">{t.labels.rating}:</span>
            <span className={cn(!rated && 'text-gray-500 dark:text-gray-400')}>{displayRating()}</span>
            {/* Quantas pessoas avaliaram: a nota sozinha não diz se é de 1 ou de 50. */}
            {rated && (
              <span className="text-gray-500 dark:text-gray-400">
                ({(recipe.reviewCount === 1 ? t.recipe.reviewsOne : t.recipe.reviewsMany).replace('{n}', String(recipe.reviewCount))})
              </span>
            )}
          </span>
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
