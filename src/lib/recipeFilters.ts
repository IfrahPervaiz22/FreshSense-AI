import type { RecipeRecommendation } from '../shared/types';
import {
  calculateIngredientAvailability,
  type InventoryAmount,
} from './recipeServings';

export interface RecipeFilterOptions {
  query: string;
  availableIngredient: string;
  dietaryTag: string;
  maxPrepMinutes: number | null;
}

function namesOverlap(left: string, right: string): boolean {
  const a = left.trim().toLowerCase();
  const b = right.trim().toLowerCase();
  return a.length > 0 && b.length > 0 && (a.includes(b) || b.includes(a));
}

export function filterRecipes(
  recipes: RecipeRecommendation[],
  filters: RecipeFilterOptions,
  inventory: InventoryAmount[]
): RecipeRecommendation[] {
  const query = filters.query.trim().toLowerCase();

  return recipes.filter((recipe) => {
    if (query && !recipe.title.toLowerCase().includes(query)) return false;

    if (
      filters.availableIngredient &&
      !recipe.ingredients.some(
        (ingredient) =>
          namesOverlap(ingredient.name, filters.availableIngredient) &&
          calculateIngredientAvailability(
            ingredient,
            recipe.original_servings,
            recipe.original_servings,
            inventory
          ).availableQuantity > 0
      )
    ) {
      return false;
    }

    if (
      filters.dietaryTag &&
      !recipe.dietary_tags.some(
        (tag) => tag.toLowerCase() === filters.dietaryTag.toLowerCase()
      )
    ) {
      return false;
    }
    if (filters.maxPrepMinutes !== null && recipe.prep_minutes > filters.maxPrepMinutes) {
      return false;
    }
    return true;
  });
}
