import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { RECIPES } from '../test/fixtures/recipesData';
import { RECIPE_INGREDIENT_ESTIMATES } from '../data/recipeIngredientEstimates';
import { RECIPE_IMAGES } from '../data/recipeImages';
import type { RecipeIngredient } from '../shared/types';
import type { RecipeRecommendation } from '../shared/types';
import { filterRecipes } from './recipeFilters';
import {
  calculateIngredientAvailability,
  calculateTotalCalories,
  clampRecipeServings,
  convertCompatibleQuantity,
  formatIngredientQuantity,
  formatIngredientUnit,
  resolveRecipeOriginalServings,
  resolveSelectedRecipeServings,
  scaleIngredientQuantity,
} from './recipeServings';

test('scales quantities up from the recipe original servings', () => {
  assert.equal(scaleIngredientQuantity(1.5, 4, 2), 3);
});

test('scales quantities down from the recipe original servings', () => {
  assert.equal(scaleIngredientQuantity(3, 2, 6), 1);
});

test('scales from the unrounded base for 1, 2, 5, 10, and 20 servings', () => {
  const baseQuantity = 2;
  const baseServings = 2;
  const inventory = [{ name: 'Farm Eggs', quantity: 4, unit: 'pcs' }];
  const eggs: RecipeIngredient = { name: 'eggs', quantity: baseQuantity, unit: 'pieces' };
  for (const servings of [1, 2, 5, 10, 20]) {
    const availability = calculateIngredientAvailability(eggs, servings, baseServings, inventory);
    assert.equal(availability.requiredQuantity, servings);
    assert.equal(availability.missingQuantity, Math.max(0, servings - 4));
    assert.equal(calculateTotalCalories(390, servings), 390 * servings);
  }
});

test('supports recipes with different original serving counts', () => {
  assert.equal(scaleIngredientQuantity(3, 5, 3), 5);
  assert.equal(scaleIngredientQuantity(1, 20, 1), 20);
});

test('clamps selected servings to the supported range', () => {
  assert.equal(clampRecipeServings(0), 1);
  assert.equal(clampRecipeServings(21), 20);
  assert.equal(clampRecipeServings(Number.NaN), 1);
});

test('resolves initial servings from the recipe original or legacy API field', () => {
  const initialServings = resolveSelectedRecipeServings(undefined, undefined, 3);
  assert.equal(initialServings, 3);
  assert.equal(calculateTotalCalories(460, initialServings), 1380);
});

test('uses the valid original count when a saved serving value is missing or invalid', () => {
  assert.equal(resolveSelectedRecipeServings(null, 2), 2);
  assert.equal(resolveSelectedRecipeServings(0, 2), 2);
  assert.equal(resolveSelectedRecipeServings(21, 2), 2);
  assert.equal(resolveSelectedRecipeServings(Number.NaN, 2), 2);
});

test('falls back safely when both original and legacy serving data are invalid', () => {
  for (const value of [undefined, null, 0, Number.NaN, 21]) {
    assert.equal(resolveRecipeOriginalServings(value), 1);
    assert.equal(resolveSelectedRecipeServings(undefined, value), 1);
  }
});

test('preserves valid original, legacy, and selected serving counts', () => {
  assert.equal(resolveRecipeOriginalServings(5, 3), 5);
  assert.equal(resolveRecipeOriginalServings(undefined, 3), 3);
  assert.equal(resolveSelectedRecipeServings(10, 2), 10);
});

test('rejects invalid original serving counts', () => {
  assert.throws(() => scaleIngredientQuantity(1, 2, 0), RangeError);
});

test('calculates missing quantities instead of treating a name match as fully available', () => {
  const eggs: RecipeIngredient = { name: 'eggs', quantity: 2, unit: 'pieces' };
  const availability = calculateIngredientAvailability(eggs, 10, 2, [
    { name: 'Farm Eggs', quantity: 4, unit: 'pcs' },
  ]);

  assert.equal(availability.requiredQuantity, 10);
  assert.equal(availability.availableQuantity, 4);
  assert.equal(availability.missingQuantity, 6);
});

test('scales the avocado toast ingredients for 1, 3, 5, and 10 servings', () => {
  const recipe = RECIPES.find((item) => item.id === 'avocado-sourdough-egg-toast');
  assert.ok(recipe);
  assert.equal(recipe.original_servings, 1);

  const expected = [
    { servings: 1, bread: 2, avocado: 0.5, eggs: 1 },
    { servings: 3, bread: 6, avocado: 1.5, eggs: 3 },
    { servings: 5, bread: 10, avocado: 2.5, eggs: 5 },
    { servings: 10, bread: 20, avocado: 5, eggs: 10 },
  ];
  for (const scenario of expected) {
    assert.equal(
      scaleIngredientQuantity(2, scenario.servings, recipe.original_servings),
      scenario.bread
    );
    assert.equal(
      scaleIngredientQuantity(0.5, scenario.servings, recipe.original_servings),
      scenario.avocado
    );
    assert.equal(
      scaleIngredientQuantity(1, scenario.servings, recipe.original_servings),
      scenario.eggs
    );
  }
});

test('scales ingredients correctly for recipes with different original serving counts', () => {
  const pasta = RECIPES.find((item) => item.id === 'creamy-garlic-spinach-pasta');
  assert.ok(pasta);
  assert.equal(pasta.original_servings, 3);
  const originalPastaQuantity = pasta.ingredients.find((ingredient) => ingredient.name === 'pasta');
  assert.ok(originalPastaQuantity);

  for (const servings of [1, 3, 5, 10]) {
    assert.equal(
      scaleIngredientQuantity(
        originalPastaQuantity.quantity,
        servings,
        pasta.original_servings
      ),
      originalPastaQuantity.quantity * (servings / pasta.original_servings)
    );
  }
});

test('scales every predefined ingredient at 1, 3, 5, and 10 servings', () => {
  for (const recipe of RECIPES) {
    for (const ingredient of recipe.ingredients) {
      for (const servings of [1, 3, 5, 10]) {
        const expected =
          ingredient.quantity * (servings / recipe.original_servings);
        const actual = scaleIngredientQuantity(
          ingredient.quantity,
          servings,
          recipe.original_servings
        );
        assert.ok(Math.abs(actual - expected) < 1e-10);
      }
    }
  }
});

test('uses the scaled estimated amount when calculating shopping shortfalls', () => {
  const toast = RECIPES.find((item) => item.id === 'avocado-sourdough-egg-toast');
  assert.ok(toast);
  const eggs = toast.ingredients.find((ingredient) => ingredient.name === 'eggs');
  assert.ok(eggs);
  const availability = calculateIngredientAvailability(eggs, 10, toast.original_servings, [
    { name: 'Farm Eggs', quantity: 4, unit: 'pieces' },
  ]);

  assert.equal(availability.requiredQuantity, 10);
  assert.equal(availability.missingQuantity, 6);
});

test('converts compatible units and ignores incompatible inventory units', () => {
  assert.equal(convertCompatibleQuantity(1, 'kg', 'g'), 1000);
  assert.equal(convertCompatibleQuantity(4, 'pcs', 'cup'), null);
});

test('formats estimated quantities without floating-point noise', () => {
  assert.equal(formatIngredientQuantity(0.500001), '0.5');
  assert.equal(formatIngredientQuantity(1.500001), '1.5');
  assert.equal(formatIngredientQuantity(100.000001), '100');
  assert.equal(formatIngredientQuantity(0.333333), '0.333');
  assert.equal(formatIngredientUnit(1, 'pieces'), 'piece');
  assert.equal(formatIngredientUnit(0.5, 'piece'), 'piece');
  assert.equal(formatIngredientUnit(1.5, 'piece'), 'pieces');
  assert.equal(formatIngredientUnit(2, 'cup'), 'cups');
});

test('every recipe has developer-maintained ingredient estimates and original servings', () => {
  assert.equal(RECIPES.length, 8);
  for (const recipe of RECIPES) {
    assert.ok(recipe.original_servings > 0);
    assert.ok(recipe.steps.length > 0);
    assert.ok(recipe.ingredients.length > 0);
    assert.deepEqual(recipe.ingredients, RECIPE_INGREDIENT_ESTIMATES[recipe.id]);
    assert.ok(
      recipe.ingredients.every(
        (ingredient) =>
          Number.isFinite(ingredient.quantity) &&
          ingredient.quantity > 0 &&
          ingredient.unit.trim().length > 0
      )
    );
  }
});

test('configured recipe image paths exist in public assets', () => {
  assert.equal(Object.keys(RECIPE_IMAGES).length, RECIPES.length);
  for (const recipe of RECIPES) {
    assert.ok(RECIPE_IMAGES[recipe.id], `Missing image mapping for ${recipe.title}`);
  }
  for (const [recipeId, imagePath] of Object.entries(RECIPE_IMAGES)) {
    assert.ok(RECIPES.some((recipe) => recipe.id === recipeId));
    assert.ok(imagePath.startsWith('/images/recipes/'));
    assert.ok(existsSync(join(process.cwd(), 'public', imagePath.slice(1))));
  }
});

test('filters recipes by name, in-stock ingredients, dietary tag, and preparation time', () => {
  const baseRecipe: RecipeRecommendation = {
    ...RECIPES[0],
    matched_ingredients: [],
    expiring_matched_ingredients: [],
    missing_ingredients: [],
    match_percentage: 0,
    priority_score: 0,
    is_user_created: false,
  };
  const recipes: RecipeRecommendation[] = [
    {
      ...baseRecipe,
      id: 'quick-vegan',
      title: 'Quick Green Bowl',
      prep_minutes: 15,
      dietary_tags: ['Vegan'],
      ingredients: [{ name: 'baby spinach', quantity: 1, unit: 'cup' }],
    },
    {
      ...baseRecipe,
      id: 'slow-dairy',
      title: 'Berry Yogurt Bowl',
      prep_minutes: 35,
      dietary_tags: ['Vegetarian'],
      ingredients: [{ name: 'greek yogurt', quantity: 1, unit: 'cup' }],
    },
  ];
  const inventory = [{ name: 'Fresh baby spinach', quantity: 1, unit: 'cup' }];

  assert.deepEqual(
    filterRecipes(recipes, { query: 'green', availableIngredient: '', dietaryTag: '', maxPrepMinutes: null }, inventory)
      .map((recipe) => recipe.id),
    ['quick-vegan']
  );
  assert.deepEqual(
    filterRecipes(recipes, { query: '', availableIngredient: 'spinach', dietaryTag: '', maxPrepMinutes: null }, inventory)
      .map((recipe) => recipe.id),
    ['quick-vegan']
  );
  assert.deepEqual(
    filterRecipes(recipes, { query: '', availableIngredient: '', dietaryTag: 'Vegan', maxPrepMinutes: null }, inventory)
      .map((recipe) => recipe.id),
    ['quick-vegan']
  );
  assert.deepEqual(
    filterRecipes(recipes, { query: '', availableIngredient: '', dietaryTag: '', maxPrepMinutes: 20 }, inventory)
      .map((recipe) => recipe.id),
    ['quick-vegan']
  );
});

test('scales ingredients and calories for a user-created recipe', () => {
  const originalServings = 2;
  const originalIngredient = { name: 'beans', quantity: 1.5, unit: 'cups' };
  for (const selectedServings of [1, 2, 5, 10]) {
    assert.equal(
      scaleIngredientQuantity(
        originalIngredient.quantity,
        selectedServings,
        originalServings
      ),
      originalIngredient.quantity * (selectedServings / originalServings)
    );
    assert.equal(calculateTotalCalories(325, selectedServings), 325 * selectedServings);
  }
});
