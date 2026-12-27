import { useEffect, useState } from 'react';
import { Clock, Minus, Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react';
import { api } from '../lib/api';
import { notifySuccess } from '../lib/notifications';
import {
  RECIPE_INGREDIENT_ESTIMATE_NOTICE,
  RECIPE_INGREDIENT_ESTIMATES,
} from '../data/recipeIngredientEstimates';
import { RECIPE_IMAGES } from '../data/recipeImages';
import type { GroceryItem, RecipeRecommendation } from '../shared/types';
import { RecipeEditorModal } from '../components/RecipeEditorModal';
import { filterRecipes } from '../lib/recipeFilters';
import {
  calculateIngredientAvailability,
  calculateTotalCalories,
  clampRecipeServings,
  formatIngredientQuantity,
  formatIngredientUnit,
  resolveRecipeOriginalServings,
  resolveSelectedRecipeServings,
  type IngredientAvailability,
  type InventoryAmount,
  MAX_RECIPE_SERVINGS,
  MIN_RECIPE_SERVINGS,
} from '../lib/recipeServings';
import { ErrorBanner, FreshImage, LoadingRows, PageHeader } from '../components/UiPrimitives';

const SERVINGS_STORAGE_KEY = 'freshsense-recipe-servings';

type AvailabilityRow = RecipeRecommendation['ingredients'][number] & IngredientAvailability;

function getRecipeIngredientEstimates(recipeId: string) {
  const ingredients = RECIPE_INGREDIENT_ESTIMATES[recipeId];
  if (!ingredients) {
    throw new Error(`Recipe "${recipeId}" is missing developer-maintained ingredient estimates.`);
  }
  return ingredients;
}

function normalizeStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function normalizeRecipe(recipe: RecipeRecommendation): RecipeRecommendation {
  if (
    !Number.isFinite(recipe.calories_per_serving) ||
    recipe.calories_per_serving < 0
  ) {
    throw new Error(`Recipe "${recipe.title}" has invalid calories per serving.`);
  }

  return {
    ...recipe,
    image: recipe.image || RECIPE_IMAGES[recipe.id],
    original_servings: resolveRecipeOriginalServings(
      recipe.original_servings,
      recipe.servings
    ),
    ingredients: (recipe.ingredients?.length
      ? recipe.ingredients
      : getRecipeIngredientEstimates(recipe.id)
    ).map((ingredient) => ({ ...ingredient })),
    dietary_tags: normalizeStringArray(recipe.dietary_tags),
    matched_ingredients: normalizeStringArray(recipe.matched_ingredients),
    expiring_matched_ingredients: normalizeStringArray(
      recipe.expiring_matched_ingredients
    ),
    missing_ingredients: normalizeStringArray(recipe.missing_ingredients),
    steps: normalizeStringArray(recipe.steps),
    is_user_created: recipe.is_user_created === true,
  };
}

function readSavedServings(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(SERVINGS_STORAGE_KEY);
    if (!raw) return {};

    const stored: unknown = JSON.parse(raw);
    if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return {};

    const servingsByRecipe: Record<string, number> = {};
    for (const [recipeId, servings] of Object.entries(stored as Record<string, unknown>)) {
      if (
        typeof servings === 'number' &&
        Number.isInteger(servings) &&
        servings >= MIN_RECIPE_SERVINGS &&
        servings <= MAX_RECIPE_SERVINGS
      ) {
        servingsByRecipe[recipeId] = servings;
      }
    }
    return servingsByRecipe;
  } catch (error) {
    console.warn('Could not restore saved recipe serving choices.', error);
    return {};
  }
}

export function RecipesPage() {
  const [recipes, setRecipes] = useState<RecipeRecommendation[]>([]);
  const [inventory, setInventory] = useState<GroceryItem[]>([]);
  const [servingsByRecipe, setServingsByRecipe] = useState<Record<string, number>>(readSavedServings);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'expiring' | 'ready'>('all');
  const [selected, setSelected] = useState<RecipeRecommendation | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [ingredientFilter, setIngredientFilter] = useState('');
  const [dietaryFilter, setDietaryFilter] = useState('');
  const [maxPrepMinutes, setMaxPrepMinutes] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<RecipeRecommendation | undefined>();

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, groceries] = await Promise.all([api.getRecipes(), api.getGroceries()]);
      setRecipes(list.map(normalizeRecipe));
      setInventory(groceries);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(SERVINGS_STORAGE_KEY, JSON.stringify(servingsByRecipe));
    } catch (error) {
      console.error('Could not save recipe serving choices.', error);
    }
  }, [servingsByRecipe]);

  const selectedServings = selected
    ? resolveSelectedRecipeServings(
        servingsByRecipe[selected.id],
        selected.original_servings,
        selected.servings
      )
    : MIN_RECIPE_SERVINGS;
  const totalCalories = selected
    ? calculateTotalCalories(selected.calories_per_serving, selectedServings)
    : 0;
  const inventoryAmounts: InventoryAmount[] = inventory.map((item) => ({
    name: item.name,
    quantity: Number(item.quantity),
    unit: item.unit,
  }));
  const dietaryOptions = [...new Set(recipes.flatMap((recipe) => recipe.dietary_tags))]
    .sort((left, right) => left.localeCompare(right));

  const getAvailabilityForRecipe = (
    recipe: RecipeRecommendation,
    servings: number
  ): AvailabilityRow[] => {
    const validServings = resolveSelectedRecipeServings(
      servings,
      recipe.original_servings,
      recipe.servings
    );
    return recipe.ingredients.map((ingredient) => ({
      ...ingredient,
      ...calculateIngredientAvailability(
        ingredient,
        validServings,
        recipe.original_servings,
        inventoryAmounts
      ),
    }));
  };

  const selectedAvailability = selected
    ? getAvailabilityForRecipe(selected, selectedServings)
    : [];
  const availableIngredients = selectedAvailability.filter(
    (ingredient) => ingredient.availableQuantity > 0
  );
  const missingIngredients = selectedAvailability.filter(
    (ingredient) => ingredient.missingQuantity > 0
  );
  const selectedMatchPercentage =
    selectedAvailability.length === 0
      ? 0
      : Math.round(
          (selectedAvailability.filter((ingredient) => ingredient.missingQuantity === 0).length /
            selectedAvailability.length) *
            100
        );

  const availabilityByRecipe = new Map(
    recipes.map((recipe) => [
      recipe.id,
      getAvailabilityForRecipe(
        recipe,
        resolveSelectedRecipeServings(
          servingsByRecipe[recipe.id],
          recipe.original_servings,
          recipe.servings
        )
      ),
    ])
  );

  const filteredRecipes = filterRecipes(
    recipes,
    {
      query: searchQuery,
      availableIngredient: ingredientFilter,
      dietaryTag: dietaryFilter,
      maxPrepMinutes: maxPrepMinutes ? Number(maxPrepMinutes) : null,
    },
    inventoryAmounts
  );
  const visible = filteredRecipes.filter((recipe) => {
    if (filterMode === 'expiring') return recipe.expiring_matched_ingredients.length > 0;
    if (filterMode === 'ready') {
      const rows = availabilityByRecipe.get(recipe.id) ?? [];
      const readyCount = rows.filter((ingredient) => ingredient.missingQuantity === 0).length;
      return rows.length > 0 && (readyCount / rows.length) * 100 >= 75;
    }
    return true;
  });

  const changeServings = (delta: number) => {
    if (!selected) return;
    setServingsByRecipe((current) => ({
      ...current,
      [selected.id]: clampRecipeServings(
        resolveSelectedRecipeServings(
          current[selected.id],
          selected.original_servings,
          selected.servings
        ) + delta
      ),
    }));
  };

  const handleAddMissing = async (
    recipe: RecipeRecommendation,
    servings: number = resolveRecipeOriginalServings(
      recipe.original_servings,
      recipe.servings
    )
  ) => {
    const availability = getAvailabilityForRecipe(recipe, servings);
    const missing = availability.filter((ingredient) => ingredient.missingQuantity > 0);
    if (missing.length === 0) return;

    try {
      for (const ing of missing) {
        await api.addShoppingItem({
          name: ing.name.charAt(0).toUpperCase() + ing.name.slice(1),
          category: 'Produce',
          quantity: Number(formatIngredientQuantity(ing.missingQuantity)),
          unit: formatIngredientUnit(ing.missingQuantity, ing.unit),
          estimated_cost: 3.99,
          source: 'recipe',
        });
      }
      notifySuccess(
        `Added ${missing.length} missing ingredient${missing.length === 1 ? '' : 's'} to your shopping list.`,
        'recipe-ingredients-added'
      );
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSaveRecipe = async (input: Parameters<typeof api.createRecipe>[0]) => {
    const saved = editingRecipe
      ? await api.updateRecipe(editingRecipe.id, input)
      : await api.createRecipe(input);
    notifySuccess(
      editingRecipe ? `Recipe updated: ${saved.title}.` : `Recipe added: ${saved.title}.`,
      `recipe-saved-${saved.id}`
    );
    setEditorOpen(false);
    setEditingRecipe(undefined);
    setSelected(null);
    await load();
  };

  const handleDeleteRecipe = async (recipe: RecipeRecommendation) => {
    if (!window.confirm(`Delete "${recipe.title}"? Any planned meals will be kept as custom meals.`)) {
      return;
    }
    try {
      await api.deleteRecipe(recipe.id);
      notifySuccess(`Recipe deleted: ${recipe.title}.`, `recipe-deleted-${recipe.id}`);
      if (selected?.id === recipe.id) setSelected(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Recipe Recommendations"
        subtitle="Ranked directly against your active SQLite inventory, prioritizing ingredients nearing expiry."
        action={
          <button
            type="button"
            onClick={() => {
              setEditingRecipe(undefined);
              setEditorOpen(true);
            }}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#3D6B53] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#2F5642]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add recipe
          </button>
        }
      />

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#E3EAE4] bg-white p-4 sm:grid-cols-2 xl:grid-cols-4">
        <label className="relative">
          <span className="sr-only">Search recipes by name</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#829488]" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search recipe name"
            className="w-full rounded-xl border border-[#DCE5DD] py-2 pl-9 pr-3 text-sm focus:border-[#3D6B53] focus:outline-none"
          />
        </label>
        <label>
          <span className="sr-only">Filter by available ingredient</span>
          <select
            value={ingredientFilter}
            onChange={(event) => setIngredientFilter(event.target.value)}
            className="w-full rounded-xl border border-[#DCE5DD] px-3 py-2 text-sm text-[#3A4D41] focus:border-[#3D6B53] focus:outline-none"
          >
            <option value="">Any available ingredient</option>
            {[...new Set(inventory.map((item) => item.name))].sort().map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Filter by dietary preference</span>
          <select
            value={dietaryFilter}
            onChange={(event) => setDietaryFilter(event.target.value)}
            className="w-full rounded-xl border border-[#DCE5DD] px-3 py-2 text-sm text-[#3A4D41] focus:border-[#3D6B53] focus:outline-none"
          >
            <option value="">Any dietary preference</option>
            {dietaryOptions.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
          </select>
        </label>
        <label>
          <span className="sr-only">Filter by maximum preparation time</span>
          <select
            value={maxPrepMinutes}
            onChange={(event) => setMaxPrepMinutes(event.target.value)}
            className="w-full rounded-xl border border-[#DCE5DD] px-3 py-2 text-sm text-[#3A4D41] focus:border-[#3D6B53] focus:outline-none"
          >
            <option value="">Any preparation time</option>
            {[15, 30, 45, 60].map((minutes) => (
              <option key={minutes} value={minutes}>{minutes} minutes or less</option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex items-center gap-1 p-1 bg-[#EAEFEA] rounded-xl w-fit">
        {[
          { id: 'all', label: 'All matches' },
          { id: 'expiring', label: 'Uses expiring items' },
          { id: 'ready', label: '75%+ in stock' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilterMode(tab.id as 'all' | 'expiring' | 'ready')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              filterMode === tab.id
                ? 'bg-white text-[#18241D] shadow-xs'
                : 'text-[#54675B] hover:text-[#18241D]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingRows count={6} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {visible.map((recipe) => {
            const rows = availabilityByRecipe.get(recipe.id) ?? [];
            const missingRows = rows.filter((ingredient) => ingredient.missingQuantity > 0);
            const inStockCount = rows.filter((ingredient) => ingredient.missingQuantity === 0).length;
            const cardServings = resolveSelectedRecipeServings(
              servingsByRecipe[recipe.id],
              recipe.original_servings,
              recipe.servings
            );

            return (
              <article
                key={recipe.id}
                className="bg-white border border-[#E3EAE4] rounded-2xl overflow-hidden flex flex-col justify-between hover:border-[#C2D2C5] transition-colors"
              >
              <div>
                <div className="aspect-[4/3] w-full overflow-hidden border-b border-[#EDF2EE]">
                  <FreshImage
                    src={recipe.image}
                    alt={recipe.title}
                    fallbackLabel={recipe.accent_label}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-5">
                  <div className="text-xs font-medium text-[#4A6857]">
                    {rows.length === 0
                      ? '0% in stock'
                      : `${Math.round((inStockCount / rows.length) * 100)}% in stock`}
                    {recipe.expiring_matched_ingredients.length > 0
                      ? ` · Uses ${recipe.expiring_matched_ingredients.length} expiring`
                      : ''}
                    {recipe.is_user_created ? ' · Your recipe' : ''}
                  </div>
                  <h2 className="mt-1.5 text-lg font-semibold text-[#18241D] leading-snug">
                    {recipe.title}
                  </h2>
                  <p className="mt-1.5 text-sm text-[#54675B] leading-relaxed line-clamp-2">
                    {recipe.description}
                  </p>

                  <div className="mt-4 flex items-center gap-4 text-xs text-[#64786B] font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      {recipe.prep_minutes}m
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" aria-hidden="true" />
                      {recipe.original_servings} serv
                    </span>
                    <span>{recipe.calories_per_serving} kcal</span>
                  </div>

                  {recipe.expiring_matched_ingredients.length > 0 ? (
                    <div className="mt-4 pt-3 border-t border-[#F0F4F1] text-xs text-[#8C5211]">
                      <span className="font-semibold">Priority rescue: </span>
                      <span className="capitalize">
                        {recipe.expiring_matched_ingredients.join(', ')}
                      </span>
                    </div>
                  ) : null}

                  <div className="mt-2.5 text-xs text-[#54675B]">
                    <span className="font-semibold text-[#2D3E34]">Missing: </span>
                    {missingRows.length === 0 ? (
                      <span className="text-[#236943]">None — ready to cook</span>
                    ) : (
                      <span className="capitalize">
                        {missingRows
                          .map((ingredient) => ingredient.name)
                          .join(', ')}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="px-5 pb-5 pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelected(recipe)}
                  className="flex-1 py-2 px-3 text-xs font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  View recipe
                </button>
                {missingRows.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => handleAddMissing(recipe, cardServings)}
                    className="py-2 px-3 text-xs font-medium text-[#224130] bg-[#EEF4EF] hover:bg-[#DFECE2] rounded-xl transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Shop missing
                  </button>
                ) : null}
              </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Recipe detail drawer/modal */}
      {selected ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#18241D]/35 backdrop-blur-[1px] p-4">
          <div className="bg-white border border-[#DCE5DD] rounded-2xl max-w-xl w-full max-h-[85vh] overflow-y-auto p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-[#4A6857]">
                  {`${selectedMatchPercentage}% matched`}{' '}
                  · {selected.prep_minutes} min ·{' '}
                  {selected.calories_per_serving} kcal/serving
                </div>
                <h2 className="mt-1 text-xl font-semibold text-[#18241D]">{selected.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-1.5 rounded-lg text-[#54675B] hover:bg-[#F2F6F3] cursor-pointer"
                aria-label="Close recipe"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="mt-2.5 text-sm text-[#54675B] leading-relaxed">{selected.description}</p>

            <section className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl bg-[#F4F7F4] border border-[#E3EAE4] p-4">
              <div>
                <h3 className="text-xs font-semibold text-[#18241D]">Servings</h3>
                <div className="mt-1 text-sm text-[#54675B]">
                  Original recipe: {selected.original_servings}{' '}
                  {selected.original_servings === 1 ? 'serving' : 'servings'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => changeServings(-1)}
                  disabled={selectedServings <= MIN_RECIPE_SERVINGS}
                  aria-label="Decrease servings"
                  className="p-2 rounded-lg border border-[#DCE5DD] bg-white text-[#2F5642] hover:bg-[#EEF4EF] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Minus className="w-4 h-4" aria-hidden="true" />
                </button>
                <span className="w-8 text-center text-sm font-semibold font-mono tabular-nums text-[#18241D]">
                  {selectedServings}
                </span>
                <button
                  type="button"
                  onClick={() => changeServings(1)}
                  disabled={selectedServings >= MAX_RECIPE_SERVINGS}
                  aria-label="Increase servings"
                  className="p-2 rounded-lg border border-[#DCE5DD] bg-white text-[#2F5642] hover:bg-[#EEF4EF] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="sm:text-right">
                <div className="text-xs text-[#64786B]">Total recipe calories</div>
                <div className="text-base font-semibold font-mono tabular-nums text-[#2F5642]">
                  {totalCalories.toLocaleString()} kcal
                </div>
                <div className="text-[11px] text-[#64786B]">
                  {selected.calories_per_serving} kcal per serving
                </div>
              </div>
            </section>

            <section className="mt-5 pt-4 border-t border-[#EDF2EE]">
              <p className="mb-3 text-xs leading-relaxed text-[#64786B]">
                {RECIPE_INGREDIENT_ESTIMATE_NOTICE}
              </p>
              <h3 className="text-xs font-semibold text-[#18241D] mb-2.5">
                Ingredients for {selectedServings}{' '}
                {selectedServings === 1 ? 'Serving' : 'Servings'}
              </h3>
              <ul className="space-y-3">
                {selectedAvailability.map((ingredient) => (
                  <li
                    key={ingredient.name}
                    className="rounded-xl border border-[#E3EAE4] bg-white p-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                      <span className="text-sm font-medium text-[#18241D] capitalize">
                        {ingredient.name}
                      </span>
                      <span className="text-xs font-medium text-[#2F5642]">
                        {formatIngredientQuantity(ingredient.requiredQuantity)}{' '}
                        {formatIngredientUnit(ingredient.requiredQuantity, ingredient.unit)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[#EDF2EE]">
              <div>
                <h3 className="text-xs font-semibold text-[#18241D] mb-2">Available in fridge</h3>
                <ul className="space-y-1 text-sm text-[#2D3E34]">
                  {availableIngredients.map((ingredient) => (
                    <li key={ingredient.name} className="capitalize">
                      {ingredient.name}: {formatIngredientQuantity(ingredient.availableQuantity)}{' '}
                      {formatIngredientUnit(ingredient.availableQuantity, ingredient.unit)} available of{' '}
                      {formatIngredientQuantity(ingredient.requiredQuantity)}{' '}
                      {formatIngredientUnit(ingredient.requiredQuantity, ingredient.unit)} required
                      {selected.expiring_matched_ingredients.includes(ingredient.name) ? (
                        <span className="text-xs text-[#8C5211] ml-1.5">(use soon)</span>
                      ) : null}
                    </li>
                  ))}
                  {availableIngredients.length === 0 ? (
                    <li className="text-sm text-[#64786B]">
                      No compatible quantities available.
                    </li>
                  ) : null}
                </ul>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-[#18241D] mb-2">Missing ingredients</h3>
                {missingIngredients.length === 0 ? (
                  <p className="text-sm text-[#236943]">All ingredients on hand.</p>
                ) : (
                  <ul className="space-y-1 text-sm text-[#64786B]">
                    {missingIngredients.map((ingredient) => (
                      <li key={ingredient.name} className="capitalize">
                        {ingredient.name}:{' '}
                        {formatIngredientQuantity(ingredient.missingQuantity)}{' '}
                        {formatIngredientUnit(ingredient.missingQuantity, ingredient.unit)} needed
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-[#EDF2EE]">
              <h3 className="text-xs font-semibold text-[#18241D] mb-2.5">Steps</h3>
              <ol className="space-y-2.5 text-sm text-[#2D3E34] list-decimal list-inside leading-relaxed">
                {selected.steps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              {selected.is_user_created ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRecipe(selected);
                      setEditorOpen(true);
                      setSelected(null);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#DCE5DD] px-4 py-2 text-xs font-semibold text-[#2F5642] hover:bg-[#EEF4EF]"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit recipe
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteRecipe(selected)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#F0D0D0] px-4 py-2 text-xs font-semibold text-[#8F2424] hover:bg-[#FDF2F2]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Delete
                  </button>
                </>
              ) : null}
              {missingIngredients.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    handleAddMissing(selected, selectedServings);
                    setSelected(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-[#224130] bg-[#EEF4EF] hover:bg-[#DFECE2] rounded-xl cursor-pointer"
                >
                  Add missing to shopping list
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {editorOpen ? (
        <RecipeEditorModal
          key={editingRecipe?.id ?? 'new-recipe'}
          recipe={editingRecipe}
          onClose={() => {
            setEditorOpen(false);
            setEditingRecipe(undefined);
          }}
          onSave={handleSaveRecipe}
        />
      ) : null}
    </div>
  );
}
