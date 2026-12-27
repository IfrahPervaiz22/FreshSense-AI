import 'dotenv/config';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  authenticatedUser,
  clearSessionCookie,
  createRateLimiter,
  registerAccount,
  requireAuthenticatedUser,
  setSessionCookie,
  signIn,
  signOut,
} from './server/auth.js';
import {
  addCalorieLog,
  addMealPlan,
  addShoppingItem,
  clearAssistantMessages,
  createGroceryItem,
  deleteCalorieLog,
  deleteGroceryItem,
  deleteMealPlan,
  deleteShoppingItem,
  deleteUserRecipe,
  formatDateOffset,
  generateSmartShoppingList,
  getBudgetSettings,
  getDashboardSummary,
  getDb,
  getMonthlyHistory,
  getRecipeRecommendations,
  getAccessibleRecipe,
  listAssistantMessages,
  listCalorieLogs,
  listGroceryItems,
  listMealPlans,
  listShoppingItems,
  moveShoppingItemToFridge,
  saveAssistantMessage,
  updateBudgetSettings,
  updateGroceryItem,
  updateMealPlan,
  updateUserRecipe,
  updateShoppingItem,
  createUserRecipe,
} from './server/db.js';
import { analyzeFoodImageWithGemini, hasGeminiKey, runKitchenAssistant } from './server/gemini.js';
import type {
  DayOfWeek,
  MealPlanInput,
  MealType,
  MlIntegrationStatus,
  RecipeInput,
} from './src/shared/types.js';

const PORT = Number(process.env.PORT) || 3000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LOGIN_RATE_LIMIT = createRateLimiter(5, 15 * 60 * 1000);
const REGISTRATION_RATE_LIMIT = createRateLimiter(10, 60 * 60 * 1000);
const DAYS_OF_WEEK: DayOfWeek[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
const MEAL_TYPES: MealType[] = ['Breakfast', 'Lunch', 'Dinner'];

type MealPlanInputResult =
  | { ok: true; input: MealPlanInput }
  | { ok: false; error: string };

function parseRecipeInput(body: unknown):
  | { ok: true; input: RecipeInput }
  | { ok: false; error: string } {
  const payload =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  const description = typeof payload.description === 'string' ? payload.description.trim() : '';
  if (!title || title.length > 120) {
    return { ok: false, error: 'Recipe name must be between 1 and 120 characters.' };
  }
  if (description.length > 2000) {
    return { ok: false, error: 'Recipe description must be 2,000 characters or fewer.' };
  }

  const originalServings = payload.original_servings;
  if (
    typeof originalServings !== 'number' ||
    !Number.isInteger(originalServings) ||
    originalServings < 1 ||
    originalServings > 20
  ) {
    return { ok: false, error: 'Original servings must be a whole number between 1 and 20.' };
  }
  const prepMinutes = payload.prep_minutes;
  if (
    typeof prepMinutes !== 'number' ||
    !Number.isInteger(prepMinutes) ||
    prepMinutes < 1 ||
    prepMinutes > 600
  ) {
    return { ok: false, error: 'Preparation time must be a whole number between 1 and 600 minutes.' };
  }
  const calories = payload.calories_per_serving;
  if (
    typeof calories !== 'number' ||
    !Number.isFinite(calories) ||
    calories < 0 ||
    calories > 10000
  ) {
    return { ok: false, error: 'Calories per serving must be between 0 and 10,000.' };
  }

  if (!Array.isArray(payload.ingredients) || payload.ingredients.length < 1 || payload.ingredients.length > 50) {
    return { ok: false, error: 'Add between 1 and 50 ingredients.' };
  }
  const ingredients: RecipeInput['ingredients'] = [];
  for (const value of payload.ingredients) {
    const ingredient =
      typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
    const name = typeof ingredient.name === 'string' ? ingredient.name.trim() : '';
    const unit = typeof ingredient.unit === 'string' ? ingredient.unit.trim() : '';
    const quantity = ingredient.quantity;
    if (!name || name.length > 100 || !unit || unit.length > 32) {
      return { ok: false, error: 'Each ingredient needs a name and unit within the allowed length.' };
    }
    if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0 || quantity > 100000) {
      return { ok: false, error: `Enter a valid positive quantity for ${name}.` };
    }
    ingredients.push({ name, quantity, unit });
  }

  if (!Array.isArray(payload.steps) || payload.steps.length < 1 || payload.steps.length > 40) {
    return { ok: false, error: 'Add between 1 and 40 cooking instructions.' };
  }
  const steps: string[] = [];
  for (const value of payload.steps) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 1000) {
      return { ok: false, error: 'Each cooking instruction must be between 1 and 1,000 characters.' };
    }
    steps.push(value.trim());
  }

  if (
    !Array.isArray(payload.dietary_tags) ||
    payload.dietary_tags.length > 12 ||
    payload.dietary_tags.some(
      (tag) => typeof tag !== 'string' || !tag.trim() || tag.trim().length > 40
    )
  ) {
    return { ok: false, error: 'Dietary tags must be up to 12 labels of 1 to 40 characters each.' };
  }
  const dietaryTags = [...new Map(
    (payload.dietary_tags as string[]).map((tag) => [tag.trim().toLowerCase(), tag.trim()])
  ).values()];

  let image: string | undefined;
  if (payload.image !== undefined && payload.image !== null && payload.image !== '') {
    if (
      typeof payload.image !== 'string' ||
      payload.image.length > 3 * 1024 * 1024 ||
      !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(payload.image)
    ) {
      return { ok: false, error: 'Recipe images must be JPEG, PNG, or WebP files up to 2 MB.' };
    }
    const encoded = payload.image.slice(payload.image.indexOf(',') + 1);
    const bytes = Buffer.from(encoded, 'base64');
    if (
      bytes.length === 0 ||
      bytes.length > 2 * 1024 * 1024 ||
      bytes.toString('base64') !== encoded
    ) {
      return { ok: false, error: 'Recipe images must be valid JPEG, PNG, or WebP files up to 2 MB.' };
    }
    image = payload.image;
  }

  return {
    ok: true,
    input: {
      title,
      description,
      image,
      original_servings: originalServings,
      ingredients,
      steps,
      prep_minutes: prepMinutes,
      calories_per_serving: calories,
      dietary_tags: dietaryTags,
    },
  };
}

async function parseMealPlanInput(userId: number, body: unknown): Promise<MealPlanInputResult> {
  const payload =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const day = DAYS_OF_WEEK.find((candidate) => candidate === payload.day_of_week);
  const mealType = MEAL_TYPES.find((candidate) => candidate === payload.meal_type);
  if (!day || !mealType) {
    return { ok: false, error: 'Choose a valid day and meal type.' };
  }

  const servings = payload.servings ?? 1;
  if (typeof servings !== 'number' || !Number.isInteger(servings) || servings < 1 || servings > 20) {
    return { ok: false, error: 'Servings must be a whole number between 1 and 20.' };
  }

  let recipeId: string | null = null;
  let recipe: Awaited<ReturnType<typeof getAccessibleRecipe>> = null;
  if (payload.recipe_id !== undefined && payload.recipe_id !== null && payload.recipe_id !== '') {
    if (typeof payload.recipe_id !== 'string') {
      return { ok: false, error: 'Choose a recipe from the existing collection.' };
    }
    recipe = await getAccessibleRecipe(userId, payload.recipe_id);
    if (!recipe) {
      return { ok: false, error: 'Choose a recipe from the existing collection.' };
    }
    recipeId = recipe.id;
  }

  const title = recipe?.title ?? payload.title;
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 150) {
    return { ok: false, error: 'Enter a meal title of 1 to 150 characters.' };
  }

  const calories = recipe
    ? recipe.calories_per_serving * servings
    : payload.calories === undefined
      ? 0
      : payload.calories;
  if (typeof calories !== 'number' || !Number.isFinite(calories) || calories < 0) {
    return { ok: false, error: 'Estimated calories must be a non-negative number.' };
  }

  const notes = payload.notes === undefined ? '' : payload.notes;
  if (typeof notes !== 'string' || notes.trim().length > 500) {
    return { ok: false, error: 'Notes must be 500 characters or fewer.' };
  }

  return {
    ok: true,
    input: {
      day_of_week: day,
      meal_type: mealType,
      title: title.trim(),
      recipe_id: recipeId,
      servings,
      calories: Math.round(calories),
      notes: notes.trim(),
    },
  };
}

function getConfiguredOrigin(): string | null {
  if (!process.env.APP_URL) return null;
  try {
    return new URL(process.env.APP_URL).origin;
  } catch {
    return null;
  }
}

function requireSameOriginMutation(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }

  const requestOrigin = req.get('origin');
  const expectedOrigin =
    getConfiguredOrigin() || `${req.protocol}://${req.get('host') || ''}`;
  if (!requestOrigin || requestOrigin !== expectedOrigin) {
    res.status(403).json({ error: 'This request origin is not allowed.' });
    return;
  }
  next();
}

const ML_PLACEHOLDERS: Record<string, MlIntegrationStatus> = {
  grocery_detection: {
    model_name: 'YOLOv8 Custom Grocery Detector',
    framework: 'Ultralytics YOLO / PyTorch',
    status: 'untrained_placeholder',
    endpoint: '/api/ml/detect-groceries',
    python_module: 'backend/app/ml/yolo_detector.py',
    message:
      'Integration placeholder active. No custom YOLO weights (.pt) are trained or loaded yet. Connect your trained Ultralytics checkpoint in backend/app/ml/yolo_detector.py or use the optional Gemini visual inspection mode.',
    expected_inputs: 'multipart/form-data or base64 image (RGB JPEG/PNG, 640×640 recommended)',
    expected_outputs: '[{ label, confidence, bbox_xyxy, suggested_category, default_shelf_life_days }]',
  },
  waste_prediction: {
    model_name: 'Waste Risk Classifier (Gradient Boosting)',
    framework: 'scikit-learn',
    status: 'untrained_placeholder',
    endpoint: '/api/ml/predict-waste-risk',
    python_module: 'backend/app/ml/waste_predictor.py',
    message:
      'No trained scikit-learn model file (.joblib) is loaded. Current risk tiers (Low / Medium / High) use transparent shelf-life rules over your SQLite inventory until historical consumption data is trained.',
    expected_inputs: '{ category, days_until_expiry, storage_location, quantity, historical_waste_rate }',
    expected_outputs: '{ risk_label: "Low" | "Medium" | "High", probability, top_factors }',
  },
  calorie_estimation: {
    model_name: 'Meal Segmentation & Calorie Regressor',
    framework: 'PyTorch + Ultralytics YOLO-Seg',
    status: 'untrained_placeholder',
    endpoint: '/api/ml/estimate-calories',
    python_module: 'backend/app/ml/calorie_estimator.py',
    message:
      'Custom PyTorch portion/calorie model is not yet trained. Use manual entry or the optional Gemini visual estimate, and edit every item freely before logging to SQLite.',
    expected_inputs: 'base64 meal photo + optional reference plate diameter (cm)',
    expected_outputs: '[{ food_class, mask_area_ratio, estimated_grams, estimated_kcal }]',
  },
  freshness_detection: {
    model_name: 'Produce Freshness Classifier (MobileNetV3)',
    framework: 'PyTorch / torchvision',
    status: 'untrained_placeholder',
    endpoint: '/api/ml/detect-freshness',
    python_module: 'backend/app/ml/freshness_cnn.py',
    message:
      'No fine-tuned PyTorch freshness CNN weights are loaded. Attach your trained model checkpoint in backend/app/ml/freshness_cnn.py or test visual cues using Gemini inspection.',
    expected_inputs: 'base64 close-up produce photo (224×224 normalized RGB tensor)',
    expected_outputs: '{ label, freshness_class, probabilities: { fresh, ripe, spoiling }, notes }',
  },
};

function parseDataUrl(dataUrl: string): { mimeType: string; base64Data: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], base64Data: match[2] };
}

export async function createApp(): Promise<Express> {
  await getDb();

  const app = express();
  const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY_HOPS || '', 10);
  if (Number.isInteger(trustProxyHops) && trustProxyHops > 0) {
    app.set('trust proxy', trustProxyHops);
  }
  app.use(express.json({ limit: '10mb' }));

  // Health & ML integration metadata
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      database: 'sqlite (sql.js persisted)',
      gemini_configured: hasGeminiKey(),
      timestamp: new Date().toISOString(),
    });
  });

  app.post(
    '/api/auth/register',
    requireSameOriginMutation,
    REGISTRATION_RATE_LIMIT,
    async (req: Request, res: Response) => {
      const { name, email, password } = req.body || {};
      if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 100) {
        res.status(400).json({ error: 'Enter a name between 2 and 100 characters.' });
        return;
      }
      if (typeof email !== 'string' || email.length > 254 || !EMAIL_PATTERN.test(email.trim())) {
        res.status(400).json({ error: 'Enter a valid email address.' });
        return;
      }
      if (
        typeof password !== 'string' ||
        password.length < 12 ||
        Buffer.byteLength(password, 'utf8') > 72
      ) {
        res.status(400).json({ error: 'Password must be at least 12 characters and no more than 72 UTF-8 bytes.' });
        return;
      }

      try {
        const result = await registerAccount(name.trim(), email.trim().toLowerCase(), password);
        setSessionCookie(res, result.token);
        res.setHeader('Cache-Control', 'no-store');
        res.status(201).json({ user: result.user });
      } catch (error) {
        if (
          error instanceof Error &&
          error.message.includes('UNIQUE constraint failed: users.email')
        ) {
          res.status(409).json({ error: 'An account with this email already exists.' });
          return;
        }
        console.error('Account registration failed:', error);
        res.status(500).json({ error: 'Could not create your account. Please try again.' });
      }
    }
  );

  app.post(
    '/api/auth/login',
    requireSameOriginMutation,
    LOGIN_RATE_LIMIT,
    async (req: Request, res: Response) => {
      const { email, password } = req.body || {};
      if (
        typeof email !== 'string' ||
        email.length > 254 ||
        !EMAIL_PATTERN.test(email.trim()) ||
        typeof password !== 'string' ||
        password.length === 0 ||
        Buffer.byteLength(password, 'utf8') > 72
      ) {
        res.status(400).json({ error: 'Enter a valid email and password.' });
        return;
      }

      try {
        const result = await signIn(email.trim().toLowerCase(), password);
        if (!result) {
          res.status(401).json({ error: 'Email or password is incorrect.' });
          return;
        }
        setSessionCookie(res, result.token);
        res.setHeader('Cache-Control', 'no-store');
        res.json({ user: result.user });
      } catch (error) {
        console.error('Sign-in failed:', error);
        res.status(500).json({ error: 'Could not sign you in. Please try again.' });
      }
    }
  );

  app.get('/api/auth/me', requireAuthenticatedUser, (req: Request, res: Response) => {
    res.json({ user: authenticatedUser(req) });
  });

  app.post('/api/auth/logout', requireSameOriginMutation, async (req: Request, res: Response) => {
    try {
      await signOut(req);
      clearSessionCookie(res);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ logged_out: true });
    } catch (error) {
      console.error('Sign-out failed:', error);
      res.status(500).json({ error: 'Could not sign you out. Please try again.' });
    }
  });

  app.use('/api/auth', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Authentication endpoint not found.' });
  });

  app.get('/api/ml/status', (_req: Request, res: Response) => {
    res.json(ML_PLACEHOLDERS);
  });

  app.use('/api', requireAuthenticatedUser, requireSameOriginMutation);

  // Dashboard summary
  app.get('/api/dashboard', async (_req: Request, res: Response) => {
    try {
      const summary = await getDashboardSummary(authenticatedUser(_req).id);
      res.json(summary);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to load dashboard' });
    }
  });

  // Grocery inventory CRUD
  app.get('/api/groceries', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const status = typeof req.query.status === 'string' ? req.query.status : 'active';
      const items = await listGroceryItems(userId, status);
      res.json(items);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to load groceries' });
    }
  });

  app.post('/api/groceries', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const { name, category, quantity, unit, purchase_date, expiry_date, storage_location, estimated_cost, notes } =
        req.body || {};
      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Item name is required.' });
        return;
      }
      if (!expiry_date || typeof expiry_date !== 'string') {
        res.status(400).json({ error: 'Expiry date is required.' });
        return;
      }
      const created = await createGroceryItem({
        user_id: userId,
        name,
        category: category || 'Produce',
        quantity: Number(quantity ?? 1),
        unit: unit || 'pcs',
        purchase_date,
        expiry_date,
        storage_location,
        estimated_cost: Number(estimated_cost ?? 0),
        notes,
      });
      res.status(201).json(created);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to add grocery item' });
    }
  });

  app.patch('/api/groceries/:id', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'Invalid item id.' });
        return;
      }
      const updated = await updateGroceryItem(userId, id, req.body || {});
      if (!updated) {
        res.status(404).json({ error: 'Grocery item not found.' });
        return;
      }
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to update grocery item' });
    }
  });

  app.delete('/api/groceries/:id', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'Invalid item id.' });
        return;
      }
      const deleted = await deleteGroceryItem(userId, id);
      if (!deleted) {
        res.status(404).json({ error: 'Grocery item not found.' });
        return;
      }
      res.json({ deleted: true, id });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to delete grocery item' });
    }
  });

  // Recipes
  app.post('/api/recipes', async (req: Request, res: Response) => {
    try {
      const parsed = parseRecipeInput(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const created = await createUserRecipe(authenticatedUser(req).id, parsed.input);
      res.status(201).json(created);
    } catch (err) {
      console.error('Recipe creation failed:', err);
      res.status(500).json({ error: 'Could not save the recipe. Please try again.' });
    }
  });

  app.patch('/api/recipes/:id', async (req: Request, res: Response) => {
    try {
      const parsed = parseRecipeInput(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const updated = await updateUserRecipe(
        authenticatedUser(req).id,
        req.params.id,
        parsed.input
      );
      if (!updated) {
        res.status(404).json({ error: 'Recipe not found or cannot be edited.' });
        return;
      }
      res.json(updated);
    } catch (err) {
      console.error('Recipe update failed:', err);
      res.status(500).json({ error: 'Could not update the recipe. Please try again.' });
    }
  });

  app.delete('/api/recipes/:id', async (req: Request, res: Response) => {
    try {
      const deleted = await deleteUserRecipe(authenticatedUser(req).id, req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Recipe not found or cannot be deleted.' });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      console.error('Recipe deletion failed:', err);
      res.status(500).json({ error: 'Could not delete the recipe. Please try again.' });
    }
  });

  app.get('/api/recipes/recommendations', async (req: Request, res: Response) => {
    try {
      const recipes = await getRecipeRecommendations(authenticatedUser(req).id);
      res.json(recipes);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to recommend recipes' });
    }
  });

  // Waste prediction (transparent heuristic + scikit-learn placeholder metadata)
  app.get('/api/waste/predictions', async (req: Request, res: Response) => {
    try {
      const items = await listGroceryItems(authenticatedUser(req).id, 'active');
      const sorted = [...items].sort((a, b) => (b.waste_risk_score ?? 0) - (a.waste_risk_score ?? 0));
      const counts = { Low: 0, Medium: 0, High: 0 };
      let valueAtRisk = 0;
      for (const item of sorted) {
        if (item.waste_risk) counts[item.waste_risk]++;
        if (item.waste_risk === 'High' || item.waste_risk === 'Medium') {
          valueAtRisk += Number(item.estimated_cost || 0);
        }
      }
      res.json({
        model_info: ML_PLACEHOLDERS.waste_prediction,
        counts,
        value_at_risk: Number(valueAtRisk.toFixed(2)),
        items: sorted,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to calculate waste predictions' });
    }
  });

  // Shopping list & budget
  app.get('/api/shopping', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const [items, budget] = await Promise.all([
        listShoppingItems(userId),
        getBudgetSettings(userId),
      ]);
      const estimated_total = items.reduce(
        (sum, s) => sum + Number(s.estimated_cost || 0) * Number(s.quantity || 1),
        0
      );
      const remaining_total = items
        .filter((s) => !s.purchased)
        .reduce((sum, s) => sum + Number(s.estimated_cost || 0) * Number(s.quantity || 1), 0);
      res.json({
        items,
        budget,
        estimated_total: Number(estimated_total.toFixed(2)),
        remaining_total: Number(remaining_total.toFixed(2)),
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to load shopping list' });
    }
  });

  app.post('/api/shopping', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const { name, category, quantity, unit, estimated_cost, source } = req.body || {};
      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Shopping item name is required.' });
        return;
      }
      const created = await addShoppingItem({
        user_id: userId,
        name,
        category,
        quantity,
        unit,
        estimated_cost,
        source,
      });
      res.status(201).json(created);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to add shopping item' });
    }
  });

  app.post('/api/shopping/generate', async (req: Request, res: Response) => {
    try {
      const created = await generateSmartShoppingList(authenticatedUser(req).id);
      res.json({ added_count: created.length, items: created });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to generate shopping list' });
    }
  });

  app.patch('/api/shopping/:id', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const id = Number(req.params.id);
      const updated = await updateShoppingItem(userId, id, req.body || {});
      if (!updated) {
        res.status(404).json({ error: 'Shopping item not found.' });
        return;
      }
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to update shopping item' });
    }
  });

  app.post('/api/shopping/:id/move-to-fridge', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const id = Number(req.params.id);
      const days = Number(req.body?.days_until_expiry ?? 7);
      const moved = await moveShoppingItemToFridge(userId, id, Number.isFinite(days) ? days : 7);
      if (!moved) {
        res.status(404).json({ error: 'Shopping item not found.' });
        return;
      }
      res.json(moved);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to move item to fridge' });
    }
  });

  app.delete('/api/shopping/:id', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const id = Number(req.params.id);
      const ok = await deleteShoppingItem(userId, id);
      if (!ok) {
        res.status(404).json({ error: 'Shopping item not found.' });
        return;
      }
      res.json({ deleted: true, id });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to delete shopping item' });
    }
  });

  app.put('/api/budget', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const { monthly_budget, household_size } = req.body || {};
      const updated = await updateBudgetSettings(
        userId,
        Number(monthly_budget),
        Number(household_size)
      );
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to save budget settings' });
    }
  });

  // Meal planner
  app.get('/api/meals', async (req: Request, res: Response) => {
    try {
      const meals = await listMealPlans(authenticatedUser(req).id);
      res.json(meals);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to load meal plan' });
    }
  });

  app.post('/api/meals', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const parsed = await parseMealPlanInput(userId, req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const created = await addMealPlan({
        user_id: userId,
        ...parsed.input,
      });
      res.status(201).json(created);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to save meal plan entry' });
    }
  });

  app.patch('/api/meals/:id', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const parsed = await parseMealPlanInput(userId, req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const updated = await updateMealPlan(
        userId,
        Number(req.params.id),
        parsed.input
      );
      if (!updated) {
        res.status(404).json({ error: 'Meal entry not found.' });
        return;
      }
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to update meal plan entry' });
    }
  });

  app.delete('/api/meals/:id', async (req: Request, res: Response) => {
    try {
      const ok = await deleteMealPlan(
        authenticatedUser(req).id,
        Number(req.params.id)
      );
      if (!ok) {
        res.status(404).json({ error: 'Meal entry not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to remove meal entry' });
    }
  });

  // Calorie logs
  app.get('/api/calories/logs', async (req: Request, res: Response) => {
    try {
      const logs = await listCalorieLogs(authenticatedUser(req).id);
      res.json(logs);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to load calorie logs' });
    }
  });

  app.post('/api/calories/logs', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const { meal_name, detected_items, source } = req.body || {};
      if (!Array.isArray(detected_items) || detected_items.length === 0) {
        res.status(400).json({ error: 'At least one food item is required.' });
        return;
      }
      const log = await addCalorieLog({
        user_id: userId,
        meal_name: meal_name || 'Logged Meal',
        detected_items,
        source: source || 'manual',
      });
      res.status(201).json(log);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to save calorie log' });
    }
  });

  app.delete('/api/calories/logs/:id', async (req: Request, res: Response) => {
    try {
      const ok = await deleteCalorieLog(
        authenticatedUser(req).id,
        Number(req.params.id)
      );
      if (!ok) {
        res.status(404).json({ error: 'Calorie log not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to delete calorie log' });
    }
  });

  // Savings analytics
  app.get('/api/savings', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const [history, budget, summary] = await Promise.all([
        getMonthlyHistory(userId),
        getBudgetSettings(userId),
        getDashboardSummary(userId),
      ]);
      const cumulative_saved = history.reduce((sum, h) => sum + h.saved_cost, 0);
      const cumulative_waste = history.reduce((sum, h) => sum + h.waste_cost, 0);
      const total_items_saved = history.reduce((sum, h) => sum + h.items_saved, 0);
      const total_items_wasted = history.reduce((sum, h) => sum + h.items_wasted, 0);
      res.json({
        history,
        budget,
        cumulative_saved: Number(cumulative_saved.toFixed(2)),
        cumulative_waste: Number(cumulative_waste.toFixed(2)),
        total_items_saved,
        total_items_wasted,
        waste_reduction_rate: summary.waste_reduction_rate,
        category_breakdown: summary.category_breakdown,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to load savings analytics' });
    }
  });

  // ML placeholder endpoints (explicitly return untrained status & integration specs)
  app.post('/api/ml/detect-groceries', (_req: Request, res: Response) => {
    res.status(200).json({
      model_status: ML_PLACEHOLDERS.grocery_detection,
      detected_items: [],
      note: 'Custom YOLOv8 weights are not loaded. Switch to "Gemini Visual Inspection" or add items manually.',
    });
  });

  app.post('/api/ml/estimate-calories', (_req: Request, res: Response) => {
    res.status(200).json({
      model_status: ML_PLACEHOLDERS.calorie_estimation,
      items: [],
      note: 'Custom PyTorch calorie regressor is not trained. Switch to "Gemini Visual Estimate" or add items manually.',
    });
  });

  app.post('/api/ml/detect-freshness', (_req: Request, res: Response) => {
    res.status(200).json({
      model_status: ML_PLACEHOLDERS.freshness_detection,
      prediction: null,
      note: 'Custom PyTorch CNN freshness classifier is not loaded. Switch to "Gemini Visual Inspection" to inspect visible produce cues.',
    });
  });

  // Optional Gemini visual inspection routes (real server-side @google/genai calls)
  app.post('/api/vision/analyze', async (req: Request, res: Response) => {
    try {
      const { imageDataUrl, mode } = req.body || {};
      if (!imageDataUrl || typeof imageDataUrl !== 'string') {
        res.status(400).json({ error: 'Please upload an image first.' });
        return;
      }
      if (!['groceries', 'calories', 'freshness'].includes(mode)) {
        res.status(400).json({ error: 'Invalid analysis mode.' });
        return;
      }
      const parsed = parseDataUrl(imageDataUrl);
      if (!parsed) {
        res.status(400).json({ error: 'Image must be a valid base64 data URL (JPEG, PNG, or WebP).' });
        return;
      }
      const result = await analyzeFoodImageWithGemini(parsed.base64Data, parsed.mimeType, mode);
      res.json({ provider: 'gemini_vision', mode, result });
    } catch (err) {
      const message = (err as Error).message || 'Visual inspection failed.';
      res.status(502).json({ error: message });
    }
  });

  // AI Kitchen Assistant chat (real Gemini Interactions API + live SQLite actions)
  app.get('/api/assistant/messages', async (req: Request, res: Response) => {
    try {
      const messages = await listAssistantMessages(authenticatedUser(req).id);
      res.json(messages);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to load messages' });
    }
  });

  app.delete('/api/assistant/messages', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      await clearAssistantMessages(userId);
      const messages = await listAssistantMessages(userId);
      res.json(messages);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to clear messages' });
    }
  });

  app.post('/api/assistant/chat', async (req: Request, res: Response) => {
    try {
      const userId = authenticatedUser(req).id;
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      if (!message) {
        res.status(400).json({ error: 'Message text is required.' });
        return;
      }
      await saveAssistantMessage(userId, 'user', message, null);
      const inventory = await listGroceryItems(userId, 'active');
      const aiResult = await runKitchenAssistant(message, inventory);

      let actionSummary: string | null = null;
      const act = aiResult.action;

      if (act && act.type === 'add_grocery' && act.name) {
        const days = Number.isFinite(Number(act.days_until_expiry)) ? Math.max(1, Math.round(act.days_until_expiry)) : 7;
        const added = await createGroceryItem({
          user_id: userId,
          name: act.name,
          category: act.category || 'Produce',
          quantity: Number(act.quantity || 1),
          unit: act.unit || 'pcs',
          expiry_date: formatDateOffset(days),
          storage_location: act.category === 'Pantry' ? 'Pantry' : 'Fridge',
          estimated_cost: Number(act.estimated_cost || 4.5),
          notes: 'Added via AI Kitchen Assistant',
        });
        actionSummary = `Added to Smart Fridge: ${added.quantity} ${added.unit} ${added.name} (expires ${added.expiry_date})`;
      } else if (act && act.type === 'add_shopping' && act.name) {
        const added = await addShoppingItem({
          user_id: userId,
          name: act.name,
          category: act.category || 'Produce',
          quantity: Number(act.quantity || 1),
          unit: act.unit || 'pcs',
          estimated_cost: Number(act.estimated_cost || 4.25),
          source: 'assistant',
        });
        actionSummary = `Added to Shopping List: ${added.quantity} ${added.unit} ${added.name}`;
      } else if (act && act.type === 'consume_grocery' && act.name) {
        const match = inventory.find((i) => i.name.toLowerCase().includes(act.name.toLowerCase()));
        if (match) {
          await updateGroceryItem(userId, match.id, { status: 'consumed' });
          actionSummary = `Marked as consumed: ${match.name} (savings updated)`;
        }
      }

      const assistantMsg = await saveAssistantMessage(
        userId,
        'assistant',
        aiResult.reply,
        actionSummary
      );
      const messages = await listAssistantMessages(userId);
      res.json({ reply: assistantMsg, action_summary: actionSummary, messages });
    } catch (err) {
      const msg = (err as Error).message || 'Assistant request failed.';
      res.status(502).json({ error: msg });
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV === 'test') {
    return app;
  }

  // Frontend serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

export async function startServer(): Promise<void> {
  const app = await createApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FreshSense AI server listening on http://localhost:${PORT}`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  startServer().catch((err) => {
    console.error('Failed to start FreshSense AI server:', err);
    process.exit(1);
  });
}
