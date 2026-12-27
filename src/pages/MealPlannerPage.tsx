import { useEffect, useState, type FormEvent } from 'react';
import { Minus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import { notifySuccess } from '../lib/notifications';
import {
  RECIPE_INGREDIENT_ESTIMATE_NOTICE,
} from '../data/recipeIngredientEstimates';
import type {
  DayOfWeek,
  GroceryItem,
  MealPlanEntry,
  MealPlanInput,
  MealType,
  RecipeRecommendation,
} from '../shared/types';
import {
  calculateIngredientAvailability,
  calculateTotalCalories,
  clampRecipeServings,
  formatIngredientQuantity,
  formatIngredientUnit,
  resolveRecipeOriginalServings,
  resolveSelectedRecipeServings,
  type InventoryAmount,
  MAX_RECIPE_SERVINGS,
  MIN_RECIPE_SERVINGS,
} from '../lib/recipeServings';
import { ErrorBanner, LoadingRows, PageHeader } from '../components/UiPrimitives';

const DAYS: DayOfWeek[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
const MEAL_TYPES: MealType[] = ['Breakfast', 'Lunch', 'Dinner'];

export function MealPlannerPage() {
  const [meals, setMeals] = useState<MealPlanEntry[]>([]);
  const [recipes, setRecipes] = useState<RecipeRecommendation[]>([]);
  const [inventory, setInventory] = useState<GroceryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removingMealId, setRemovingMealId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modalSlot, setModalSlot] = useState<{ day: DayOfWeek; mealType: MealType } | null>(null);
  const [editingMealId, setEditingMealId] = useState<number | null>(null);
  const [selectedRecipeId, setSelectedRecipeId] = useState('');
  const [selectedServings, setSelectedServings] = useState(MIN_RECIPE_SERVINGS);
  const [title, setTitle] = useState('');
  const [calories, setCalories] = useState('420');
  const [notes, setNotes] = useState('');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [mealList, recipeList, groceries] = await Promise.all([
        api.getMeals(),
        api.getRecipes(),
        api.getGroceries(),
      ]);
      setMeals(mealList);
      setRecipes(recipeList);
      setInventory(groceries);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const selectedRecipe = recipes.find((recipe) => recipe.id === selectedRecipeId);
  const originalServings = selectedRecipe
    ? resolveRecipeOriginalServings(selectedRecipe.original_servings, selectedRecipe.servings)
    : MIN_RECIPE_SERVINGS;
  const servingsForRecipe = selectedRecipe
    ? resolveSelectedRecipeServings(
        selectedServings,
        selectedRecipe.original_servings,
        selectedRecipe.servings
      )
    : MIN_RECIPE_SERVINGS;
  const inventoryAmounts: InventoryAmount[] = inventory.map((item) => ({
    name: item.name,
    quantity: Number(item.quantity),
    unit: item.unit,
  }));
  const selectedAvailability = selectedRecipe
    ? selectedRecipe.ingredients.map((ingredient) => ({
        ...ingredient,
        ...calculateIngredientAvailability(
          ingredient,
          servingsForRecipe,
          originalServings,
          inventoryAmounts
        ),
      }))
    : [];
  const missingIngredients = selectedAvailability.filter(
    (ingredient) => ingredient.missingQuantity > 0
  );
  const totalRecipeCalories = selectedRecipe
    ? calculateTotalCalories(selectedRecipe.calories_per_serving, servingsForRecipe)
    : 0;

  const openModal = (
    day: DayOfWeek,
    mealType: MealType,
    meal?: MealPlanEntry
  ) => {
    const recipe = meal?.recipe_id
      ? recipes.find((candidate) => candidate.id === meal.recipe_id)
      : undefined;
    setModalSlot({ day, mealType });
    setEditingMealId(meal?.id ?? null);
    setSelectedRecipeId(recipe?.id ?? '');
    setSelectedServings(
      recipe
        ? resolveSelectedRecipeServings(
            meal?.servings,
            recipe.original_servings,
            recipe.servings
          )
        : MIN_RECIPE_SERVINGS
    );
    setTitle(recipe ? '' : meal?.title ?? '');
    setCalories(String(meal?.calories ?? 420));
    setNotes(meal?.notes ?? '');
    setError(null);
  };

  const handleRecipeChange = (recipeId: string) => {
    const recipe = recipes.find((candidate) => candidate.id === recipeId);
    setSelectedRecipeId(recipe?.id ?? '');
    setSelectedServings(
      recipe
        ? resolveRecipeOriginalServings(recipe.original_servings, recipe.servings)
        : MIN_RECIPE_SERVINGS
    );
    setTitle('');
    setCalories('420');
    setNotes('');
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!modalSlot || (!selectedRecipe && !title.trim())) return;

    const servings = selectedRecipe ? servingsForRecipe : MIN_RECIPE_SERVINGS;
    const input: MealPlanInput = {
      day_of_week: modalSlot.day,
      meal_type: modalSlot.mealType,
      title: selectedRecipe?.title ?? title.trim(),
      recipe_id: selectedRecipe?.id ?? null,
      servings,
      calories: selectedRecipe
        ? totalRecipeCalories
        : Math.max(0, Math.round(Number(calories) || 0)),
      notes: notes.trim() || (selectedRecipe ? `${selectedRecipe.match_percentage}% in stock` : ''),
    };

    setSaving(true);
    setError(null);
    try {
      const savedMeal = editingMealId
        ? await api.updateMeal(editingMealId, input)
        : await api.addMeal(input);
      notifySuccess(
        editingMealId
          ? `Meal updated: ${savedMeal.title}.`
          : `Meal scheduled successfully: ${savedMeal.title}.`,
        editingMealId ? `meal-updated-${savedMeal.id}` : `meal-scheduled-${savedMeal.id}`
      );
      setModalSlot(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (meal: MealPlanEntry) => {
    setRemovingMealId(meal.id);
    setError(null);
    try {
      await api.deleteMeal(meal.id);
      notifySuccess(`Meal removed: ${meal.title}.`, `meal-removed-${meal.id}`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRemovingMealId(null);
    }
  };

  const weeklyCalories = meals.reduce((sum, meal) => sum + (meal.calories || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Weekly Meal Planner"
        subtitle={`Plan breakfast, lunch, and dinner across the week. Total planned: ${weeklyCalories.toLocaleString()} kcal across ${meals.length} meals.`}
      />

      <p className="text-sm text-[#64786B]">
        Manual planning is active. Genetic Algorithm meal optimization is planned, but not yet
        implemented.
      </p>

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      {loading ? (
        <LoadingRows count={7} />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#E3EAE4] bg-white">
          <table className="w-full min-w-[820px] table-fixed border-collapse">
            <thead>
              <tr className="border-b border-[#E3EAE4] bg-[#F8FBF8] text-xs font-semibold text-[#54675B]">
                <th className="w-32 px-4 py-3 text-left">Day</th>
                {MEAL_TYPES.map((mealType) => (
                  <th key={mealType} className="px-4 py-3 text-left">
                    {mealType}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2EE]">
              {DAYS.map((day) => (
                <tr key={day} className="align-top">
                  <td className="px-4 py-3.5 text-sm font-semibold text-[#18241D]">{day}</td>
                  {MEAL_TYPES.map((mealType) => {
                    const slotMeals = meals.filter(
                      (meal) => meal.day_of_week === day && meal.meal_type === mealType
                    );
                    return (
                      <td key={mealType} className="border-l border-[#F2F6F3] px-3 py-3">
                        <div className="space-y-2">
                          {slotMeals.map((meal) => (
                            <div
                              key={meal.id}
                              className="group flex items-start justify-between gap-2 rounded-xl bg-[#F5F8F5] p-2.5"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold leading-snug text-[#18241D]">
                                  {meal.title}
                                </div>
                                <div className="mt-0.5 text-[11px] tabular-nums text-[#64786B]">
                                  {meal.servings} {meal.servings === 1 ? 'serving' : 'servings'}
                                  {meal.calories > 0
                                    ? ` · ${meal.calories.toLocaleString()} kcal`
                                    : ' · Custom'}
                                  {meal.notes ? ` · ${meal.notes}` : ''}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openModal(day, mealType, meal)}
                                  aria-label={`Edit ${meal.title}`}
                                  className="cursor-pointer p-1 text-[#829488] hover:text-[#224130]"
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(meal)}
                                  disabled={removingMealId === meal.id}
                                  aria-label={`Remove ${meal.title}`}
                                  className="shrink-0 cursor-pointer p-1 text-[#829488] hover:text-[#992929] disabled:opacity-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          ))}
                          <button
                            type="button"
                            onClick={() => openModal(day, mealType)}
                            className="inline-flex w-full cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-[#54675B] transition-colors hover:bg-[#EEF4EF] hover:text-[#224130]"
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                            Add {mealType.toLowerCase()}
                          </button>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modalSlot ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#18241D]/35 p-4 backdrop-blur-[1px]">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="meal-editor-title"
            className="max-h-[90vh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-2xl border border-[#DCE5DD] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="meal-editor-title" className="text-lg font-semibold text-[#18241D]">
                {editingMealId ? 'Edit scheduled meal' : 'Plan a meal'}
              </h2>
              <button
                type="button"
                onClick={() => setModalSlot(null)}
                className="cursor-pointer rounded-lg p-1.5 text-[#54675B] hover:bg-[#F2F6F3]"
                aria-label="Close meal editor"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="meal-day"
                    className="mb-1 block text-xs font-semibold text-[#3A4D41]"
                  >
                    Day
                  </label>
                  <select
                    id="meal-day"
                    value={modalSlot.day}
                    onChange={(event) =>
                      setModalSlot((current) =>
                        current ? { ...current, day: event.target.value as DayOfWeek } : current
                      )
                    }
                    className="w-full rounded-xl border border-[#DCE5DD] px-3 py-2 text-sm focus:border-[#3D6B53] focus:outline-none"
                  >
                    {DAYS.map((day) => (
                      <option key={day} value={day}>
                        {day}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="meal-type"
                    className="mb-1 block text-xs font-semibold text-[#3A4D41]"
                  >
                    Meal
                  </label>
                  <select
                    id="meal-type"
                    value={modalSlot.mealType}
                    onChange={(event) =>
                      setModalSlot((current) =>
                        current
                          ? { ...current, mealType: event.target.value as MealType }
                          : current
                      )
                    }
                    className="w-full rounded-xl border border-[#DCE5DD] px-3 py-2 text-sm focus:border-[#3D6B53] focus:outline-none"
                  >
                    {MEAL_TYPES.map((mealType) => (
                      <option key={mealType} value={mealType}>
                        {mealType}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="meal-recipe"
                  className="mb-1 block text-xs font-semibold text-[#3A4D41]"
                >
                  Choose from your recipes
                </label>
                <select
                  id="meal-recipe"
                  value={selectedRecipeId}
                  onChange={(event) => handleRecipeChange(event.target.value)}
                  className="w-full rounded-xl border border-[#DCE5DD] px-3 py-2 text-sm focus:border-[#3D6B53] focus:outline-none"
                >
                  <option value="">Custom meal</option>
                  {recipes.map((recipe) => (
                    <option key={recipe.id} value={recipe.id}>
                      {recipe.title}
                    </option>
                  ))}
                </select>
              </div>

              {selectedRecipe ? (
                <div className="space-y-4 rounded-xl border border-[#E3EAE4] bg-[#F8FBF8] p-4">
                  <div>
                    <h3 className="text-sm font-semibold text-[#18241D]">
                      {selectedRecipe.title}
                    </h3>
                    <p className="mt-1 text-xs text-[#64786B]">
                      Original recipe: {originalServings}{' '}
                      {originalServings === 1 ? 'serving' : 'servings'}
                      {selectedRecipe.match_percentage > 0
                        ? ` · ${selectedRecipe.match_percentage}% of ingredients matched`
                        : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E3EAE4] bg-white p-3">
                    <div>
                      <div className="text-xs font-semibold text-[#18241D]">Servings</div>
                      <div className="mt-0.5 text-xs text-[#64786B]">
                        {servingsForRecipe} {servingsForRecipe === 1 ? 'serving' : 'servings'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedServings((current) => clampRecipeServings(current - 1))
                        }
                        disabled={servingsForRecipe <= MIN_RECIPE_SERVINGS}
                        aria-label="Decrease servings"
                        className="rounded-lg border border-[#DCE5DD] p-2 text-[#2F5642] hover:bg-[#EEF4EF] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Minus className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <span className="w-7 text-center font-mono text-sm font-semibold tabular-nums text-[#18241D]">
                        {servingsForRecipe}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedServings((current) => clampRecipeServings(current + 1))
                        }
                        disabled={servingsForRecipe >= MAX_RECIPE_SERVINGS}
                        aria-label="Increase servings"
                        className="rounded-lg border border-[#DCE5DD] p-2 text-[#2F5642] hover:bg-[#EEF4EF] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-[#64786B]">Estimated total calories</div>
                      <div className="font-mono text-sm font-semibold tabular-nums text-[#2F5642]">
                        {totalRecipeCalories.toLocaleString()} kcal
                      </div>
                      <div className="text-[11px] text-[#64786B]">
                        {selectedRecipe.calories_per_serving} kcal per serving
                      </div>
                    </div>
                  </div>

                  <div>
                    <h4 className="mb-2 text-xs font-semibold text-[#18241D]">
                      Ingredients for {servingsForRecipe}{' '}
                      {servingsForRecipe === 1 ? 'serving' : 'servings'}
                    </h4>
                    <p className="mb-2 text-[11px] leading-relaxed text-[#64786B]">
                      {RECIPE_INGREDIENT_ESTIMATE_NOTICE}
                    </p>
                    <ul className="space-y-1.5">
                      {selectedAvailability.map((ingredient) => (
                        <li
                          key={ingredient.name}
                          className="flex justify-between gap-3 text-xs text-[#304638]"
                        >
                          <span className="capitalize">{ingredient.name}</span>
                          <span className="shrink-0 font-medium">
                            {formatIngredientQuantity(ingredient.requiredQuantity)}{' '}
                            {formatIngredientUnit(ingredient.requiredQuantity, ingredient.unit)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="border-t border-[#E3EAE4] pt-3">
                    <h4 className="mb-1.5 text-xs font-semibold text-[#18241D]">
                      Missing ingredients
                    </h4>
                    {missingIngredients.length === 0 ? (
                      <p className="text-xs text-[#236943]">All recipe ingredients are available.</p>
                    ) : (
                      <ul className="space-y-1 text-xs text-[#64786B]">
                        {missingIngredients.map((ingredient) => (
                          <li key={ingredient.name} className="capitalize">
                            {ingredient.name}: {formatIngredientQuantity(ingredient.missingQuantity)}{' '}
                            {formatIngredientUnit(ingredient.missingQuantity, ingredient.unit)} missing
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="custom-meal-title"
                      className="mb-1 block text-xs font-semibold text-[#3A4D41]"
                    >
                      Custom meal
                    </label>
                    <input
                      id="custom-meal-title"
                      required
                      maxLength={150}
                      type="text"
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      placeholder="e.g. Leftover quinoa salad"
                      className="w-full rounded-xl border border-[#DCE5DD] px-3 py-2 text-sm focus:border-[#3D6B53] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="custom-meal-calories"
                      className="mb-1 block text-xs font-semibold text-[#3A4D41]"
                    >
                      Estimated calories
                    </label>
                    <input
                      id="custom-meal-calories"
                      type="number"
                      min="0"
                      step="1"
                      value={calories}
                      onChange={(event) => setCalories(event.target.value)}
                      className="w-full rounded-xl border border-[#DCE5DD] px-3 py-2 font-mono text-sm tabular-nums focus:border-[#3D6B53] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="meal-notes"
                  className="mb-1 block text-xs font-semibold text-[#3A4D41]"
                >
                  Note
                </label>
                <input
                  id="meal-notes"
                  type="text"
                  maxLength={500}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Optional prep note"
                  className="w-full rounded-xl border border-[#DCE5DD] px-3 py-2 text-sm focus:border-[#3D6B53] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full cursor-pointer rounded-xl bg-[#3D6B53] py-2.5 text-sm font-semibold text-white hover:bg-[#2F5642] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving
                  ? 'Saving…'
                  : editingMealId
                    ? 'Save changes'
                    : 'Schedule meal'}
              </button>
            </form>
          </section>
        </div>
      ) : null}
    </div>
  );
}
