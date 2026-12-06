import React, { useEffect, useRef, useState, useId } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Star,
  Clock,
  ChefHat,
  Heart,
  Edit,
  Trash2,
  Edit2,
  X,
  PlusCircle,
  Check,
  Loader2,
  CookingPot,
  Copy,
} from 'lucide-react';
import { useAuthStore } from '../store/auth';
import { usePremiumStore } from '../store/premium';
import { useRecipesStore } from '../store/recipes';
import { useFoodsStore } from '../store/foods';
import { listFoods } from '../services/foods';
import { toISODate, useNutritionTrackingStore } from '../store/nutrition-tracking';
import { useToastStore } from '../store/toast';
import { EditRecipeForm } from './recipe/EditRecipeForm';
import { IngredientChecklist } from './recipe/IngredientChecklist';
import { CookingMode } from './recipe/CookingMode';
import { useShoppingListStore } from '../store/shopping-list';
import { scaleIngredient } from '../lib/ingredients';
import type { NutrientKey } from '../lib/recipe-nutrition';
import { createRecipe as createRecipeInDb } from '../services/database';
import { useNavigate } from 'react-router-dom';
import type { Recipe } from '../types/recipe';
import { cn } from '../lib/utils';
import { useDialog } from '../hooks/useDialog';
import { useTranslation } from '../hooks/useTranslation';
import { backdrop, modalPanel } from '../lib/motion';
import { confirmDialog } from '../store/confirm';
import { getRecipeAuthorStats } from '../services/care';
import { appLocale, countText } from '../lib/format';
import { markFeatureUsed } from '../lib/feature-usage';
import { FeatureTip } from './common/FeatureTip';

interface RecipeDetailsProps {
  recipe: Recipe;
  onClose: () => void;
}

export function RecipeDetails({ recipe, onClose: requestClose }: RecipeDetailsProps) {
  const fid = useId();
  // Durante a animação de saída o modal ainda está montado: um segundo Esc ou
  // clique não pode "voltar" de novo no histórico.
  const closedRef = useRef(false);
  const onClose = React.useCallback(() => {
    if (closedRef.current) return;
    closedRef.current = true;
    requestClose();
  }, [requestClose]);
  const [newReview, setNewReview] = useState({ rating: 5, comment: '' });

  // Com o modal aberto a página de trás não rola, e Esc fecha.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  const [editingReview, setEditingReview] = useState<{
    id: string;
    rating: number;
    comment: string;
  } | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [factor, setFactor] = useState(1);
  const [cooking, setCooking] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const navigate = useNavigate();

  // Título da aba com o nome da receita (links compartilhados e histórico ficam legíveis).
  useEffect(() => {
    const previous = document.title;
    document.title = `${recipe.title} · NutriChef`;
    return () => {
      document.title = previous;
    };
  }, [recipe.title]);

  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  // A receita tem o próprio Esc (efeito acima); o hook prende o foco e o devolve ao fechar.
  const recipeDialogRef = useRef<HTMLDivElement>(null);
  useDialog(recipeDialogRef);
  const logDialogRef = useRef<HTMLDivElement>(null);
  useDialog(logDialogRef, { onClose: () => setIsLogModalOpen(false), active: isLogModalOpen });
  // Texto livre para permitir "0,5" sem o campo pular para 1 durante a digitação.
  const [logServings, setLogServings] = useState('1');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [logging, setLogging] = useState(false);
  const [logDate, setLogDate] = useState(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  });

  const { user, isAuthenticated } = useAuthStore();
  const {
    favoriteRecipes,
    addToFavorites,
    removeFromFavorites,
    addReview,
    updateReview,
    deleteReview,
    deleteRecipe,
  } = useRecipesStore();
  const { addRecipeToLog } = useNutritionTrackingStore();
  const { showToast } = useToastStore();
  const t = useTranslation();

  const difficultyTranslations = t.recipe.difficultyLevels;
  const translatedDifficulty =
    difficultyTranslations[
      recipe.difficulty as keyof typeof difficultyTranslations
    ] || recipe.difficulty;

  // Tradução de categoria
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
  const isAuthor = user?.id === recipe.authorId;

  const handleAddToShopping = async () => {
    if (!user) {
      showToast(t.shopping.loginRequired, 'info');
      return;
    }
    try {
      await useShoppingListStore.getState().addSources([{ title: recipe.title, ingredients: ingredientLines, factor }]);
      showToast(t.shopping.added, 'success');
    } catch (error) {
      console.error('Error adding to shopping list:', error);
      showToast(t.shopping.error, 'error');
    }
  };

  const handleDuplicate = async () => {
    if (!user || duplicating) return;
    setDuplicating(true);
    try {
      // Alimento privado de outra pessoa não pode ser ligado na cópia (o banco recusa): a linha fica
      // só com o texto e, se a receita é calculada, aparece como pendente para a pessoa ligar outro.
      await useFoodsStore.getState().fetch();
      const catalog = useFoodsStore.getState().loaded ? useFoodsStore.getState().foods : await listFoods();
      const usable = new Set(catalog.filter((food) => food.owner_id === null || food.owner_id === user.id).map((food) => food.id));
      const copy = await createRecipeInDb({
        title: `${recipe.title} ${t.stats.copySuffix}`.slice(0, 200),
        description: recipe.description,
        image: recipe.image,
        prepTime: recipe.prepTime,
        difficulty: recipe.difficulty,
        category: recipe.category,
        ingredients: recipe.ingredients,
        // A cópia leva as linhas e o alimento ligado, sem os ids (o banco cria novos).
        ingredientRows: recipe.ingredientRows?.map((row) =>
          row.foodId && !usable.has(row.foodId)
            ? { ...row, id: undefined, foodId: null, foodName: null, grams: null, measureLabel: null }
            : { ...row, id: undefined }
        ),
        nutritionSource: recipe.nutritionSource,
        instructions: recipe.instructions,
        nutritionFacts: recipe.nutritionFacts,
        nutritionDeclared: recipe.nutritionDeclared,
        nutritionBasis: recipe.nutritionBasis,
        yieldServings: recipe.yieldServings,
        servingLabel: recipe.servingLabel,
        servingWeightG: recipe.servingWeightG,
        finalWeightG: recipe.finalWeightG,
        authorId: user.id,
      });
      await useRecipesStore.getState().refresh(copy.id);
      showToast(t.stats.duplicated, 'success');
      navigate(`/receita/${copy.id}`, { replace: true });
    } catch (error) {
      console.error('Error duplicating recipe:', error);
      showToast(t.care.errors.unknown, 'error');
    } finally {
      setDuplicating(false);
    }
  };

  const handleAddReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || submittingReview) return;

    setSubmittingReview(true);
    try {
      await addReview(recipe.id, {
        userId: user.id,
        userName: user.name,
        rating: newReview.rating,
        comment: newReview.comment,
        date: toISODate(new Date()),
      });
      setNewReview({ rating: 5, comment: '' });
    } catch (error) {
      console.error('Error adding review:', error);
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleUpdateReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReview) return;

    try {
      await updateReview(recipe.id, editingReview.id, {
        rating: editingReview.rating,
        comment: editingReview.comment,
      });
      setEditingReview(null);
    } catch (error) {
      console.error('Error updating review:', error);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    if (await confirmDialog(t.recipe.deleteReviewConfirm)) {
      try {
        await deleteReview(recipe.id, reviewId);
      } catch (error) {
        console.error('Error deleting review:', error);
      }
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    // Receita usada em planos: avisa que ela sai desses planos.
    const inPlans = await getRecipeAuthorStats()
      .then((rows) => rows.find((r) => r.recipe_id === recipe.id)?.in_plans ?? 0)
      .catch(() => 0);
    const message = inPlans ? countText(t.recipe.deleteInPlansConfirm, inPlans) : t.recipe.deleteConfirm;
    if (!(await confirmDialog(message))) return;
    setDeleting(true);
    try {
      await deleteRecipe(recipe.id);
      onClose();
    } catch (error) {
      // O store já mostra o toast de erro.
      console.error('Error deleting recipe:', error);
      setDeleting(false);
    }
  };

  const handleLogToDiary = async () => {
    const amount = parseFloat(logServings.replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast(t.profile.invalidServings, 'warning');
      return;
    }
    setLogging(true);
    try {
      await addRecipeToLog(recipe, amount, logDate);
      showToast(t.profile.loggedToDiary, 'success');
      setIsLogModalOpen(false);
      setLogServings('1');
    } catch (error) {
      console.error('Error logging recipe:', error);
      showToast(error instanceof Error && error.message ? error.message : t.profile.diaryError, 'error');
    } finally {
      setLogging(false);
    }
  };

  // Até uma casa decimal, sem ".0" sobrando ("104 kcal", "3,5 g").
  // Nutriente não informado pelo autor aparece como "—", nunca como zero.
  const unknown = new Set(recipe.unknownNutrients ?? []);
  const formatNutritionValue = (value: number, key: NutrientKey) =>
    unknown.has(key) ? '—' : Number(value || 0).toLocaleString(appLocale(), { maximumFractionDigits: 1 });
  // Linhas como o autor escreveu, com a observação de cada uma.
  const ingredientLines = recipe.ingredientRows?.length
    ? recipe.ingredientRows.map((row) => (row.note ? `${row.text} (${row.note})` : row.text))
    : recipe.ingredients;
  const perServingNote = recipe.servingLabel ? t.recipeInfo.perServingOf.replace('{label}', recipe.servingLabel) : t.recipeInfo.perServing;
  const nutritionNote = [
    recipe.nutritionStatus === 'unknown'
      ? t.recipeInfo.noValues
      : recipe.nutritionSource === 'ingredients'
        ? recipe.nutritionStatus === 'partial'
          ? t.recipeInfo.calcPartial
          : `${perServingNote} · ${t.recipeInfo.calculated}`
        : recipe.nutritionStatus === 'partial'
          ? t.recipeInfo.partial
          : recipe.nutritionBasis === 'legacy_unit'
            ? t.recipeInfo.legacyBasis
            : perServingNote,
    recipe.nutritionNeedsReview ? t.recipeInfo.needsReview : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const yieldText = recipe.yieldServings
    ? recipe.yieldServings === 1
      ? t.recipeInfo.yieldsOne
      : t.recipeInfo.yields.replace('{n}', recipe.yieldServings.toLocaleString(appLocale(), { maximumFractionDigits: 1 }))
    : null;

  // Função para formatar data
  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString(appLocale(), {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  };

  // Função para exibir rating com tradução
  const displayRating = () => {
    const noReviewsLabel = t.recipe.noReviews;
    const reviewSingular = t.recipe.reviewSingular;
    const reviewPlural = t.recipe.reviewPlural;

    if (recipe.rating === 0 || !recipe.rating || recipe.reviews.length === 0) {
      return noReviewsLabel;
    }

    const label = recipe.reviews.length === 1 ? reviewSingular : reviewPlural;
    return `${recipe.rating.toFixed(1)} (${recipe.reviews.length} ${label})`;
  };

  // Verificar se o usuário já avaliou esta receita
  const userReview = recipe.reviews.find((review) => review.userId === user?.id);
  // Visitante da demonstração não avalia (o banco recusa: avaliações aparecem para todos).
  const isVisitor = usePremiumStore((s) => s.isVisitor);
  const canAddReview = isAuthenticated && !userReview && !isVisitor;

  return (
    <>
      {/* Fundo translúcido: a home continua visível (desfocada) atrás da receita. */}
      <motion.div
        className="fixed inset-0 z-50 bg-slate-900/25 backdrop-blur-[3px] dark:bg-slate-950/40"
        variants={backdrop}
        initial="initial"
        animate="animate"
        exit="exit"
        aria-hidden="true"
      />
      <div ref={recipeDialogRef} className="fixed inset-0 z-50 overflow-y-auto overscroll-contain" role="dialog" aria-modal="true" aria-labelledby="recipe-dialog-title">
        <div
          className="min-h-[100dvh] flex justify-center sm:items-center sm:p-4 sm:py-8"
          onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
          <motion.div
            className="relative max-w-6xl w-full"
            variants={modalPanel}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            {/* No celular a receita ocupa a tela toda; a partir de sm vira janela com margem. */}
            <div className="min-h-[100dvh] bg-white dark:bg-gray-800 sm:min-h-0 sm:rounded-2xl shadow-2xl shadow-slate-900/10 sm:border border-gray-200 dark:border-gray-700 overflow-clip">
              {/* Cabeçalho com botão de fechar */}
              <div className="sticky top-0 z-10 flex items-center justify-between bg-white px-4 pt-3 pb-3 sm:px-6 sm:pt-5 sm:pb-4 md:px-8 border-b border-gray-200 dark:border-gray-800 dark:bg-gray-800">
                <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                  {t.recipe.recipe}
                </span>
                <button
                  onClick={onClose}
                  className="inline-flex items-center justify-center rounded-lg p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                  aria-label={t.common.close}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="px-4 pb-8 pt-4 sm:px-6 sm:pt-6 md:px-8">
                {/* GRID PRINCIPAL: no celular as duas colunas viram uma lista só (contents),
                    para o título aparecer no topo em vez de depois dos ingredientes. */}
                <div className="flex flex-col gap-5 md:grid md:grid-cols-2 md:gap-6">
                  {/* COLUNA ESQUERDA */}
                  <div className="contents md:block md:space-y-5">
                    <div className="relative order-first md:order-none">
                      <img
                        src={recipe.image || '/recipe-placeholder.svg'}
                        alt={recipe.title}
                        className="h-64 w-full rounded-2xl object-cover"
                        onError={(e) => {
                          const target = e.currentTarget;
                          if (!target.src.endsWith('/recipe-placeholder.svg')) target.src = '/recipe-placeholder.svg';
                        }}
                      />
                    </div>

                    {/* Autor: uma linha (antes, caixa verde com outra caixa dentro). */}
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-emerald-400 to-teal-600">
                        {recipe.authorAvatarUrl ? (
                          <img src={recipe.authorAvatarUrl} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <span className="text-xs font-bold text-white" aria-hidden="true">
                            {recipe.authorName
                              ?.split(' ')
                              .map((n) => n[0])
                              .slice(0, 2)
                              .join('')
                              .toUpperCase() || '?'}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 text-sm">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          <span className="font-normal text-slate-500 dark:text-slate-400">{t.recipe.author}: </span>
                          {recipe.authorName || t.recipe.authorFallbackName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {recipe.authorType === 'Nutritionist' ? t.profile.nutricionist : t.profile.client} · {t.recipe.postedOn}{' '}
                          {formatDate(recipe.createdAt)}
                        </p>
                      </div>
                    </div>

                    <IngredientChecklist
                      ingredients={ingredientLines}
                      yieldServings={recipe.yieldServings}
                      factor={factor}
                      onFactorChange={setFactor}
                      onAddToShopping={isAuthenticated ? handleAddToShopping : undefined}
                    />
                  </div>

                  {/* COLUNA DIREITA */}
                  <div className="contents md:block md:space-y-5">
                    {/* Título + ações */}
                    <div className="order-first flex justify-between items-start gap-3 md:order-none">
                      <div>
                        <h1 id="recipe-dialog-title" className="mb-3 text-2xl leading-tight text-gray-900 sm:text-3xl md:text-4xl dark:text-white">
                          {recipe.title}
                        </h1>
                        <div className="flex flex-wrap gap-2 items-center">
                          <span className="inline-flex items-center gap-2 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 px-3 py-1.5 text-sm font-semibold">
                            <ChefHat className="w-4 h-4" />
                            {translatedCategory}
                          </span>
                        </div>
                      </div>
                      <div className="flex gap-1.5">
                        {isAuthenticated && (
                          <button
                            onClick={() =>
                              isFavorite
                                ? removeFromFavorites(recipe.id)
                                : addToFavorites(recipe.id)
                            }
                            className={cn(
                              'p-2.5 rounded-full border text-base shadow-sm transition',
                              isFavorite
                                ? 'border-red-300 bg-red-50 text-red-500 dark:border-red-700/60 dark:bg-red-900/30'
                                : 'border-gray-200 bg-white text-gray-400 hover:text-red-500 hover:border-red-200 dark:bg-gray-900 dark:border-gray-700',
                            )}
                            aria-label={isFavorite ? t.profileUi.unfavorite : t.profileUi.favorite}
                            aria-pressed={isFavorite}
                            title={isFavorite ? t.profileUi.unfavorite : t.profileUi.favorite}
                          >
                            <Heart
                              className={cn(
                                'w-5 h-5',
                                isFavorite && 'fill-current',
                              )}
                            />
                          </button>
                        )}
                        {user?.type === 'Client' && (
                          <button
                            onClick={() => setIsLogModalOpen(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-2.5 border rounded-xl text-sm font-semibold transition duration-200 border-gray-200 bg-white text-gray-600 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 dark:bg-gray-900 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-emerald-900/20 dark:hover:border-emerald-700"
                            title={t.profile.addToDiary}
                          >
                            <PlusCircle className="w-5 h-5" />
                            {t.nav.diary}
                          </button>
                        )}
                        {isAuthor && (
                          <>
                            <button
                              onClick={handleDuplicate}
                              disabled={duplicating}
                              className="p-2.5 rounded-full border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 shadow-sm transition-colors disabled:opacity-60 dark:bg-gray-900 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                              title={t.stats.duplicate}
                              aria-label={t.stats.duplicate}
                            >
                              {duplicating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Copy className="w-4 h-4" />}
                            </button>
                            <button
                              onClick={() => setIsEditModalOpen(true)}
                              className="p-2.5 rounded-full border border-blue-200 bg-blue-50 text-blue-500 hover:bg-blue-100 shadow-sm transition-colors dark:bg-blue-900/30 dark:border-blue-700/60 dark:hover:bg-blue-900/50"
                              title={t.recipe.edit}
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            <button
                              onClick={handleDelete}
                              disabled={deleting}
                              className="p-2.5 rounded-full border border-red-200 bg-red-50 text-red-500 hover:bg-red-100 shadow-sm transition-colors dark:bg-red-900/30 dark:border-red-700/60 dark:hover:bg-red-900/50"
                              title={t.recipe.delete}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Tempo, nível e nota numa linha (como no cartão); no celular, logo abaixo do título. */}
                    <p className="order-first flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-700 md:order-none dark:text-slate-200">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                        <span className="sr-only">{t.labels.time}:</span>
                        {recipe.prepTime} min
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className={cn(
                            'h-2 w-2 rounded-full',
                            recipe.difficulty === 'easy' && 'bg-emerald-500',
                            recipe.difficulty === 'medium' && 'bg-amber-500',
                            recipe.difficulty === 'hard' && 'bg-rose-500',
                          )}
                        />
                        <span className="sr-only">{t.labels.level}:</span>
                        <span className="first-letter:uppercase">{translatedDifficulty}</span>
                      </span>
                      {!!recipe.rating && recipe.reviews.length > 0 && (
                        <span className="inline-flex items-center gap-1.5">
                          <Star className="h-4 w-4 fill-amber-400 text-amber-400" aria-hidden="true" />
                          <span className="tabular font-semibold">{recipe.rating.toFixed(1)}</span>
                          <span className="text-slate-500 dark:text-slate-400">
                            ({recipe.reviews.length} {recipe.reviews.length === 1 ? t.recipe.reviewSingular : t.recipe.reviewPlural})
                          </span>
                        </span>
                      )}
                    </p>

                    {/* Descrição: texto corrido, logo depois da linha de informações. */}
                    <p className="order-first text-base leading-relaxed text-slate-700 md:order-none dark:text-slate-200">{recipe.description}</p>

                    {/* Fatos nutricionais: colunas com divisória fina (sem caixas dentro de caixa). */}
                    <section aria-labelledby="recipe-nutrition-title">
                      <h3 id="recipe-nutrition-title" className="font-display text-xl text-gray-900 dark:text-white">
                        {t.recipe.nutritionFacts}
                      </h3>
                      <p className="mt-0.5 text-xs text-gray-600 dark:text-gray-400">{[yieldText, nutritionNote].filter(Boolean).join(' · ')}</p>
                      <dl className="mt-3 grid grid-cols-3 gap-y-3 sm:grid-cols-5">
                        {(['calories', 'protein', 'carbs', 'fat', 'fiber'] as const).map((key) => (
                          <div key={key} className="border-l border-slate-200/80 pl-3 dark:border-slate-700/70">
                            <dt className="text-xs text-gray-600 dark:text-gray-400">{t.profile.nutritionGoalsnames[key]}</dt>
                            <dd className="tabular text-lg font-semibold text-gray-900 dark:text-white">
                              {formatNutritionValue(recipe.nutritionFacts[key], key)}
                              <span className="ml-0.5 text-xs font-medium text-gray-500 dark:text-gray-400">{key === 'calories' ? 'kcal' : 'g'}</span>
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </section>

                    {recipe.instructions.length > 0 && (
                      <FeatureTip
                        tip="recipe_cooking"
                        text={t.tips.recipeCooking}
                        action={{
                          label: t.tips.recipeCookingAction,
                          onClick: () => {
                            setCooking(true);
                            markFeatureUsed(user?.id, 'cooking_mode');
                          },
                        }}
                      />
                    )}
                    {/* Instruções */}
                    <div>
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-display flex items-center gap-2 text-xl text-gray-900 dark:text-white">
                          {t.recipe.instructions}
                        </h3>
                        {recipe.instructions.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setCooking(true);
                              markFeatureUsed(user?.id, 'cooking_mode');
                            }}
                            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
                          >
                            <CookingPot className="h-4 w-4" />
                            {t.cooking.start}
                          </button>
                        )}
                      </div>

                      <ol className="space-y-3 max-h-80 overflow-y-auto pr-2">
                        {recipe.instructions.map((instruction, index) => (
                          <li
                            key={index}
                            className="flex items-start gap-3 text-sm text-gray-700 dark:text-gray-200 leading-relaxed"
                          >
                            <span className="flex-shrink-0 w-6 h-6 flex items-center justify-center rounded-lg bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 text-xs font-semibold mt-0.5">
                              {index + 1}
                            </span>
                            <span className="flex-1">{instruction}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  </div>
                </div>

                {/* ÁREA DE AVALIAÇÕES */}
                <div className="mt-10 space-y-6 border-t border-gray-100 dark:border-gray-800 pt-6">
                  {/* título + resumo */}
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                      <Star className="w-5 h-5 text-yellow-400" />
                      {t.recipe.reviews} ({recipe.reviews.length})
                    </h3>

                    <span className="text-sm text-gray-500 dark:text-gray-400">
                      {displayRating()}
                    </span>
                  </div>

                  {/* Formulário para adicionar nova avaliação */}
                  {canAddReview && (
                    <form
                      onSubmit={handleAddReview}
                      className={cn(
                        'rounded-xl p-4 space-y-3',
                        'bg-emerald-50/80 shadow-sm ring-1 ring-emerald-100',
                        'dark:bg-gray-900/50 dark:ring-emerald-500/30',
                      )}
                    >
                      <h4 className="text-lg font-medium text-gray-900 dark:text-gray-100">
                        {t.recipe.addReviewTitle}
                      </h4>

                      <div className="flex items-center gap-2">
                        <span className="text-base text-gray-700 dark:text-gray-300">
                          {t.recipe.rating}:
                        </span>
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() =>
                              setNewReview((prev) => ({
                                ...prev,
                                rating: star,
                              }))
                            }
                            aria-label={t.recipe.starsLabel.replace('{n}', String(star))}
                            aria-pressed={star <= newReview.rating}
                            className={cn(
                              'text-3xl transition-colors',
                              star <= newReview.rating
                                ? 'text-yellow-400'
                                : 'text-gray-300 dark:text-gray-600',
                            )}
                          >
                            ★
                          </button>
                        ))}
                      </div>

                      <textarea
                        value={newReview.comment}
                        onChange={(e) =>
                          setNewReview((prev) => ({
                            ...prev,
                            comment: e.target.value,
                          }))
                        }
                        placeholder={t.recipe.writeReview}
                        className="w-full p-3 rounded-lg text-base placeholder:text-gray-500 bg-white border border-gray-300 text-gray-900 dark:bg-gray-900 dark:border-gray-700 dark:text-gray-100"
                        rows={4}
                        required
                      />

                      <button
                        type="submit"
                        disabled={submittingReview}
                        className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 text-white text-base rounded-lg hover:bg-emerald-700 transition-colors font-semibold disabled:opacity-60"
                      >
                        {submittingReview && <Loader2 className="h-4 w-4 animate-spin" />}
                        {t.recipe.submitReview}
                      </button>
                    </form>
                  )}

                  {/* Formulário para editar avaliação */}
                  {editingReview && (
                    <form
                      onSubmit={handleUpdateReview}
                      className={cn(
                        'rounded-xl p-4 space-y-3',
                        'bg-blue-50/80 ring-1 ring-blue-200 shadow-sm',
                        'dark:bg-blue-900/30 dark:ring-0 dark:border dark:border-blue-700/70',
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="text-lg font-medium text-gray-900 dark:text-gray-100">
                          {t.recipe.editReviewTitle}
                        </h4>
                        <button
                          type="button"
                          onClick={() => setEditingReview(null)}
                          aria-label={t.common.close}
                          className="-m-2 inline-flex h-10 w-10 items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-base text-gray-700 dark:text-gray-300">
                          {t.recipe.reviewLabel}
                        </span>
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() =>
                              setEditingReview((prev) =>
                                prev ? { ...prev, rating: star } : null,
                              )
                            }
                            aria-label={t.recipe.starsLabel.replace('{n}', String(star))}
                            aria-pressed={star <= editingReview.rating}
                            className={cn(
                              'text-3xl transition-colors',
                              star <= editingReview.rating
                                ? 'text-yellow-400'
                                : 'text-gray-300 dark:text-gray-600',
                            )}
                          >
                            ★
                          </button>
                        ))}
                      </div>

                      <textarea
                        value={editingReview.comment}
                        onChange={(e) =>
                          setEditingReview((prev) =>
                            prev ? { ...prev, comment: e.target.value } : prev,
                          )
                        }
                        placeholder={t.recipe.writeReview}
                        className="w-full p-3 rounded-lg text-base placeholder:text-gray-500 bg-white border border-gray-300 text-gray-900 dark:bg-gray-900 dark:border-gray-700 dark:text-gray-100"
                        rows={4}
                        required
                      />

                      <div className="flex gap-2">
                        <button
                          type="submit"
                          className="px-5 py-2.5 bg-emerald-600 text-white text-base font-semibold rounded-lg hover:bg-emerald-700 transition-colors"
                        >
                          {t.common.save}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingReview(null)}
                          className="px-5 py-2.5 text-base rounded-lg transition-colors bg-gray-200 text-gray-700 hover:bg-gray-300 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                        >
                          {t.common.cancel}
                        </button>
                      </div>
                    </form>
                  )}

                  {!isAuthenticated && (
                    <p className="text-base text-gray-500 dark:text-gray-400">
                      {t.recipe.signInToReview}
                    </p>
                  )}

                  {/* Lista de avaliações */}
                  <div className="space-y-3">
                    {recipe.reviews.length === 0 ? (
                      <p className="text-base text-gray-500 dark:text-gray-400">
                        {t.recipe.noReviews}
                      </p>
                    ) : (
                      recipe.reviews.map((review) => {
                        const isUserReview = user?.id === review.userId;
                        return (
                          <div
                            key={review.id}
                            className={cn(
                              'rounded-xl p-4 flex flex-col gap-1',
                              'bg-gray-50 shadow-sm ring-1 ring-gray-200',
                              'dark:bg-gray-900/50 dark:ring-0 dark:border dark:border-gray-800',
                            )}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <p className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                                  {review.userName}
                                </p>
                                <p className="text-base text-gray-700 dark:text-gray-300">
                                  {review.comment}
                                </p>
                              </div>

                              <div className="flex flex-col items-end gap-2">
                                <div className="flex items-center">
                                  {[...Array(5)].map((_, i) => (
                                    <span
                                      key={i}
                                      className={cn(
                                        'text-xl',
                                        i < review.rating
                                          ? 'text-yellow-400'
                                          : 'text-gray-300 dark:text-gray-600',
                                      )}
                                    >
                                      ★
                                    </span>
                                  ))}
                                </div>

                                {isUserReview && (
                                  <div className="flex gap-1">
                                    <button
                                      onClick={() =>
                                        setEditingReview({
                                          id: review.id,
                                          rating: review.rating,
                                          comment: review.comment,
                                        })
                                      }
                                      className="p-1.5 rounded transition-colors text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-900/40"
                                      title={t.recipe.editReview}
                                    >
                                      <Edit2 className="w-4 h-4" />
                                    </button>
                                    <button
                                      onClick={() =>
                                        handleDeleteReview(review.id)
                                      }
                                      className="p-1.5 rounded transition-colors text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/40"
                                      title={t.recipe.deleteReview}
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>

                            <span className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                              {review.date}
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </div>


      {isLogModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div ref={logDialogRef} role="dialog" aria-modal="true" aria-labelledby="log-dialog-title" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-900">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="log-dialog-title" className="text-lg font-semibold text-gray-900 dark:text-white">
                  {t.profile.addToDiary}
                </h3>
                <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
                  {t.profile.addToDiaryHelper}
                </p>
              </div>
              <button
                onClick={() => setIsLogModalOpen(false)}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
                aria-label={t.common.close}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label htmlFor={`${fid}-1`} className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-200">
                  {t.profile.date}
                </label>
                <input id={`${fid}-1`}
                  type="date"
                  value={logDate}
                  onChange={(e) => setLogDate(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-emerald-500 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100"
                />
              </div>

              <div>
                <label htmlFor={`${fid}-2`} className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-200">
                  {t.profile.servings}
                </label>
                <input id={`${fid}-2`}
                  type="number"
                  min={0.1}
                  step={0.1}
                  value={logServings}
                  onChange={(e) => setLogServings(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-emerald-500 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100"
                />
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  {t.profile.perServingHint}
                </p>
              </div>
            </div>

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setIsLogModalOpen(false)}
                className="flex-1 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-200 dark:hover:bg-gray-900"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                onClick={handleLogToDiary}
                disabled={logging}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {logging ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                {t.profile.confirmAdd}
              </button>
            </div>
          </div>
        </div>
      )}

      <AnimatePresence>
        {cooking && (
          <CookingMode
            title={recipe.title}
            steps={recipe.instructions}
            ingredients={ingredientLines.map((i) => scaleIngredient(i, factor))}
            onClose={() => setCooking(false)}
          />
        )}
      </AnimatePresence>

      {isEditModalOpen && (
        <EditRecipeForm
          recipe={recipe}
          isOpen={isEditModalOpen}
          onClose={() => setIsEditModalOpen(false)}
        />
      )}
    </>
  );
}
