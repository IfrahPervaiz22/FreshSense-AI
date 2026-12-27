import type { RecipeIngredient } from '../shared/types';

// Developer-maintained culinary estimates; these are not verified measurements.
export const RECIPE_INGREDIENT_ESTIMATE_NOTICE =
  'Ingredient quantities are culinary estimates, not verified measurements. Calories use the recipe’s existing per-serving value and are not calculated from these estimates.';

export const RECIPE_INGREDIENT_ESTIMATES: Record<string, RecipeIngredient[]> = {
  'herb-quinoa-harvest-bowl': [
    { name: 'quinoa', quantity: 1, unit: 'cup' },
    { name: 'zucchini', quantity: 1, unit: 'piece' },
    { name: 'avocado', quantity: 1, unit: 'piece' },
    { name: 'baby spinach', quantity: 2, unit: 'cups' },
    { name: 'chickpeas', quantity: 1, unit: 'cup' },
    { name: 'lemon', quantity: 1, unit: 'piece' },
    { name: 'olive oil', quantity: 1, unit: 'tbsp' },
    { name: 'garlic', quantity: 2, unit: 'cloves' },
  ],
  'garden-greens-skillet-eggs': [
    { name: 'eggs', quantity: 4, unit: 'pieces' },
    { name: 'cherry tomatoes', quantity: 1, unit: 'cup' },
    { name: 'baby spinach', quantity: 2, unit: 'cups' },
    { name: 'sourdough bread', quantity: 2, unit: 'slices' },
    { name: 'basil', quantity: 5, unit: 'g' },
    { name: 'garlic', quantity: 2, unit: 'cloves' },
    { name: 'olive oil', quantity: 1, unit: 'tbsp' },
  ],
  'lemon-herb-chicken-plate': [
    { name: 'chicken breast', quantity: 300, unit: 'g' },
    { name: 'sweet potato', quantity: 2, unit: 'pieces' },
    { name: 'broccoli', quantity: 2, unit: 'cups' },
    { name: 'baby spinach', quantity: 2, unit: 'cups' },
    { name: 'lemon', quantity: 1, unit: 'piece' },
    { name: 'olive oil', quantity: 1, unit: 'tbsp' },
    { name: 'garlic', quantity: 2, unit: 'cloves' },
  ],
  'berry-greek-yogurt-parfait': [
    { name: 'greek yogurt', quantity: 1, unit: 'cup' },
    { name: 'strawberries', quantity: 0.5, unit: 'cup' },
    { name: 'blueberries', quantity: 0.5, unit: 'cup' },
    { name: 'rolled oats', quantity: 0.25, unit: 'cup' },
    { name: 'lemon', quantity: 1, unit: 'tsp' },
  ],
  'green-smoothie-oat-milk': [
    { name: 'baby spinach', quantity: 1, unit: 'cup' },
    { name: 'avocado', quantity: 0.5, unit: 'piece' },
    { name: 'strawberries', quantity: 0.5, unit: 'cup' },
    { name: 'blueberries', quantity: 0.5, unit: 'cup' },
    { name: 'oat milk', quantity: 1, unit: 'cup' },
  ],
  'creamy-garlic-spinach-pasta': [
    { name: 'pasta', quantity: 225, unit: 'g' },
    { name: 'baby spinach', quantity: 3, unit: 'cups' },
    { name: 'cherry tomatoes', quantity: 1.5, unit: 'cups' },
    { name: 'garlic', quantity: 3, unit: 'cloves' },
    { name: 'milk', quantity: 0.5, unit: 'cup' },
    { name: 'lemon', quantity: 1, unit: 'piece' },
    { name: 'olive oil', quantity: 1, unit: 'tbsp' },
  ],
  'avocado-sourdough-egg-toast': [
    { name: 'sourdough bread', quantity: 2, unit: 'slices' },
    { name: 'avocado', quantity: 0.5, unit: 'piece' },
    { name: 'eggs', quantity: 1, unit: 'piece' },
    { name: 'cherry tomatoes', quantity: 4, unit: 'pieces' },
    { name: 'lemon', quantity: 1, unit: 'tsp' },
    { name: 'basil', quantity: 2, unit: 'g' },
    { name: 'olive oil', quantity: 1, unit: 'tsp' },
  ],
  'roasted-veggie-chickpea-pan': [
    { name: 'chickpeas', quantity: 1.5, unit: 'cups' },
    { name: 'broccoli', quantity: 3, unit: 'cups' },
    { name: 'zucchini', quantity: 1.5, unit: 'pieces' },
    { name: 'cherry tomatoes', quantity: 1.5, unit: 'cups' },
    { name: 'olive oil', quantity: 2, unit: 'tbsp' },
    { name: 'garlic', quantity: 3, unit: 'cloves' },
    { name: 'lemon', quantity: 1, unit: 'piece' },
  ],
};
