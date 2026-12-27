import { useState, type FormEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { fileToDataUrl } from '../lib/api';
import type { RecipeInput, RecipeRecommendation } from '../shared/types';

interface RecipeEditorModalProps {
  recipe?: RecipeRecommendation;
  onClose: () => void;
  onSave: (input: RecipeInput) => Promise<void>;
}

export function RecipeEditorModal({ recipe, onClose, onSave }: RecipeEditorModalProps) {
  const [title, setTitle] = useState(recipe?.title ?? '');
  const [description, setDescription] = useState(recipe?.description ?? '');
  const [servings, setServings] = useState(recipe?.original_servings ?? 2);
  const [prepMinutes, setPrepMinutes] = useState(recipe?.prep_minutes ?? 20);
  const [calories, setCalories] = useState(recipe?.calories_per_serving ?? 400);
  const [ingredients, setIngredients] = useState<RecipeInput['ingredients']>(
    recipe?.ingredients.map((ingredient) => ({ ...ingredient })) ?? [
      { name: '', quantity: 1, unit: 'piece' },
    ]
  );
  const [steps, setSteps] = useState(recipe?.steps.join('\n') ?? '');
  const [dietaryTags, setDietaryTags] = useState(recipe?.dietary_tags.join(', ') ?? '');
  const [image, setImage] = useState(recipe?.image ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const updateIngredient = (
    index: number,
    field: 'name' | 'quantity' | 'unit',
    value: string
  ) => {
    setIngredients((current) =>
      current.map((ingredient, currentIndex) =>
        currentIndex === index
          ? {
              ...ingredient,
              [field]: field === 'quantity' ? Number(value) || 0 : value,
            }
          : ingredient
      )
    );
  };

  const handleImage = async (file: File | undefined) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setError('Choose a JPEG, PNG, or WebP image up to 2 MB.');
      return;
    }
    try {
      setImage(await fileToDataUrl(file));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanIngredients = ingredients.map((ingredient) => ({
      name: ingredient.name.trim(),
      quantity: ingredient.quantity,
      unit: ingredient.unit.trim(),
    }));
    const cleanSteps = steps.split(/\r?\n/).map((step) => step.trim()).filter(Boolean);
    if (
      cleanIngredients.length === 0 ||
      cleanIngredients.some(
        (ingredient) =>
          !ingredient.name ||
          !ingredient.unit ||
          !Number.isFinite(ingredient.quantity) ||
          ingredient.quantity <= 0
      )
    ) {
      setError('Add a valid name, positive quantity, and unit for every ingredient.');
      return;
    }
    if (cleanSteps.length === 0) {
      setError('Add at least one cooking instruction.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({
        title: title.trim(),
        description: description.trim(),
        image: image || undefined,
        original_servings: servings,
        ingredients: cleanIngredients,
        steps: cleanSteps,
        prep_minutes: prepMinutes,
        calories_per_serving: calories,
        dietary_tags: dietaryTags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full rounded-xl border border-[#DCE5DD] px-3 py-2 text-sm focus:border-[#3D6B53] focus:outline-none';
  const labelClass = 'mb-1 block text-xs font-semibold text-[#3A4D41]';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#18241D]/35 p-4 backdrop-blur-[1px]">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="recipe-editor-title"
        className="max-h-[92vh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-2xl border border-[#DCE5DD] bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h2 id="recipe-editor-title" className="text-lg font-semibold text-[#18241D]">
            {recipe ? 'Edit your recipe' : 'Add a recipe'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1.5 text-[#54675B] hover:bg-[#F2F6F3]"
            aria-label="Close recipe editor"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {error ? (
          <p role="alert" className="rounded-lg bg-[#FDF2F2] px-3 py-2 text-sm text-[#8F2424]">
            {error}
          </p>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="recipe-name" className={labelClass}>Recipe name</label>
            <input
              id="recipe-name"
              required
              maxLength={120}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="recipe-description" className={labelClass}>Description</label>
            <textarea
              id="recipe-description"
              maxLength={2000}
              rows={2}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="recipe-servings" className={labelClass}>Original servings</label>
              <input
                id="recipe-servings"
                required
                type="number"
                min={1}
                max={20}
                step={1}
                value={servings}
                onChange={(event) => setServings(Number(event.target.value))}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="recipe-prep" className={labelClass}>Preparation time (min)</label>
              <input
                id="recipe-prep"
                required
                type="number"
                min={1}
                max={600}
                step={1}
                value={prepMinutes}
                onChange={(event) => setPrepMinutes(Number(event.target.value))}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="recipe-calories" className={labelClass}>Calories per serving</label>
              <input
                id="recipe-calories"
                required
                type="number"
                min={0}
                max={10000}
                step={1}
                value={calories}
                onChange={(event) => setCalories(Number(event.target.value))}
                className={inputClass}
              />
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className={labelClass}>Ingredients</legend>
            {ingredients.map((ingredient, index) => (
              <div key={index} className="grid grid-cols-[minmax(0,1fr)_5rem_6rem_auto] gap-2">
                <input
                  aria-label={`Ingredient ${index + 1} name`}
                  required
                  maxLength={100}
                  placeholder="Ingredient"
                  value={ingredient.name}
                  onChange={(event) => updateIngredient(index, 'name', event.target.value)}
                  className={inputClass}
                />
                <input
                  aria-label={`Ingredient ${index + 1} quantity`}
                  required
                  type="number"
                  min="0.001"
                  step="any"
                  value={ingredient.quantity}
                  onChange={(event) => updateIngredient(index, 'quantity', event.target.value)}
                  className={inputClass}
                />
                <input
                  aria-label={`Ingredient ${index + 1} unit`}
                  required
                  maxLength={32}
                  placeholder="Unit"
                  value={ingredient.unit}
                  onChange={(event) => updateIngredient(index, 'unit', event.target.value)}
                  className={inputClass}
                />
                <button
                  type="button"
                  aria-label={`Remove ingredient ${index + 1}`}
                  onClick={() =>
                    setIngredients((current) => current.filter((_, currentIndex) => currentIndex !== index))
                  }
                  className="rounded-lg p-2 text-[#829488] hover:bg-[#FDF2F2] hover:text-[#992929]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setIngredients((current) => [...current, { name: '', quantity: 1, unit: 'piece' }])
              }
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-[#3D6B53] hover:bg-[#EEF4EF]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add ingredient
            </button>
          </fieldset>

          <div>
            <label htmlFor="recipe-steps" className={labelClass}>Cooking instructions</label>
            <textarea
              id="recipe-steps"
              required
              rows={4}
              value={steps}
              onChange={(event) => setSteps(event.target.value)}
              placeholder="Enter one instruction per line"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="recipe-dietary-tags" className={labelClass}>Dietary tags</label>
            <input
              id="recipe-dietary-tags"
              value={dietaryTags}
              onChange={(event) => setDietaryTags(event.target.value)}
              placeholder="Vegetarian, Gluten Free"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="recipe-image" className={labelClass}>Optional image</label>
            <input
              id="recipe-image"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => void handleImage(event.target.files?.[0])}
              className="block w-full text-xs text-[#54675B] file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF4EF] file:px-3 file:py-2 file:font-medium file:text-[#2F5642]"
            />
            <p className="mt-1 text-[11px] text-[#64786B]">JPEG, PNG, or WebP · max 2 MB</p>
            {image ? (
              <button
                type="button"
                onClick={() => setImage('')}
                className="mt-2 cursor-pointer text-xs font-medium text-[#8F2424] hover:underline"
              >
                Remove current image
              </button>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full cursor-pointer rounded-xl bg-[#3D6B53] py-2.5 text-sm font-semibold text-white hover:bg-[#2F5642] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? 'Saving…' : recipe ? 'Save recipe' : 'Add recipe'}
          </button>
        </form>
      </section>
    </div>
  );
}
