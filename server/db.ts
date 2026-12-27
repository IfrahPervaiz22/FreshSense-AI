import fs from 'fs';
import path from 'path';
import { randomUUID } from 'node:crypto';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import type {
  AssistantMessage,
  BudgetSettings,
  CalorieDetectedItem,
  CalorieLog,
  DashboardSummary,
  DayOfWeek,
  GroceryCategory,
  GroceryItem,
  ItemStatus,
  MealPlanInput,
  MealPlanEntry,
  MealType,
  MonthlyHistoryPoint,
  RecipeDefinition,
  RecipeInput,
  RecipeRecommendation,
  ShoppingItem,
  StorageLocation,
  UserProfile,
} from '../src/shared/types.js';
import { RECIPES } from './recipesData.js';

const DB_PATH = path.resolve(
  process.env.FRESHSENSE_DB_PATH || path.join(process.cwd(), 'data', 'freshsense.sqlite')
);
const DATA_DIR = path.dirname(DB_PATH);

let dbInstance: Database | null = null;
let initPromise: Promise<Database> | null = null;

function formatDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

function daysBetweenToday(isoDate: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${isoDate}T00:00:00`);
  const diff = target.getTime() - today.getTime();
  return Math.round(diff / (1000 * 60 * 60 * 24));
}

function persistDb(db: Database): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const binary = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(binary));
}

function rowsToObjects<T>(result: { columns: string[]; values: SqlValue[][] }[]): T[] {
  if (!result || result.length === 0) return [];
  const { columns, values } = result[0];
  return values.map((row) => {
    const obj: Record<string, unknown> = {};
    columns.forEach((col, i) => {
      obj[col] = row[i];
    });
    return obj as T;
  });
}

function enrichItem(raw: GroceryItem): GroceryItem {
  const days = daysBetweenToday(raw.expiry_date);
  let waste_risk: 'Low' | 'Medium' | 'High' = 'Low';
  let score = 15;
  let waste_reason = 'Plenty of shelf life remaining.';
  let recommendation = 'Keep stored in current location and plan into next week.';

  // Rule-based heuristic placeholder (awaiting trained scikit-learn model)
  const perishableBoost =
    raw.category === 'Produce' || raw.category === 'Herbs & Spices'
      ? 14
      : raw.category === 'Proteins' || raw.category === 'Dairy & Eggs'
        ? 10
        : raw.category === 'Bakery'
          ? 8
          : 0;

  if (days < 0) {
    waste_risk = 'High';
    score = 98;
    waste_reason = `Past expiry date by ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'}.`;
    recommendation = 'Inspect freshness immediately; compost or discard if spoiled.';
  } else if (days <= 2) {
    waste_risk = 'High';
    score = Math.min(96, 80 + perishableBoost - days * 3);
    waste_reason = `Expires in ${days === 0 ? 'less than 24 hours' : `${days} day${days === 1 ? '' : 's'}`} (${raw.category}).`;
    recommendation = `Prioritize ${raw.name.toLowerCase()} in today's meal or freeze immediately.`;
  } else if (days <= 5) {
    waste_risk = 'Medium';
    score = Math.min(72, 48 + perishableBoost - (days - 2) * 5);
    waste_reason = `${days} days left before peak freshness declines.`;
    recommendation = `Schedule ${raw.name.toLowerCase()} in your meal plan over the next 2–3 days.`;
  } else {
    waste_risk = 'Low';
    score = Math.max(6, 28 - Math.min(20, days) + Math.round(perishableBoost / 3));
    waste_reason = `${days} days of shelf life remaining under ${raw.storage_location.toLowerCase()} storage.`;
    recommendation = 'No urgent action needed. Rotate older stock forward.';
  }

  return {
    ...raw,
    quantity: Number(raw.quantity),
    estimated_cost: Number(raw.estimated_cost),
    days_until_expiry: days,
    waste_risk,
    waste_risk_score: score,
    waste_reason,
    recommendation,
  };
}

function createSchema(db: Database): void {
  db.run(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT COLLATE NOCASE NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS grocery_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 1,
      unit TEXT NOT NULL DEFAULT 'pcs',
      purchase_date TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      storage_location TEXT NOT NULL DEFAULT 'Fridge',
      estimated_cost REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shopping_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 1,
      unit TEXT NOT NULL DEFAULT 'pcs',
      estimated_cost REAL NOT NULL DEFAULT 0,
      purchased INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'manual',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS budget_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      monthly_budget REAL NOT NULL DEFAULT 420,
      household_size INTEGER NOT NULL DEFAULT 2,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_budget_settings (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      monthly_budget REAL NOT NULL DEFAULT 420,
      household_size INTEGER NOT NULL DEFAULT 2,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meal_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      day_of_week TEXT NOT NULL,
      meal_type TEXT NOT NULL,
      title TEXT NOT NULL,
      recipe_id TEXT,
      servings INTEGER NOT NULL DEFAULT 1,
      calories INTEGER DEFAULT 0,
      notes TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS recipes (
      id TEXT PRIMARY KEY,
      owner_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      is_system INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      image TEXT,
      original_servings INTEGER NOT NULL,
      ingredients_json TEXT NOT NULL,
      steps_json TEXT NOT NULL,
      prep_minutes INTEGER NOT NULL,
      calories_per_serving REAL NOT NULL,
      dietary_tags_json TEXT NOT NULL,
      accent_label TEXT NOT NULL DEFAULT 'Your recipe',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calorie_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      meal_name TEXT NOT NULL,
      detected_items_json TEXT NOT NULL,
      total_calories INTEGER NOT NULL,
      source TEXT NOT NULL DEFAULT 'manual',
      logged_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS monthly_waste_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      month_label TEXT NOT NULL,
      month_index INTEGER NOT NULL,
      waste_cost REAL NOT NULL,
      saved_cost REAL NOT NULL,
      spend_cost REAL NOT NULL,
      items_saved INTEGER NOT NULL,
      items_wasted INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assistant_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      action_summary TEXT,
      created_at TEXT NOT NULL
    );
  `);

  ensureUserOwnershipColumn(db, 'grocery_items');
  ensureUserOwnershipColumn(db, 'shopping_items');
  ensureUserOwnershipColumn(db, 'meal_plans');
  ensureMealPlanServingsColumn(db);
  ensureUserOwnershipColumn(db, 'calorie_logs');
  ensureUserOwnershipColumn(db, 'monthly_waste_history');
  ensureUserOwnershipColumn(db, 'assistant_messages');
  db.run(`
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_expiry ON auth_sessions(user_id, expires_at);
    CREATE INDEX IF NOT EXISTS idx_grocery_items_user_expiry ON grocery_items(user_id, expiry_date);
    CREATE INDEX IF NOT EXISTS idx_shopping_items_user ON shopping_items(user_id);
    CREATE INDEX IF NOT EXISTS idx_meal_plans_user ON meal_plans(user_id);
    CREATE INDEX IF NOT EXISTS idx_recipes_owner ON recipes(owner_user_id, title COLLATE NOCASE);
    CREATE INDEX IF NOT EXISTS idx_calorie_logs_user ON calorie_logs(user_id, logged_at);
    CREATE INDEX IF NOT EXISTS idx_monthly_waste_history_user ON monthly_waste_history(user_id, month_index);
    CREATE INDEX IF NOT EXISTS idx_assistant_messages_user ON assistant_messages(user_id, created_at);
  `);
}

function ensureUserOwnershipColumn(db: Database, tableName: string): void {
  const columns = db.exec(`PRAGMA table_info(${tableName})`);
  const hasUserId = columns[0]?.values.some((column) => column[1] === 'user_id') ?? false;
  if (!hasUserId) {
    db.run(`ALTER TABLE ${tableName} ADD COLUMN user_id INTEGER REFERENCES users(id)`);
  }
}

function ensureMealPlanServingsColumn(db: Database): void {
  const columns = db.exec('PRAGMA table_info(meal_plans)');
  const hasServings = columns[0]?.values.some((column) => column[1] === 'servings') ?? false;
  if (!hasServings) {
    db.run('ALTER TABLE meal_plans ADD COLUMN servings INTEGER NOT NULL DEFAULT 1');
  }
}

function seedSystemRecipes(db: Database): void {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO recipes (
      id, owner_user_id, is_system, title, description, image, original_servings,
      ingredients_json, steps_json, prep_minutes, calories_per_serving,
      dietary_tags_json, accent_label, created_at, updated_at
    ) VALUES (?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const now = new Date().toISOString();
  try {
    for (const recipe of RECIPES) {
      insert.run([
        recipe.id,
        recipe.title,
        recipe.description,
        recipe.image ?? null,
        recipe.original_servings,
        JSON.stringify(recipe.ingredients),
        JSON.stringify(recipe.steps),
        recipe.prep_minutes,
        recipe.calories_per_serving,
        JSON.stringify(recipe.dietary_tags),
        recipe.accent_label,
        now,
        now,
      ]);
    }
  } finally {
    insert.free();
  }
}

interface StoredRecipeRow {
  id: string;
  owner_user_id: number | null;
  is_system: number;
  title: string;
  description: string;
  image: string | null;
  original_servings: number;
  ingredients_json: string;
  steps_json: string;
  prep_minutes: number;
  calories_per_serving: number;
  dietary_tags_json: string;
  accent_label: string;
}

interface RecipeRecord extends RecipeDefinition {
  owner_user_id: number | null;
  is_system: boolean;
}

function storedRecipeToRecord(row: StoredRecipeRow): RecipeRecord {
  const ingredients: unknown = JSON.parse(row.ingredients_json);
  const steps: unknown = JSON.parse(row.steps_json);
  const dietaryTags: unknown = JSON.parse(row.dietary_tags_json);
  if (!Array.isArray(ingredients) || !Array.isArray(steps) || !Array.isArray(dietaryTags)) {
    throw new Error(`Recipe "${row.id}" contains invalid stored data.`);
  }
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    image: row.image ?? undefined,
    original_servings: Number(row.original_servings),
    ingredients: ingredients as RecipeDefinition['ingredients'],
    steps: steps as string[],
    prep_minutes: Number(row.prep_minutes),
    calories_per_serving: Number(row.calories_per_serving),
    dietary_tags: dietaryTags as string[],
    accent_label: row.accent_label,
    owner_user_id: row.owner_user_id === null ? null : Number(row.owner_user_id),
    is_system: Number(row.is_system) === 1,
  };
}

function recipeInputValues(input: RecipeInput): SqlValue[] {
  return [
    input.title.trim(),
    input.description.trim(),
    input.image ?? null,
    input.original_servings,
    JSON.stringify(input.ingredients),
    JSON.stringify(input.steps),
    input.prep_minutes,
    input.calories_per_serving,
    JSON.stringify(input.dietary_tags),
  ];
}

function seedIfEmpty(db: Database): void {
  const countRes = db.exec('SELECT COUNT(*) as c FROM grocery_items');
  const existingCount = Number(countRes[0]?.values[0]?.[0] ?? 0);
  if (existingCount > 0) return;

  const nowIso = new Date().toISOString();

  const items: Array<[string, GroceryCategory, number, string, number, number, StorageLocation, number, string]> = [
    ['Baby Spinach', 'Produce', 1, 'clamshell', -3, 1, 'Crisper Drawer', 4.49, 'Organic tender leaves — use first'],
    ['Avocado', 'Produce', 3, 'pcs', -4, 2, 'Fridge', 5.97, 'Two ripe, one firm'],
    ['Strawberries', 'Produce', 1, 'pint', -3, 2, 'Crisper Drawer', 4.99, 'Great for yogurt or smoothies'],
    ['Cherry Tomatoes', 'Produce', 1, 'container', -5, 3, 'Fridge', 3.99, 'Heirloom medley'],
    ['Oat Milk', 'Beverages', 1, 'carton', -6, 4, 'Fridge', 4.79, 'Half carton left'],
    ['Fresh Basil', 'Herbs & Spices', 1, 'bunch', -2, 2, 'Fridge', 2.99, 'Wrap stem in damp towel'],
    ['Chicken Breast', 'Proteins', 1.5, 'lb', -2, 3, 'Fridge', 9.49, 'Pasture-raised'],
    ['Greek Yogurt', 'Dairy & Eggs', 1, 'tub', -5, 5, 'Fridge', 5.49, 'Plain whole milk'],
    ['Sourdough Bread', 'Bakery', 1, 'loaf', -2, 4, 'Pantry', 6.5, 'Slice and freeze extra'],
    ['Farm Eggs', 'Dairy & Eggs', 12, 'pcs', -4, 14, 'Fridge', 5.99, 'Pasture-raised brown eggs'],
    ['Zucchini', 'Produce', 2, 'pcs', -3, 6, 'Crisper Drawer', 2.78, 'Medium green'],
    ['Broccoli', 'Produce', 2, 'heads', -2, 7, 'Crisper Drawer', 4.38, 'Crisp crowns'],
    ['Blueberries', 'Produce', 1, 'pint', -1, 6, 'Crisper Drawer', 4.29, 'Unwashed in breathable box'],
    ['Lemon', 'Produce', 4, 'pcs', -5, 16, 'Crisper Drawer', 3.16, 'Bright Meyer lemons'],
    ['Sweet Potato', 'Produce', 3, 'pcs', -7, 19, 'Pantry', 3.89, 'Cool dark shelf'],
    ['Quinoa', 'Pantry', 1, 'bag', -14, 180, 'Pantry', 5.49, 'Tri-color organic'],
    ['Chickpeas', 'Pantry', 2, 'cans', -20, 320, 'Pantry', 3.38, 'Low sodium'],
    ['Pasta', 'Pantry', 2, 'boxes', -18, 280, 'Pantry', 4.98, 'Bronze-die rigatoni'],
    ['Olive Oil', 'Pantry', 1, 'bottle', -30, 210, 'Pantry', 12.99, 'Extra virgin cold pressed'],
    ['Garlic', 'Herbs & Spices', 2, 'bulbs', -6, 28, 'Pantry', 1.89, 'Whole heads'],
    ['Rolled Oats', 'Pantry', 1, 'canister', -22, 160, 'Pantry', 4.49, 'Old-fashioned'],
  ];

  const insertItem = db.prepare(`
    INSERT INTO grocery_items (
      name, category, quantity, unit, purchase_date, expiry_date,
      storage_location, estimated_cost, status, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `);
  for (const [name, category, qty, unit, pOff, eOff, loc, cost, notes] of items) {
    insertItem.run([name, category, qty, unit, formatDateOffset(pOff), formatDateOffset(eOff), loc, cost, notes, nowIso]);
  }
  insertItem.free();

  db.run(
    `INSERT INTO budget_settings (id, monthly_budget, household_size, updated_at) VALUES (1, 420, 2, ?)`,
    [nowIso]
  );

  const shopping: Array<[string, GroceryCategory, number, string, number, number, string]> = [
    ['Parmesan Cheese', 'Dairy & Eggs', 1, 'wedge', 6.99, 0, 'recipe'],
    ['Tahini', 'Pantry', 1, 'jar', 7.49, 0, 'recipe'],
    ['Whole Milk', 'Dairy & Eggs', 1, 'half-gallon', 3.79, 0, 'restock'],
    ['Salmon Fillets', 'Proteins', 1, 'lb', 13.99, 0, 'manual'],
    ['Cilantro', 'Herbs & Spices', 1, 'bunch', 1.49, 1, 'manual'],
  ];
  const insertShop = db.prepare(`
    INSERT INTO shopping_items (name, category, quantity, unit, estimated_cost, purchased, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const row of shopping) {
    insertShop.run([...row, nowIso]);
  }
  insertShop.free();

  const history: Array<[string, number, number, number, number, number, number]> = [
    ['Jul', 1, 58.4, 34.2, 412, 18, 9],
    ['Aug', 2, 46.1, 48.6, 398, 22, 7],
    ['Sep', 3, 39.8, 62.4, 384, 27, 6],
    ['Oct', 4, 31.2, 78.5, 369, 31, 4],
    ['Nov', 5, 24.5, 91.2, 356, 35, 3],
    ['Dec', 6, 19.4, 108.6, 342, 41, 2],
  ];
  const insertHist = db.prepare(`
    INSERT INTO monthly_waste_history (
      month_label, month_index, waste_cost, saved_cost, spend_cost, items_saved, items_wasted
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  for (const row of history) {
    insertHist.run(row);
  }
  insertHist.free();

  const meals: Array<[DayOfWeek, MealType, string, string | null, number, string]> = [
    ['Monday', 'Breakfast', 'Garden Tomato & Spinach Skillet Eggs', 'garden-greens-skillet-eggs', 390, 'Use expiring spinach'],
    ['Monday', 'Lunch', 'Herb Quinoa & Roasted Zucchini Bowl', 'herb-quinoa-harvest-bowl', 485, 'Prep double portion'],
    ['Monday', 'Dinner', 'Lemon Herb Chicken & Broccoli Plate', 'lemon-herb-chicken-plate', 520, 'Fresh lemon finish'],
    ['Tuesday', 'Breakfast', 'Honey Berry & Oat Yogurt Parfait', 'berry-greek-yogurt-parfait', 310, 'Finish strawberries'],
    ['Tuesday', 'Lunch', 'Smoked Chickpea Salad Wrap', null, 430, 'Quick workday lunch'],
    ['Tuesday', 'Dinner', 'One-Pot Garlic Spinach & Lemon Pasta', 'creamy-garlic-spinach-pasta', 460, 'Pantry staple night'],
    ['Wednesday', 'Breakfast', 'Spinach, Avocado & Berry Smoothie', 'green-smoothie-oat-milk', 275, 'Zero-waste blend'],
    ['Wednesday', 'Dinner', 'Mediterranean Chickpea & Broccoli Sheet Pan', 'roasted-veggie-chickpea-pan', 410, 'Easy cleanup'],
    ['Thursday', 'Breakfast', 'Smashed Avocado & Soft-Egg Sourdough', 'avocado-sourdough-egg-toast', 365, 'Use ripe avocado'],
    ['Friday', 'Dinner', 'Herb Quinoa & Roasted Zucchini Bowl', 'herb-quinoa-harvest-bowl', 485, 'Light end-of-week dinner'],
  ];
  const insertMeal = db.prepare(`
    INSERT INTO meal_plans (day_of_week, meal_type, title, recipe_id, calories, notes)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const row of meals) {
    insertMeal.run(row);
  }
  insertMeal.free();

  const sampleItems: CalorieDetectedItem[] = [
    { name: 'Grilled Herb Chicken Breast', portion: '160 g', calories: 264, protein_g: 48, carbs_g: 0, fat_g: 6 },
    { name: 'Roasted Sweet Potato Cubes', portion: '140 g', calories: 148, protein_g: 2, carbs_g: 29, fat_g: 3 },
    { name: 'Steamed Broccoli Florets', portion: '95 g', calories: 34, protein_g: 3, carbs_g: 6, fat_g: 0 },
    { name: 'Mixed Baby Greens + Olive Oil', portion: '60 g + 1 tsp', calories: 72, protein_g: 1, carbs_g: 2, fat_g: 6 },
  ];
  db.run(
    `INSERT INTO calorie_logs (meal_name, detected_items_json, total_calories, source, logged_at) VALUES (?, ?, ?, 'manual', ?)`,
    ['Grilled Herb Chicken Plate', JSON.stringify(sampleItems), 518, nowIso]
  );

  db.run(
    `INSERT INTO assistant_messages (role, content, action_summary, created_at) VALUES ('assistant', ?, NULL, ?)`,
    [
      'Welcome to FreshSense AI. I can inspect your live SQLite fridge inventory, flag expiring ingredients, suggest recipes, or run commands like "add 2 cartons of oat milk expiring in 7 days" and "add basil to shopping list".',
      nowIso,
    ]
  );
}

export async function getDb(): Promise<Database> {
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const SQL = await initSqlJs();
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    let db: Database;
    if (fs.existsSync(DB_PATH)) {
      const buf = fs.readFileSync(DB_PATH);
      db = new SQL.Database(buf);
    } else {
      db = new SQL.Database();
    }
    createSchema(db);
    seedSystemRecipes(db);
    seedIfEmpty(db);
    persistDb(db);
    dbInstance = db;
    return db;
  })();

  return initPromise;
}

export interface StoredAuthUser extends UserProfile {
  password_hash: string;
}

export async function findUserByEmail(email: string): Promise<StoredAuthUser | null> {
  const db = await getDb();
  const result = db.exec(
    'SELECT id, name, email, password_hash FROM users WHERE email = ?',
    [email]
  );
  return rowsToObjects<StoredAuthUser>(result)[0] ?? null;
}

export async function createUser(
  name: string,
  email: string,
  passwordHash: string
): Promise<UserProfile> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  db.run(
    'INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)',
    [name, email, passwordHash, nowIso]
  );
  const idResult = db.exec('SELECT last_insert_rowid() AS id');
  const id = Number(idResult[0]?.values[0]?.[0]);
  db.run(
    `INSERT INTO user_budget_settings (user_id, monthly_budget, household_size, updated_at)
     VALUES (?, 420, 2, ?)`,
    [id, nowIso]
  );
  persistDb(db);
  return { id, name, email };
}

export async function createAuthSession(
  tokenHash: string,
  userId: number,
  expiresAt: string
): Promise<void> {
  const db = await getDb();
  const createdAt = new Date().toISOString();
  db.run(
    `INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at)
     VALUES (?, ?, ?, ?)`,
    [tokenHash, userId, createdAt, expiresAt]
  );
  db.run('DELETE FROM auth_sessions WHERE expires_at <= ?', [createdAt]);
  persistDb(db);
}

export async function findUserBySession(tokenHash: string): Promise<UserProfile | null> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const result = db.exec(
    `SELECT users.id, users.name, users.email
     FROM auth_sessions
     JOIN users ON users.id = auth_sessions.user_id
     WHERE auth_sessions.token_hash = ? AND auth_sessions.expires_at > ?`,
    [tokenHash, nowIso]
  );
  return rowsToObjects<UserProfile>(result)[0] ?? null;
}

export async function deleteAuthSession(tokenHash: string): Promise<void> {
  const db = await getDb();
  db.run('DELETE FROM auth_sessions WHERE token_hash = ?', [tokenHash]);
  if (db.getRowsModified() > 0) persistDb(db);
}

export async function listGroceryItems(
  userId: number,
  statusFilter: string = 'active'
): Promise<GroceryItem[]> {
  const db = await getDb();
  const res =
    statusFilter === 'all'
      ? db.exec('SELECT * FROM grocery_items WHERE user_id = ? ORDER BY expiry_date ASC, id DESC', [userId])
      : db.exec(
          'SELECT * FROM grocery_items WHERE user_id = ? AND status = ? ORDER BY expiry_date ASC, id DESC',
          [userId, statusFilter]
        );
  return rowsToObjects<GroceryItem>(res).map(enrichItem);
}

export async function createGroceryItem(input: {
  user_id: number;
  name: string;
  category: GroceryCategory;
  quantity: number;
  unit: string;
  purchase_date?: string;
  expiry_date: string;
  storage_location?: StorageLocation;
  estimated_cost?: number;
  notes?: string;
}): Promise<GroceryItem> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const purchaseDate = input.purchase_date || formatDateOffset(0);
  const storage = input.storage_location || 'Fridge';
  const cost = Number.isFinite(Number(input.estimated_cost)) ? Math.max(0, Number(input.estimated_cost)) : 4.5;
  const qty = Number.isFinite(Number(input.quantity)) ? Math.max(0.1, Number(input.quantity)) : 1;

  db.run(
    `INSERT INTO grocery_items (
      user_id, name, category, quantity, unit, purchase_date, expiry_date,
      storage_location, estimated_cost, status, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    [
      input.user_id,
      input.name.trim(),
      input.category,
      qty,
      input.unit.trim() || 'pcs',
      purchaseDate,
      input.expiry_date,
      storage,
      cost,
      (input.notes || '').trim(),
      nowIso,
    ]
  );

  const idRes = db.exec('SELECT last_insert_rowid() as id');
  const newId = Number(idRes[0].values[0][0]);
  persistDb(db);
  const rowRes = db.exec('SELECT * FROM grocery_items WHERE id = ? AND user_id = ?', [newId, input.user_id]);
  return enrichItem(rowsToObjects<GroceryItem>(rowRes)[0]);
}

export async function updateGroceryItem(
  userId: number,
  id: number,
  updates: Partial<{
    name: string;
    category: GroceryCategory;
    quantity: number;
    unit: string;
    purchase_date: string;
    expiry_date: string;
    storage_location: StorageLocation;
    estimated_cost: number;
    status: ItemStatus;
    notes: string;
  }>
): Promise<GroceryItem | null> {
  const db = await getDb();
  const currentRes = db.exec('SELECT * FROM grocery_items WHERE id = ? AND user_id = ?', [id, userId]);
  const existing = rowsToObjects<GroceryItem>(currentRes)[0];
  if (!existing) return null;

  const nextStatus = updates.status ?? existing.status;

  db.run(
    `UPDATE grocery_items SET
      name = ?, category = ?, quantity = ?, unit = ?,
      purchase_date = ?, expiry_date = ?, storage_location = ?,
      estimated_cost = ?, status = ?, notes = ?
      WHERE id = ? AND user_id = ?`,
    [
      updates.name !== undefined ? updates.name.trim() : existing.name,
      updates.category ?? existing.category,
      updates.quantity !== undefined ? Math.max(0.1, Number(updates.quantity)) : existing.quantity,
      updates.unit !== undefined ? updates.unit.trim() : existing.unit,
      updates.purchase_date ?? existing.purchase_date,
      updates.expiry_date ?? existing.expiry_date,
      updates.storage_location ?? existing.storage_location,
      updates.estimated_cost !== undefined ? Math.max(0, Number(updates.estimated_cost)) : existing.estimated_cost,
      nextStatus,
      updates.notes !== undefined ? updates.notes.trim() : existing.notes,
      id,
      userId,
    ]
  );

  // Track real impact on the latest monthly history row when status changes
  if (existing.status === 'active' && nextStatus === 'consumed') {
    db.run(
      `UPDATE monthly_waste_history
       SET saved_cost = ROUND(saved_cost + ?, 2), items_saved = items_saved + 1
       WHERE user_id = ? AND month_index = (
         SELECT MAX(month_index) FROM monthly_waste_history WHERE user_id = ?
       )`,
      [Number(existing.estimated_cost), userId, userId]
    );
  } else if (existing.status === 'active' && nextStatus === 'wasted') {
    db.run(
      `UPDATE monthly_waste_history
       SET waste_cost = ROUND(waste_cost + ?, 2), items_wasted = items_wasted + 1
       WHERE user_id = ? AND month_index = (
         SELECT MAX(month_index) FROM monthly_waste_history WHERE user_id = ?
       )`,
      [Number(existing.estimated_cost), userId, userId]
    );
  }

  persistDb(db);
  const afterRes = db.exec('SELECT * FROM grocery_items WHERE id = ? AND user_id = ?', [id, userId]);
  return enrichItem(rowsToObjects<GroceryItem>(afterRes)[0]);
}

export async function deleteGroceryItem(userId: number, id: number): Promise<boolean> {
  const db = await getDb();
  const check = db.exec('SELECT id FROM grocery_items WHERE id = ? AND user_id = ?', [id, userId]);
  if (!check[0]?.values?.length) return false;
  db.run('DELETE FROM grocery_items WHERE id = ? AND user_id = ?', [id, userId]);
  persistDb(db);
  return true;
}

type RawShoppingRow = Omit<ShoppingItem, 'purchased'> & { purchased: number };

export async function listShoppingItems(userId: number): Promise<ShoppingItem[]> {
  const db = await getDb();
  const res = db.exec('SELECT * FROM shopping_items WHERE user_id = ? ORDER BY purchased ASC, id DESC', [userId]);
  return rowsToObjects<RawShoppingRow>(res).map((r) => ({
    ...r,
    quantity: Number(r.quantity),
    estimated_cost: Number(r.estimated_cost),
    purchased: Boolean(r.purchased),
  }));
}

export async function addShoppingItem(input: {
  user_id: number;
  name: string;
  category?: GroceryCategory;
  quantity?: number;
  unit?: string;
  estimated_cost?: number;
  source?: 'manual' | 'recipe' | 'restock' | 'assistant';
}): Promise<ShoppingItem> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  db.run(
    `INSERT INTO shopping_items (user_id, name, category, quantity, unit, estimated_cost, purchased, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      input.user_id,
      input.name.trim(),
      input.category || 'Produce',
      Math.max(0.1, Number(input.quantity ?? 1)),
      (input.unit || 'pcs').trim(),
      Math.max(0, Number(input.estimated_cost ?? 4.25)),
      input.source || 'manual',
      nowIso,
    ]
  );
  const idRes = db.exec('SELECT last_insert_rowid() as id');
  const newId = Number(idRes[0].values[0][0]);
  persistDb(db);
  const res = db.exec('SELECT * FROM shopping_items WHERE id = ? AND user_id = ?', [newId, input.user_id]);
  const r = rowsToObjects<RawShoppingRow>(res)[0];
  return { ...r, quantity: Number(r.quantity), estimated_cost: Number(r.estimated_cost), purchased: Boolean(r.purchased) };
}

export async function updateShoppingItem(
  userId: number,
  id: number,
  updates: Partial<{
    name: string;
    category: GroceryCategory;
    quantity: number;
    unit: string;
    estimated_cost: number;
    purchased: boolean;
  }>
): Promise<ShoppingItem | null> {
  const db = await getDb();
  const cur = db.exec('SELECT * FROM shopping_items WHERE id = ? AND user_id = ?', [id, userId]);
  const existing = rowsToObjects<RawShoppingRow>(cur)[0];
  if (!existing) return null;

  db.run(
    `UPDATE shopping_items SET name = ?, category = ?, quantity = ?, unit = ?, estimated_cost = ?, purchased = ? WHERE id = ? AND user_id = ?`,
    [
      updates.name !== undefined ? updates.name.trim() : existing.name,
      updates.category ?? existing.category,
      updates.quantity !== undefined ? Math.max(0.1, Number(updates.quantity)) : existing.quantity,
      updates.unit !== undefined ? updates.unit.trim() : existing.unit,
      updates.estimated_cost !== undefined ? Math.max(0, Number(updates.estimated_cost)) : existing.estimated_cost,
      updates.purchased !== undefined ? (updates.purchased ? 1 : 0) : existing.purchased,
      id,
      userId,
    ]
  );
  persistDb(db);
  const res = db.exec('SELECT * FROM shopping_items WHERE id = ? AND user_id = ?', [id, userId]);
  const r = rowsToObjects<RawShoppingRow>(res)[0];
  return { ...r, quantity: Number(r.quantity), estimated_cost: Number(r.estimated_cost), purchased: Boolean(r.purchased) };
}

export async function deleteShoppingItem(userId: number, id: number): Promise<boolean> {
  const db = await getDb();
  const check = db.exec('SELECT id FROM shopping_items WHERE id = ? AND user_id = ?', [id, userId]);
  if (!check[0]?.values?.length) return false;
  db.run('DELETE FROM shopping_items WHERE id = ? AND user_id = ?', [id, userId]);
  persistDb(db);
  return true;
}

export async function moveShoppingItemToFridge(
  userId: number,
  id: number,
  daysToExpiry: number = 7
): Promise<GroceryItem | null> {
  const db = await getDb();
  const cur = db.exec('SELECT * FROM shopping_items WHERE id = ? AND user_id = ?', [id, userId]);
  const existing = rowsToObjects<RawShoppingRow>(cur)[0];
  if (!existing) return null;

  const added = await createGroceryItem({
    user_id: userId,
    name: existing.name,
    category: existing.category,
    quantity: Number(existing.quantity),
    unit: existing.unit,
    expiry_date: formatDateOffset(daysToExpiry),
    storage_location: existing.category === 'Pantry' ? 'Pantry' : 'Fridge',
    estimated_cost: Number(existing.estimated_cost),
    notes: 'Moved from shopping list',
  });
  db.run('DELETE FROM shopping_items WHERE id = ? AND user_id = ?', [id, userId]);
  persistDb(db);
  return added;
}

export async function generateSmartShoppingList(userId: number): Promise<ShoppingItem[]> {
  const active = await listGroceryItems(userId, 'active');
  const existingShop = await listShoppingItems(userId);
  const existingNames = new Set(existingShop.map((s) => s.name.toLowerCase()));

  const staples: Array<{ name: string; category: GroceryCategory; unit: string; cost: number }> = [
    { name: 'Baby Spinach', category: 'Produce', unit: 'clamshell', cost: 4.49 },
    { name: 'Farm Eggs', category: 'Dairy & Eggs', unit: 'pcs', cost: 5.99 },
    { name: 'Oat Milk', category: 'Beverages', unit: 'carton', cost: 4.79 },
    { name: 'Avocado', category: 'Produce', unit: 'pcs', cost: 3.98 },
    { name: 'Greek Yogurt', category: 'Dairy & Eggs', unit: 'tub', cost: 5.49 },
  ];

  // Restock expiring items and missing household staples
  const candidates: Array<{ name: string; category: GroceryCategory; quantity: number; unit: string; cost: number }> = [];

  for (const item of active) {
    if ((item.days_until_expiry ?? 99) <= 2 && !existingNames.has(item.name.toLowerCase())) {
      candidates.push({
        name: item.name,
        category: item.category,
        quantity: 1,
        unit: item.unit,
        cost: item.estimated_cost > 0 ? item.estimated_cost : 4.25,
      });
      existingNames.add(item.name.toLowerCase());
    }
  }

  for (const st of staples) {
    const inFridge = active.some((i) => i.name.toLowerCase().includes(st.name.toLowerCase()));
    if (!inFridge && !existingNames.has(st.name.toLowerCase())) {
      candidates.push({
        name: st.name,
        category: st.category,
        quantity: st.name === 'Farm Eggs' ? 12 : 1,
        unit: st.unit,
        cost: st.cost,
      });
      existingNames.add(st.name.toLowerCase());
    }
  }

  const created: ShoppingItem[] = [];
  for (const c of candidates.slice(0, 6)) {
    created.push(
      await addShoppingItem({
        user_id: userId,
        name: c.name,
        category: c.category,
        quantity: c.quantity,
        unit: c.unit,
        estimated_cost: c.cost,
        source: 'restock',
      })
    );
  }
  return created;
}

export async function getBudgetSettings(userId: number): Promise<BudgetSettings> {
  const db = await getDb();
  const res = db.exec(
    'SELECT monthly_budget, household_size, updated_at FROM user_budget_settings WHERE user_id = ?',
    [userId]
  );
  const row = rowsToObjects<BudgetSettings>(res)[0];
  if (!row) {
    return { monthly_budget: 420, household_size: 2, updated_at: new Date().toISOString() };
  }
  return {
    monthly_budget: Number(row.monthly_budget),
    household_size: Number(row.household_size),
    updated_at: row.updated_at,
  };
}

export async function updateBudgetSettings(
  userId: number,
  monthly_budget: number,
  household_size: number
): Promise<BudgetSettings> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const safeBudget = Math.max(50, Math.min(20000, Number(monthly_budget) || 420));
  const safeSize = Math.max(1, Math.min(16, Math.round(Number(household_size) || 2)));
  db.run(
    `INSERT INTO user_budget_settings (user_id, monthly_budget, household_size, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       monthly_budget = excluded.monthly_budget,
       household_size = excluded.household_size,
       updated_at = excluded.updated_at`,
    [userId, safeBudget, safeSize, nowIso]
  );
  persistDb(db);
  return { monthly_budget: safeBudget, household_size: safeSize, updated_at: nowIso };
}

export async function getMonthlyHistory(userId: number): Promise<MonthlyHistoryPoint[]> {
  const db = await getDb();
  const res = db.exec(
    'SELECT * FROM monthly_waste_history WHERE user_id = ? ORDER BY month_index ASC',
    [userId]
  );
  return rowsToObjects<MonthlyHistoryPoint>(res).map((r) => ({
    ...r,
    waste_cost: Number(r.waste_cost),
    saved_cost: Number(r.saved_cost),
    spend_cost: Number(r.spend_cost),
    items_saved: Number(r.items_saved),
    items_wasted: Number(r.items_wasted),
  }));
}

export async function getDashboardSummary(userId: number): Promise<DashboardSummary> {
  const active = await listGroceryItems(userId, 'active');
  const shopping = await listShoppingItems(userId);
  const budget = await getBudgetSettings(userId);
  const history = await getMonthlyHistory(userId);

  const expiringItems = active.filter((i) => (i.days_until_expiry ?? 99) <= 4);
  const expiredCount = active.filter((i) => (i.days_until_expiry ?? 99) < 0).length;
  const inventoryValue = active.reduce((sum, i) => sum + Number(i.estimated_cost || 0), 0);
  const shoppingEstTotal = shopping
    .filter((s) => !s.purchased)
    .reduce((sum, s) => sum + Number(s.estimated_cost || 0) * Number(s.quantity || 1), 0);

  const latest = history[history.length - 1];
  const earliest = history[0];
  const wasteReductionRate =
    earliest && earliest.waste_cost > 0 && latest
      ? Math.max(0, Math.round(((earliest.waste_cost - latest.waste_cost) / earliest.waste_cost) * 100))
      : 0;

  const catMap = new Map<string, { count: number; value: number }>();
  const riskCounts = { Low: 0, Medium: 0, High: 0 };

  for (const item of active) {
    const prev = catMap.get(item.category) || { count: 0, value: 0 };
    catMap.set(item.category, {
      count: prev.count + 1,
      value: Number((prev.value + Number(item.estimated_cost || 0)).toFixed(2)),
    });
    if (item.waste_risk) riskCounts[item.waste_risk]++;
  }

  const category_breakdown = Array.from(catMap.entries())
    .map(([category, v]) => ({ category, ...v }))
    .sort((a, b) => b.value - a.value);

  return {
    total_active_items: active.length,
    expiring_soon_count: expiringItems.length,
    expired_count: expiredCount,
    estimated_inventory_value: Number(inventoryValue.toFixed(2)),
    monthly_saved: Number((latest?.saved_cost ?? 0).toFixed(2)),
    monthly_waste: Number((latest?.waste_cost ?? 0).toFixed(2)),
    monthly_budget: Number(budget.monthly_budget.toFixed(2)),
    shopping_estimated_total: Number(shoppingEstTotal.toFixed(2)),
    waste_reduction_rate: wasteReductionRate,
    expiring_items: expiringItems.slice(0, 6),
    monthly_history: history,
    category_breakdown,
    risk_counts: riskCounts,
  };
}

export async function listRecipes(userId: number): Promise<RecipeRecord[]> {
  const db = await getDb();
  const result = db.exec(
    `SELECT * FROM recipes
     WHERE is_system = 1 OR owner_user_id = ?
     ORDER BY is_system DESC, title COLLATE NOCASE ASC`,
    [userId]
  );
  return rowsToObjects<StoredRecipeRow>(result).map(storedRecipeToRecord);
}

export async function getAccessibleRecipe(
  userId: number,
  recipeId: string
): Promise<RecipeRecord | null> {
  const db = await getDb();
  const result = db.exec(
    'SELECT * FROM recipes WHERE id = ? AND (is_system = 1 OR owner_user_id = ?)',
    [recipeId, userId]
  );
  const row = rowsToObjects<StoredRecipeRow>(result)[0];
  return row ? storedRecipeToRecord(row) : null;
}

export async function createUserRecipe(userId: number, input: RecipeInput): Promise<RecipeDefinition> {
  const db = await getDb();
  const id = `user-${userId}-${randomUUID()}`;
  const now = new Date().toISOString();
  const values = recipeInputValues(input);
  db.run(
    `INSERT INTO recipes (
      id, owner_user_id, is_system, title, description, image, original_servings,
      ingredients_json, steps_json, prep_minutes, calories_per_serving,
      dietary_tags_json, accent_label, created_at, updated_at
    ) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Your recipe', ?, ?)`,
    [id, userId, ...values, now, now]
  );
  persistDb(db);
  const created = await getAccessibleRecipe(userId, id);
  if (!created) throw new Error('The new recipe could not be loaded after saving.');
  return created;
}

export async function updateUserRecipe(
  userId: number,
  recipeId: string,
  input: RecipeInput
): Promise<RecipeDefinition | null> {
  const db = await getDb();
  const check = db.exec(
    'SELECT id FROM recipes WHERE id = ? AND owner_user_id = ? AND is_system = 0',
    [recipeId, userId]
  );
  if (!check[0]?.values?.length) return null;
  const values = recipeInputValues(input);
  db.run(
    `UPDATE recipes SET
      title = ?, description = ?, image = ?, original_servings = ?,
      ingredients_json = ?, steps_json = ?, prep_minutes = ?,
      calories_per_serving = ?, dietary_tags_json = ?, updated_at = ?
     WHERE id = ? AND owner_user_id = ? AND is_system = 0`,
    [...values, new Date().toISOString(), recipeId, userId]
  );
  db.run(
    `UPDATE meal_plans
     SET title = ?, calories = ROUND(? * servings)
     WHERE user_id = ? AND recipe_id = ?`,
    [input.title.trim(), input.calories_per_serving, userId, recipeId]
  );
  persistDb(db);
  const updated = await getAccessibleRecipe(userId, recipeId);
  if (!updated) throw new Error('The updated recipe could not be loaded after saving.');
  return updated;
}

export async function deleteUserRecipe(userId: number, recipeId: string): Promise<boolean> {
  const db = await getDb();
  const check = db.exec(
    'SELECT id FROM recipes WHERE id = ? AND owner_user_id = ? AND is_system = 0',
    [recipeId, userId]
  );
  if (!check[0]?.values?.length) return false;

  db.run('UPDATE meal_plans SET recipe_id = NULL WHERE user_id = ? AND recipe_id = ?', [
    userId,
    recipeId,
  ]);
  db.run('DELETE FROM recipes WHERE id = ? AND owner_user_id = ? AND is_system = 0', [
    recipeId,
    userId,
  ]);
  persistDb(db);
  return true;
}

export async function getRecipeRecommendations(userId: number): Promise<RecipeRecommendation[]> {
  const [active, recipes] = await Promise.all([
    listGroceryItems(userId, 'active'),
    listRecipes(userId),
  ]);
  const activeNormalized = active.map((i) => ({
    name: i.name.toLowerCase(),
    days: i.days_until_expiry ?? 99,
  }));

  const recs: RecipeRecommendation[] = recipes.map((recipe) => {
    const matched: string[] = [];
    const expiringMatched: string[] = [];
    const missing: string[] = [];

    for (const ing of recipe.ingredients) {
      const ingLow = ing.name.toLowerCase();
      const found = activeNormalized.find(
        (item) =>
          item.name.includes(ingLow) ||
          ingLow.includes(item.name) ||
          ingLow.split(' ').some((tok) => tok.length > 3 && item.name.includes(tok))
      );
      if (found) {
        matched.push(ing.name);
        if (found.days <= 4) {
          expiringMatched.push(ing.name);
        }
      } else {
        missing.push(ing.name);
      }
    }

    const matchPct = Math.round((matched.length / recipe.ingredients.length) * 100);
    const priorityScore = matchPct + expiringMatched.length * 18;

    return {
      ...recipe,
      matched_ingredients: matched,
      expiring_matched_ingredients: expiringMatched,
      missing_ingredients: missing,
      match_percentage: matchPct,
      priority_score: priorityScore,
      is_user_created: !recipe.is_system && recipe.owner_user_id === userId,
    };
  });

  return recs.sort((a, b) => b.priority_score - a.priority_score);
}

export async function listMealPlans(userId: number): Promise<MealPlanEntry[]> {
  const db = await getDb();
  const res = db.exec('SELECT * FROM meal_plans WHERE user_id = ? ORDER BY id ASC', [userId]);
  return rowsToObjects<MealPlanEntry>(res).map((r) => ({
    ...r,
    servings: Number(r.servings || 1),
    calories: Number(r.calories || 0),
  }));
}

export async function addMealPlan(input: {
  user_id: number;
} & MealPlanInput): Promise<MealPlanEntry> {
  const db = await getDb();
  db.run(
    `INSERT INTO meal_plans
       (user_id, day_of_week, meal_type, title, recipe_id, servings, calories, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.user_id,
      input.day_of_week,
      input.meal_type,
      input.title.trim(),
      input.recipe_id,
      input.servings,
      input.calories,
      input.notes.trim(),
    ]
  );
  const idRes = db.exec('SELECT last_insert_rowid() as id');
  const newId = Number(idRes[0].values[0][0]);
  persistDb(db);
  const res = db.exec('SELECT * FROM meal_plans WHERE id = ? AND user_id = ?', [newId, input.user_id]);
  const r = rowsToObjects<MealPlanEntry>(res)[0];
  return { ...r, servings: Number(r.servings || 1), calories: Number(r.calories || 0) };
}

export async function updateMealPlan(
  userId: number,
  id: number,
  input: MealPlanInput
): Promise<MealPlanEntry | null> {
  const db = await getDb();
  const check = db.exec('SELECT id FROM meal_plans WHERE id = ? AND user_id = ?', [id, userId]);
  if (!check[0]?.values?.length) return null;

  db.run(
    `UPDATE meal_plans
     SET day_of_week = ?, meal_type = ?, title = ?, recipe_id = ?, servings = ?, calories = ?, notes = ?
     WHERE id = ? AND user_id = ?`,
    [
      input.day_of_week,
      input.meal_type,
      input.title.trim(),
      input.recipe_id,
      input.servings,
      input.calories,
      input.notes.trim(),
      id,
      userId,
    ]
  );
  persistDb(db);
  const result = db.exec('SELECT * FROM meal_plans WHERE id = ? AND user_id = ?', [id, userId]);
  const updated = rowsToObjects<MealPlanEntry>(result)[0];
  return {
    ...updated,
    servings: Number(updated.servings || 1),
    calories: Number(updated.calories || 0),
  };
}

export async function deleteMealPlan(userId: number, id: number): Promise<boolean> {
  const db = await getDb();
  const check = db.exec('SELECT id FROM meal_plans WHERE id = ? AND user_id = ?', [id, userId]);
  if (!check[0]?.values?.length) return false;
  db.run('DELETE FROM meal_plans WHERE id = ? AND user_id = ?', [id, userId]);
  persistDb(db);
  return true;
}

export async function listCalorieLogs(userId: number): Promise<CalorieLog[]> {
  const db = await getDb();
  const res = db.exec('SELECT * FROM calorie_logs WHERE user_id = ? ORDER BY id DESC LIMIT 25', [userId]);
  return rowsToObjects<{
    id: number;
    meal_name: string;
    detected_items_json: string;
    total_calories: number;
    source: 'manual' | 'gemini_vision' | 'yolo_placeholder';
    logged_at: string;
  }>(res).map((r) => {
    let parsed: CalorieDetectedItem[] = [];
    try {
      parsed = JSON.parse(r.detected_items_json);
    } catch {
      parsed = [];
    }
    return {
      id: r.id,
      meal_name: r.meal_name,
      detected_items: parsed,
      total_calories: Number(r.total_calories),
      source: r.source,
      logged_at: r.logged_at,
    };
  });
}

export async function addCalorieLog(input: {
  user_id: number;
  meal_name: string;
  detected_items: CalorieDetectedItem[];
  source: 'manual' | 'gemini_vision' | 'yolo_placeholder';
}): Promise<CalorieLog> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const total = input.detected_items.reduce((sum, i) => sum + Math.max(0, Math.round(Number(i.calories) || 0)), 0);
  db.run(
    `INSERT INTO calorie_logs (user_id, meal_name, detected_items_json, total_calories, source, logged_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [input.user_id, input.meal_name.trim() || 'Logged Meal', JSON.stringify(input.detected_items), total, input.source, nowIso]
  );
  const idRes = db.exec('SELECT last_insert_rowid() as id');
  const newId = Number(idRes[0].values[0][0]);
  persistDb(db);
  return {
    id: newId,
    meal_name: input.meal_name.trim() || 'Logged Meal',
    detected_items: input.detected_items,
    total_calories: total,
    source: input.source,
    logged_at: nowIso,
  };
}

export async function deleteCalorieLog(userId: number, id: number): Promise<boolean> {
  const db = await getDb();
  const check = db.exec('SELECT id FROM calorie_logs WHERE id = ? AND user_id = ?', [id, userId]);
  if (!check[0]?.values?.length) return false;
  db.run('DELETE FROM calorie_logs WHERE id = ? AND user_id = ?', [id, userId]);
  persistDb(db);
  return true;
}

export async function listAssistantMessages(userId: number): Promise<AssistantMessage[]> {
  const db = await getDb();
  const res = db.exec('SELECT * FROM assistant_messages WHERE user_id = ? ORDER BY id ASC LIMIT 60', [userId]);
  return rowsToObjects<AssistantMessage>(res);
}

export async function saveAssistantMessage(
  userId: number,
  role: 'user' | 'assistant',
  content: string,
  action_summary?: string | null
): Promise<AssistantMessage> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  db.run(
    `INSERT INTO assistant_messages (user_id, role, content, action_summary, created_at) VALUES (?, ?, ?, ?, ?)`,
    [userId, role, content, action_summary ?? null, nowIso]
  );
  const idRes = db.exec('SELECT last_insert_rowid() as id');
  const newId = Number(idRes[0].values[0][0]);
  persistDb(db);
  return { id: newId, role, content, action_summary: action_summary ?? null, created_at: nowIso };
}

export async function clearAssistantMessages(userId: number): Promise<void> {
  const db = await getDb();
  db.run('DELETE FROM assistant_messages WHERE user_id = ?', [userId]);
  const nowIso = new Date().toISOString();
  db.run(
    `INSERT INTO assistant_messages (user_id, role, content, action_summary, created_at)
     VALUES (?, 'assistant', ?, NULL, ?)`,
    [
      userId,
      'Conversation cleared. Ask me about expiring groceries, meal ideas, or say "add 2 avocados expiring in 4 days".',
      nowIso,
    ]
  );
  persistDb(db);
}

export { formatDateOffset };
