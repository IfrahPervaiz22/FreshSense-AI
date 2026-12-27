import type { RecipeDefinition, RecipeIngredient } from '../src/shared/types.js';
import { RECIPE_INGREDIENT_ESTIMATES } from '../src/data/recipeIngredientEstimates.js';
import { RECIPE_IMAGES } from '../src/data/recipeImages.js';

function ingredientsForRecipe(recipeId: string): RecipeIngredient[] {
  const ingredients = RECIPE_INGREDIENT_ESTIMATES[recipeId];
  if (!ingredients) {
    throw new Error(`Missing developer-maintained ingredient estimates for recipe "${recipeId}".`);
  }
  return ingredients.map((ingredient) => ({ ...ingredient }));
}

export const RECIPES: RecipeDefinition[] = [
  {
    id: 'herb-quinoa-harvest-bowl',
    title: 'Herb Quinoa & Roasted Zucchini Bowl',
    description:
      'A crisp sage-green grain bowl pairing nutty quinoa, caramelized zucchini, creamy avocado, baby spinach, and bright lemon-tahini dressing.',
    prep_minutes: 25,
    original_servings: 2,
    calories_per_serving: 485,
    dietary_tags: ['Vegetarian', 'High Fiber', 'Meal Prep'],
    image: RECIPE_IMAGES['herb-quinoa-harvest-bowl'],
    accent_label: 'Crisper Saver',
    ingredients: ingredientsForRecipe('herb-quinoa-harvest-bowl'),
    steps: [
      'Rinse quinoa and simmer in 2 parts salted water for 15 minutes until fluffy.',
      'Toss sliced zucchini with olive oil, minced garlic, and roast at 425°F for 12 minutes.',
      'Whisk fresh lemon juice with a spoonful of warm water, olive oil, and pinch of sea salt.',
      'Assemble bowls with baby spinach, warm quinoa, roasted zucchini, chickpeas, and sliced avocado.',
    ],
  },
  {
    id: 'garden-greens-skillet-eggs',
    title: 'Garden Tomato & Spinach Skillet Eggs',
    description:
      'A fast one-pan breakfast using ripe cherry tomatoes, wilting baby spinach, fragrant basil, and jammy eggs over toasted sourdough.',
    prep_minutes: 15,
    original_servings: 2,
    calories_per_serving: 390,
    dietary_tags: ['Vegetarian', 'High Protein', 'Quick'],
    image: RECIPE_IMAGES['garden-greens-skillet-eggs'],
    accent_label: '15-Minute Rescue',
    ingredients: ingredientsForRecipe('garden-greens-skillet-eggs'),
    steps: [
      'Warm olive oil in a skillet over medium heat and sauté sliced garlic until fragrant.',
      'Halve cherry tomatoes and cook 4 minutes until blistered and saucy.',
      'Fold in baby spinach until just wilted, then create two wells and crack in the eggs.',
      'Cover 4 minutes until whites set, finish with torn basil, and serve alongside toasted sourdough.',
    ],
  },
  {
    id: 'lemon-herb-chicken-plate',
    title: 'Lemon Herb Chicken & Broccoli Plate',
    description:
      'Balanced protein dinner featuring pan-seared chicken breast, roasted sweet potato cubes, crisp steamed broccoli, and tossed leafy greens.',
    prep_minutes: 30,
    original_servings: 2,
    calories_per_serving: 520,
    dietary_tags: ['High Protein', 'Gluten Free'],
    image: RECIPE_IMAGES['lemon-herb-chicken-plate'],
    accent_label: 'Balanced Dinner',
    ingredients: ingredientsForRecipe('lemon-herb-chicken-plate'),
    steps: [
      'Cube sweet potatoes and roast at 425°F for 22 minutes with olive oil and herbs.',
      'Season chicken breast with lemon zest, salt, pepper, and sear 5–6 minutes per side.',
      'Steam broccoli florets for 4 minutes until bright green and crisp-tender.',
      'Plate sliced chicken with sweet potato, broccoli, and greens drizzled with lemon oil.',
    ],
  },
  {
    id: 'berry-greek-yogurt-parfait',
    title: 'Honey Berry & Oat Yogurt Parfait',
    description:
      'Layer fresh ripe strawberries and blueberries over thick Greek yogurt and rolled oats for a zero-waste morning bowl.',
    prep_minutes: 8,
    original_servings: 1,
    calories_per_serving: 310,
    dietary_tags: ['Vegetarian', 'Quick', 'Breakfast'],
    accent_label: 'Berry Saver',
    ingredients: ingredientsForRecipe('berry-greek-yogurt-parfait'),
    steps: [
      'Spoon Greek yogurt into a chilled glass bowl and swirl with a squeeze of lemon zest.',
      'Wash and hull ripe strawberries, slice neatly, and combine with fresh blueberries.',
      'Layer berries and rolled oats over the yogurt and enjoy immediately.',
    ],
  },
  {
    id: 'green-smoothie-oat-milk',
    title: 'Spinach, Avocado & Berry Smoothie',
    description:
      'Blend expiring tender spinach, half an avocado, and ripe berries with chilled oat milk for a creamy antioxidant morning drink.',
    prep_minutes: 5,
    original_servings: 1,
    calories_per_serving: 275,
    dietary_tags: ['Dairy Free', 'Vegan', 'Quick'],
    accent_label: 'Zero-Waste Blend',
    ingredients: ingredientsForRecipe('green-smoothie-oat-milk'),
    steps: [
      'Add chilled oat milk and baby spinach to a blender first for a silky base.',
      'Drop in half a ripe avocado and fresh or frozen berries.',
      'Blend on high for 45 seconds until smooth and pour into a tall glass.',
    ],
  },
  {
    id: 'creamy-garlic-spinach-pasta',
    title: 'One-Pot Garlic Spinach & Lemon Pasta',
    description:
      'Silky weeknight pasta using pantry staples, wilting spinach, juicy cherry tomatoes, and a splash of milk with grated parmesan.',
    prep_minutes: 20,
    original_servings: 3,
    calories_per_serving: 460,
    dietary_tags: ['Vegetarian', 'Comfort'],
    accent_label: 'Pantry Staple',
    ingredients: ingredientsForRecipe('creamy-garlic-spinach-pasta'),
    steps: [
      'Cook pasta in salted boiling water until al dente, reserving 1/2 cup pasta water.',
      'Sauté garlic and cherry tomatoes in olive oil until softened.',
      'Stir in milk, a splash of pasta water, lemon zest, and baby spinach until glossy.',
      'Toss cooked pasta directly in the pan and serve warm.',
    ],
  },
  {
    id: 'avocado-sourdough-egg-toast',
    title: 'Smashed Avocado & Soft-Egg Sourdough',
    description:
      'Crisp sourdough layered with lemony smashed avocado, halved cherry tomatoes, cracked pepper, and a jammy soft-boiled egg.',
    prep_minutes: 12,
    original_servings: 1,
    calories_per_serving: 365,
    dietary_tags: ['Vegetarian', 'Quick'],
    accent_label: 'Produce Rescue',
    ingredients: ingredientsForRecipe('avocado-sourdough-egg-toast'),
    steps: [
      'Soft-boil egg for 6.5 minutes, then shock in cold water and peel carefully.',
      'Toast sourdough until golden brown.',
      'Mash avocado with fresh lemon juice, sea salt, and top with halved tomatoes and sliced egg.',
    ],
  },
  {
    id: 'roasted-veggie-chickpea-pan',
    title: 'Mediterranean Chickpea & Broccoli Sheet Pan',
    description:
      'Simple sheet-pan supper crisping chickpeas, broccoli florets, zucchini, and tomatoes with garlic herb oil.',
    prep_minutes: 28,
    original_servings: 3,
    calories_per_serving: 410,
    dietary_tags: ['Vegan', 'Gluten Free', 'Meal Prep'],
    accent_label: 'Batch Friendly',
    ingredients: ingredientsForRecipe('roasted-veggie-chickpea-pan'),
    steps: [
      'Preheat oven to 425°F and line a sheet pan with parchment.',
      'Pat chickpeas dry and toss with broccoli, zucchini, cherry tomatoes, garlic, and olive oil.',
      'Roast 22–25 minutes, turning once until edges are golden and crisp.',
      'Finish with fresh lemon juice before serving warm.',
    ],
  },
];
