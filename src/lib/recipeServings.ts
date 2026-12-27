import type { RecipeIngredient } from '../shared/types';

export const MIN_RECIPE_SERVINGS = 1;
export const MAX_RECIPE_SERVINGS = 20;

function isValidRecipeServings(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_RECIPE_SERVINGS &&
    value <= MAX_RECIPE_SERVINGS
  );
}

export function resolveRecipeOriginalServings(original: unknown, legacy?: unknown): number {
  if (isValidRecipeServings(original)) return original;
  if (isValidRecipeServings(legacy)) return legacy;
  return MIN_RECIPE_SERVINGS;
}

export function resolveSelectedRecipeServings(
  selected: unknown,
  original: unknown,
  legacy?: unknown
): number {
  return isValidRecipeServings(selected)
    ? selected
    : resolveRecipeOriginalServings(original, legacy);
}

export interface InventoryAmount {
  name: string;
  quantity: number;
  unit: string;
}

export interface IngredientAvailability {
  requiredQuantity: number;
  availableQuantity: number;
  missingQuantity: number;
}

const UNIT_ALIASES: Record<string, string> = {
  pc: 'piece',
  pcs: 'piece',
  pieces: 'piece',
  each: 'piece',
  ea: 'piece',
  unit: 'piece',
  units: 'piece',
  item: 'piece',
  items: 'piece',
  egg: 'piece',
  eggs: 'piece',
  cloves: 'clove',
  grams: 'g',
  gram: 'g',
  kilograms: 'kg',
  kilogram: 'kg',
  milligrams: 'mg',
  milligram: 'mg',
  ounce: 'oz',
  ounces: 'oz',
  pound: 'lb',
  pounds: 'lb',
  lbs: 'lb',
  milliliter: 'ml',
  milliliters: 'ml',
  millilitre: 'ml',
  millilitres: 'ml',
  liter: 'l',
  liters: 'l',
  litre: 'l',
  litres: 'l',
  teaspoon: 'tsp',
  teaspoons: 'tsp',
  tablespoon: 'tbsp',
  tablespoons: 'tbsp',
  cups: 'cup',
  'fluid ounce': 'fl oz',
  'fluid ounces': 'fl oz',
  floz: 'fl oz',
  pint: 'pt',
  pints: 'pt',
  quart: 'qt',
  quarts: 'qt',
  gallon: 'gal',
  gallons: 'gal',
  cartons: 'carton',
  cans: 'can',
  bunches: 'bunch',
  clamshells: 'clamshell',
  slices: 'slice',
  loaves: 'loaf',
  bottles: 'bottle',
  jars: 'jar',
  bags: 'bag',
  heads: 'head',
  bulbs: 'bulb',
  mediums: 'medium',
  larges: 'large',
};

const UNIT_FACTORS: Record<string, { group: string; factor: number }> = {
  piece: { group: 'count', factor: 1 },
  g: { group: 'mass', factor: 1 },
  kg: { group: 'mass', factor: 1000 },
  mg: { group: 'mass', factor: 0.001 },
  oz: { group: 'mass', factor: 28.349523125 },
  lb: { group: 'mass', factor: 453.59237 },
  ml: { group: 'volume', factor: 1 },
  l: { group: 'volume', factor: 1000 },
  tsp: { group: 'volume', factor: 4.92892159375 },
  tbsp: { group: 'volume', factor: 14.78676478125 },
  cup: { group: 'volume', factor: 236.5882365 },
  'fl oz': { group: 'volume', factor: 29.5735295625 },
  pt: { group: 'volume', factor: 473.176473 },
  qt: { group: 'volume', factor: 946.352946 },
  gal: { group: 'volume', factor: 3785.411784 },
};

export function clampRecipeServings(servings: number): number {
  if (!Number.isFinite(servings)) return MIN_RECIPE_SERVINGS;
  return Math.min(MAX_RECIPE_SERVINGS, Math.max(MIN_RECIPE_SERVINGS, Math.round(servings)));
}

export function scaleIngredientQuantity(
  originalQuantity: number,
  selectedServings: number,
  originalServings: number
): number {
  if (!Number.isFinite(originalQuantity) || originalQuantity < 0) {
    throw new RangeError('Original ingredient quantity must be a non-negative number.');
  }
  if (
    !Number.isInteger(selectedServings) ||
    selectedServings < MIN_RECIPE_SERVINGS ||
    selectedServings > MAX_RECIPE_SERVINGS
  ) {
    throw new RangeError(`Selected servings must be between ${MIN_RECIPE_SERVINGS} and ${MAX_RECIPE_SERVINGS}.`);
  }
  if (!Number.isFinite(originalServings) || originalServings <= 0) {
    throw new RangeError('Original servings must be a positive number.');
  }
  return originalQuantity * (selectedServings / originalServings);
}

export function calculateTotalCalories(caloriesPerServing: number, selectedServings: number): number {
  if (!Number.isFinite(caloriesPerServing) || caloriesPerServing < 0) {
    throw new RangeError('Calories per serving must be a non-negative number.');
  }
  if (
    !Number.isInteger(selectedServings) ||
    selectedServings < MIN_RECIPE_SERVINGS ||
    selectedServings > MAX_RECIPE_SERVINGS
  ) {
    throw new RangeError(`Selected servings must be between ${MIN_RECIPE_SERVINGS} and ${MAX_RECIPE_SERVINGS}.`);
  }
  return caloriesPerServing * selectedServings;
}

function normalizeUnit(unit: string): string {
  const normalized = unit.trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
  return UNIT_ALIASES[normalized] ?? normalized;
}

export function convertCompatibleQuantity(quantity: number, fromUnit: string, toUnit: string): number | null {
  if (!Number.isFinite(quantity) || quantity < 0) return null;
  const from = normalizeUnit(fromUnit);
  const to = normalizeUnit(toUnit);
  if (!from || !to) return null;

  const fromFactor = UNIT_FACTORS[from];
  const toFactor = UNIT_FACTORS[to];
  if (fromFactor && toFactor && fromFactor.group === toFactor.group) {
    return (quantity * fromFactor.factor) / toFactor.factor;
  }
  if (!fromFactor && !toFactor && from === to) return quantity;
  return null;
}

function matchesIngredientName(ingredientName: string, inventoryName: string): boolean {
  const ingredient = ingredientName.trim().toLowerCase();
  const inventory = inventoryName.trim().toLowerCase();
  return (
    inventory.includes(ingredient) ||
    ingredient.includes(inventory) ||
    ingredient.split(' ').some((token) => token.length > 3 && inventory.includes(token))
  );
}

export function calculateIngredientAvailability(
  ingredient: RecipeIngredient,
  selectedServings: number,
  originalServings: number,
  inventory: InventoryAmount[]
): IngredientAvailability {
  const requiredQuantity = scaleIngredientQuantity(
    ingredient.quantity,
    selectedServings,
    originalServings
  );
  const availableQuantity = inventory.reduce((total, item) => {
    if (!matchesIngredientName(ingredient.name, item.name)) return total;
    const converted = convertCompatibleQuantity(item.quantity, item.unit, ingredient.unit);
    return converted === null ? total : total + converted;
  }, 0);

  return {
    requiredQuantity,
    availableQuantity,
    missingQuantity: Math.max(0, requiredQuantity - availableQuantity),
  };
}

export function formatIngredientQuantity(quantity: number): string {
  return Number(quantity.toFixed(3)).toString();
}

const PLURAL_UNITS: Record<string, string> = {
  clove: 'cloves',
  cup: 'cups',
  liter: 'liters',
  piece: 'pieces',
  slice: 'slices',
};

const SINGULAR_UNITS: Record<string, string> = {
  cloves: 'clove',
  cups: 'cup',
  liters: 'liter',
  pieces: 'piece',
  slices: 'slice',
};

export function formatIngredientUnit(quantity: number, unit: string): string {
  const normalized = unit.trim().toLowerCase();
  const singular = SINGULAR_UNITS[normalized] ?? normalized;
  const formattedQuantity = Number(quantity.toFixed(3));
  if (formattedQuantity > 0 && formattedQuantity <= 1) return singular;
  return PLURAL_UNITS[singular] ?? unit;
}
