import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import initSqlJs from 'sql.js';
import type { Server } from 'node:http';

test('authentication, protected routes, sessions, and per-user data isolation', async () => {
  const tempDirectory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'freshsense-auth-'));
  const databasePath = path.join(tempDirectory, 'legacy.sqlite');
  const previousEnvironment = {
    databasePath: process.env.FRESHSENSE_DB_PATH,
    nodeEnv: process.env.NODE_ENV,
    appUrl: process.env.APP_URL,
  };
  let server: Server | undefined;

  try {
    process.env.FRESHSENSE_DB_PATH = databasePath;
    process.env.NODE_ENV = 'test';

    const SQL = await initSqlJs();
    const legacyDb = new SQL.Database();
    legacyDb.run(`
      CREATE TABLE grocery_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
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
      INSERT INTO grocery_items (
        name, category, quantity, unit, purchase_date, expiry_date,
        storage_location, estimated_cost, status, notes, created_at
      ) VALUES (
        'Legacy private grocery', 'Produce', 1, 'pcs', '2026-12-20',
        '2027-01-10', 'Fridge', 2, 'active', '', '2026-12-20T00:00:00.000Z'
      );
      CREATE TABLE shopping_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        quantity REAL NOT NULL DEFAULT 1,
        unit TEXT NOT NULL DEFAULT 'pcs',
        estimated_cost REAL NOT NULL DEFAULT 0,
        purchased INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'manual',
        created_at TEXT NOT NULL
      );
      INSERT INTO shopping_items (
        name, category, quantity, unit, estimated_cost, purchased, source, created_at
      ) VALUES (
        'Legacy private shopping item', 'Pantry', 1, 'pcs', 1, 0, 'manual',
        '2026-12-20T00:00:00.000Z'
      );
      CREATE TABLE meal_plans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        day_of_week TEXT NOT NULL,
        meal_type TEXT NOT NULL,
        title TEXT NOT NULL,
        recipe_id TEXT,
        calories INTEGER DEFAULT 0,
        notes TEXT DEFAULT ''
      );
      INSERT INTO meal_plans (day_of_week, meal_type, title, recipe_id, calories, notes)
      VALUES ('Monday', 'Lunch', 'Legacy meal', NULL, 400, '');
    `);
    await fs.promises.writeFile(databasePath, Buffer.from(legacyDb.export()));
    legacyDb.close();

    const { createApp } = await import('../server.js');
    const { getDb } = await import('./db.js');
    const app = await createApp();
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const origin = `http://127.0.0.1:${address.port}`;
    process.env.APP_URL = origin;

    const request = async (
      route: string,
      options: {
        method?: string;
        cookie?: string;
        body?: Record<string, unknown>;
        origin?: string;
      } = {}
    ) => {
      const response = await fetch(`${origin}${route}`, {
        method: options.method ?? 'GET',
        headers: {
          Origin: options.origin ?? origin,
          ...(options.cookie ? { Cookie: options.cookie } : {}),
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      });
      const body = await response.json();
      return {
        status: response.status,
        body: body as unknown,
        cookie: response.headers.get('set-cookie')?.split(';', 1)[0] ?? null,
        setCookie: response.headers.get('set-cookie') ?? '',
      };
    };

    const missingAuthRoute = await request('/api/auth/missing');
    assert.equal(missingAuthRoute.status, 404);
    assert.deepEqual(missingAuthRoute.body, { error: 'Authentication endpoint not found.' });

    const registration = await request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Avery User', email: 'Avery@example.com', password: 'safe-example-passphrase' },
    });
    assert.equal(registration.status, 201);
    assert.ok(registration.cookie);
    assert.match(registration.setCookie, /HttpOnly/i);
    assert.match(registration.setCookie, /SameSite=Lax/i);
    assert.equal('token' in (registration.body as Record<string, unknown>), false);
    const userA = (registration.body as Record<string, unknown>).user as {
      id: number;
      name: string;
      email: string;
    };
    const cookieA = registration.cookie;

    const invalidRegistration = await request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Avery User', email: 'avery@example.com', password: 'short' },
    });
    assert.equal(invalidRegistration.status, 400);

    const duplicateRegistration = await request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Another Name', email: 'avery@EXAMPLE.com', password: 'another-safe-passphrase' },
    });
    assert.equal(duplicateRegistration.status, 409);

    const database = await getDb();
    const accountRow = database.exec(
      'SELECT password_hash FROM users WHERE id = ?',
      [userA.id]
    )[0]?.values[0];
    assert.ok(accountRow);
    assert.match(String(accountRow[0]), /^\$2[aby]\$12\$/);
    assert.notEqual(accountRow[0], 'safe-example-passphrase');
    const legacyOwner = database.exec(
      "SELECT user_id FROM grocery_items WHERE name = 'Legacy private grocery'"
    )[0]?.values[0]?.[0];
    assert.equal(legacyOwner, null);
    const legacyMeal = database.exec(
      "SELECT user_id, servings FROM meal_plans WHERE title = 'Legacy meal'"
    )[0]?.values[0];
    assert.deepEqual(legacyMeal, [null, 1]);

    const unauthorized = await request('/api/groceries');
    assert.equal(unauthorized.status, 401);
    const legacyRows = await request('/api/groceries?status=all', { cookie: cookieA ?? undefined });
    assert.equal(legacyRows.status, 200);
    assert.equal((legacyRows.body as unknown[]).length, 0);

    const wrongPassword = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'avery@example.com', password: 'incorrect-password' },
    });
    assert.equal(wrongPassword.status, 401);
    assert.equal(
      (wrongPassword.body as Record<string, unknown>).error,
      'Email or password is incorrect.'
    );

    const login = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'avery@example.com', password: 'safe-example-passphrase' },
    });
    assert.equal(login.status, 200);
    assert.ok(login.cookie);
    const cookieAAfterLogin = login.cookie;

    const refreshedSession = await request('/api/auth/me', {
      cookie: cookieAAfterLogin ?? undefined,
    });
    assert.equal(refreshedSession.status, 200);
    assert.deepEqual(
      (refreshedSession.body as Record<string, unknown>).user,
      userA
    );

    const userBRegistration = await request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Jordan User', email: 'jordan@example.com', password: 'another-safe-passphrase' },
    });
    assert.equal(userBRegistration.status, 201);
    const userB = (userBRegistration.body as Record<string, unknown>).user as {
      id: number;
      name: string;
      email: string;
    };
    const cookieB = userBRegistration.cookie;
    assert.ok(cookieB);

    const scheduledRecipeMeal = await request('/api/meals', {
      method: 'POST',
      cookie: cookieAAfterLogin ?? undefined,
      body: {
        day_of_week: 'Monday',
        meal_type: 'Dinner',
        title: 'Untrusted recipe title',
        recipe_id: 'creamy-garlic-spinach-pasta',
        servings: 4,
        calories: 1,
      },
    });
    assert.equal(scheduledRecipeMeal.status, 201);
    const scheduledMeal = scheduledRecipeMeal.body as {
      id: number;
      title: string;
      recipe_id: string;
      servings: number;
      calories: number;
    };
    assert.equal(scheduledMeal.title, 'One-Pot Garlic Spinach & Lemon Pasta');
    assert.equal(scheduledMeal.servings, 4);
    assert.equal(scheduledMeal.calories, 1840);

    const userAMeals = await request('/api/meals', {
      cookie: cookieAAfterLogin ?? undefined,
    });
    assert.deepEqual(
      (userAMeals.body as Array<{ id: number }>).map((meal) => meal.id),
      [scheduledMeal.id]
    );
    const userBMeals = await request('/api/meals', { cookie: cookieB });
    assert.deepEqual(userBMeals.body, []);

    const updatedRecipeMeal = await request(`/api/meals/${scheduledMeal.id}`, {
      method: 'PATCH',
      cookie: cookieAAfterLogin ?? undefined,
      body: {
        day_of_week: 'Wednesday',
        meal_type: 'Lunch',
        recipe_id: scheduledMeal.recipe_id,
        servings: 2,
        calories: 999,
        notes: 'Updated plan',
      },
    });
    assert.equal(updatedRecipeMeal.status, 200);
    assert.deepEqual(
      updatedRecipeMeal.body,
      {
        ...scheduledMeal,
        day_of_week: 'Wednesday',
        meal_type: 'Lunch',
        servings: 2,
        calories: 920,
        notes: 'Updated plan',
      }
    );

    const crossUserMealUpdate = await request(`/api/meals/${scheduledMeal.id}`, {
      method: 'PATCH',
      cookie: cookieB,
      body: {
        day_of_week: 'Tuesday',
        meal_type: 'Dinner',
        title: 'Hijacked meal',
        recipe_id: null,
        servings: 1,
        calories: 100,
        notes: '',
      },
    });
    assert.equal(crossUserMealUpdate.status, 404);
    const crossUserMealDelete = await request(`/api/meals/${scheduledMeal.id}`, {
      method: 'DELETE',
      cookie: cookieB,
    });
    assert.equal(crossUserMealDelete.status, 404);

    const groceryCreated = await request('/api/groceries', {
      method: 'POST',
      cookie: cookieAAfterLogin ?? undefined,
      body: {
        user_id: userB.id,
        name: 'Avery oranges',
        category: 'Produce',
        quantity: 3,
        unit: 'pcs',
        expiry_date: '2027-01-02',
      },
    });
    assert.equal(groceryCreated.status, 201);
    const groceryId = (groceryCreated.body as { id: number }).id;

    const shoppingCreated = await request('/api/shopping', {
      method: 'POST',
      cookie: cookieAAfterLogin ?? undefined,
      body: {
        user_id: userB.id,
        name: 'Avery rice',
        category: 'Pantry',
        quantity: 1,
        unit: 'bag',
      },
    });
    assert.equal(shoppingCreated.status, 201);
    const shoppingId = (shoppingCreated.body as { id: number }).id;

    const groceriesForUserA = await request('/api/groceries?status=all', {
      cookie: cookieAAfterLogin ?? undefined,
    });
    assert.deepEqual(
      (groceriesForUserA.body as Array<{ name: string }>).map((item) => item.name),
      ['Avery oranges']
    );
    const groceriesForUserB = await request('/api/groceries?status=all', { cookie: cookieB });
    assert.deepEqual(groceriesForUserB.body, []);
    const shoppingForUserB = await request('/api/shopping', { cookie: cookieB });
    assert.deepEqual((shoppingForUserB.body as { items: unknown[] }).items, []);

    const crossUserGroceryUpdate = await request(`/api/groceries/${groceryId}`, {
      method: 'PATCH',
      cookie: cookieB,
      body: { name: 'Hijacked item' },
    });
    assert.equal(crossUserGroceryUpdate.status, 404);
    const crossUserGroceryDelete = await request(`/api/groceries/${groceryId}`, {
      method: 'DELETE',
      cookie: cookieB,
    });
    assert.equal(crossUserGroceryDelete.status, 404);
    const crossUserShoppingUpdate = await request(`/api/shopping/${shoppingId}`, {
      method: 'PATCH',
      cookie: cookieB,
      body: { name: 'Hijacked item' },
    });
    assert.equal(crossUserShoppingUpdate.status, 404);
    const crossUserShoppingDelete = await request(`/api/shopping/${shoppingId}`, {
      method: 'DELETE',
      cookie: cookieB,
    });
    assert.equal(crossUserShoppingDelete.status, 404);

    const crossOriginMutation = await request('/api/groceries', {
      method: 'POST',
      cookie: cookieB,
      origin: 'https://attacker.example',
      body: { name: 'Cross-origin item' },
    });
    assert.equal(crossOriginMutation.status, 403);

    await request('/api/budget', {
      method: 'PUT',
      cookie: cookieAAfterLogin ?? undefined,
      body: { monthly_budget: 150, household_size: 3 },
    });
    const userBShoppingWithBudget = await request('/api/shopping', { cookie: cookieB });
    assert.equal((userBShoppingWithBudget.body as { budget: { monthly_budget: number } }).budget.monthly_budget, 420);

    const logout = await request('/api/auth/logout', {
      method: 'POST',
      cookie: cookieAAfterLogin ?? undefined,
    });
    assert.equal(logout.status, 200);
    assert.match(logout.setCookie, /Max-Age=0/i);
    const afterLogout = await request('/api/auth/me', {
      cookie: cookieAAfterLogin ?? undefined,
    });
    assert.equal(afterLogout.status, 401);
    const protectedAfterLogout = await request('/api/groceries', {
      cookie: cookieAAfterLogin ?? undefined,
    });
    assert.equal(protectedAfterLogout.status, 401);
    const otherUserUnaffected = await request('/api/groceries?status=all', { cookie: cookieB });
    assert.equal(otherUserUnaffected.status, 200);

    const relogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'avery@example.com', password: 'safe-example-passphrase' },
    });
    assert.equal(relogin.status, 200);
    assert.ok(relogin.cookie);
    const mealsAfterRelogin = await request('/api/meals', {
      cookie: relogin.cookie ?? undefined,
    });
    assert.deepEqual(
      (mealsAfterRelogin.body as Array<{ id: number; servings: number; calories: number }>).map(
        (meal) => ({ id: meal.id, servings: meal.servings, calories: meal.calories })
      ),
      [{ id: scheduledMeal.id, servings: 2, calories: 920 }]
    );

    const removedMeal = await request(`/api/meals/${scheduledMeal.id}`, {
      method: 'DELETE',
      cookie: relogin.cookie ?? undefined,
    });
    assert.equal(removedMeal.status, 200);
    const mealsAfterRemoval = await request('/api/meals', {
      cookie: relogin.cookie ?? undefined,
    });
    assert.deepEqual(mealsAfterRemoval.body, []);

    const builtInRecipes = await request('/api/recipes/recommendations', {
      cookie: relogin.cookie ?? undefined,
    });
    assert.equal((builtInRecipes.body as unknown[]).length, 8);
    const recipeInput = {
      title: 'Avery Test Stew',
      description: 'A test recipe for persistent recipe management.',
      original_servings: 2,
      ingredients: [{ name: 'carrots', quantity: 2, unit: 'pieces' }],
      steps: ['Chop the carrots.', 'Simmer until tender.'],
      prep_minutes: 25,
      calories_per_serving: 310,
      dietary_tags: ['Vegetarian'],
    };
    const createdRecipeResponse = await request('/api/recipes', {
      method: 'POST',
      cookie: relogin.cookie ?? undefined,
      body: recipeInput,
    });
    assert.equal(createdRecipeResponse.status, 201);
    const createdRecipe = createdRecipeResponse.body as {
      id: string;
      title: string;
      original_servings: number;
      ingredients: Array<{ name: string; quantity: number; unit: string }>;
    };
    assert.match(createdRecipe.id, /^user-/);
    assert.equal(createdRecipe.original_servings, 2);
    assert.deepEqual(createdRecipe.ingredients, recipeInput.ingredients);

    const recommendationsForOwner = await request('/api/recipes/recommendations', {
      cookie: relogin.cookie ?? undefined,
    });
    const ownerRecipe = (recommendationsForOwner.body as Array<{
      id: string;
      is_user_created: boolean;
    }>).find((recipe) => recipe.id === createdRecipe.id);
    assert.equal(ownerRecipe?.is_user_created, true);
    const recommendationsForOtherUser = await request('/api/recipes/recommendations', {
      cookie: cookieB ?? undefined,
    });
    assert.equal(
      (recommendationsForOtherUser.body as Array<{ id: string }>).some(
        (recipe) => recipe.id === createdRecipe.id
      ),
      false
    );

    const protectedSystemRecipe = await request('/api/recipes/herb-quinoa-harvest-bowl', {
      method: 'PATCH',
      cookie: relogin.cookie ?? undefined,
      body: recipeInput,
    });
    assert.equal(protectedSystemRecipe.status, 404);
    const protectedSystemRecipeDelete = await request('/api/recipes/herb-quinoa-harvest-bowl', {
      method: 'DELETE',
      cookie: relogin.cookie ?? undefined,
    });
    assert.equal(protectedSystemRecipeDelete.status, 404);

    const customRecipeMealResponse = await request('/api/meals', {
      method: 'POST',
      cookie: relogin.cookie ?? undefined,
      body: {
        day_of_week: 'Friday',
        meal_type: 'Dinner',
        recipe_id: createdRecipe.id,
        servings: 4,
        calories: 1,
      },
    });
    assert.equal(customRecipeMealResponse.status, 201);
    const customRecipeMeal = customRecipeMealResponse.body as {
      id: number;
      title: string;
      recipe_id: string;
      servings: number;
      calories: number;
    };
    assert.equal(customRecipeMeal.title, 'Avery Test Stew');
    assert.equal(customRecipeMeal.calories, 1240);
    const otherUserMealWithPrivateRecipe = await request('/api/meals', {
      method: 'POST',
      cookie: cookieB ?? undefined,
      body: {
        day_of_week: 'Saturday',
        meal_type: 'Lunch',
        recipe_id: createdRecipe.id,
        servings: 1,
      },
    });
    assert.equal(otherUserMealWithPrivateRecipe.status, 400);

    const updatedRecipeResponse = await request(`/api/recipes/${createdRecipe.id}`, {
      method: 'PATCH',
      cookie: relogin.cookie ?? undefined,
      body: {
        ...recipeInput,
        title: 'Updated Avery Stew',
        calories_per_serving: 350,
        original_servings: 3,
      },
    });
    assert.equal(updatedRecipeResponse.status, 200);
    const updatedRecipeMealList = await request('/api/meals', {
      cookie: relogin.cookie ?? undefined,
    });
    const updatedCustomRecipeMeal = (updatedRecipeMealList.body as Array<{
      id: number;
      title: string;
      calories: number;
    }>).find((meal) => meal.id === customRecipeMeal.id);
    assert.equal(updatedCustomRecipeMeal?.title, 'Updated Avery Stew');
    assert.equal(updatedCustomRecipeMeal?.calories, 1400);

    const crossUserRecipeUpdate = await request(`/api/recipes/${createdRecipe.id}`, {
      method: 'PATCH',
      cookie: cookieB ?? undefined,
      body: recipeInput,
    });
    assert.equal(crossUserRecipeUpdate.status, 404);
    const crossUserRecipeDelete = await request(`/api/recipes/${createdRecipe.id}`, {
      method: 'DELETE',
      cookie: cookieB ?? undefined,
    });
    assert.equal(crossUserRecipeDelete.status, 404);

    const deletedRecipeResponse = await request(`/api/recipes/${createdRecipe.id}`, {
      method: 'DELETE',
      cookie: relogin.cookie ?? undefined,
    });
    assert.equal(deletedRecipeResponse.status, 200);
    const retainedPlan = await request('/api/meals', {
      cookie: relogin.cookie ?? undefined,
    });
    const detachedMeal = (retainedPlan.body as Array<{
      id: number;
      title: string;
      recipe_id: string | null;
      calories: number;
    }>).find((meal) => meal.id === customRecipeMeal.id);
    assert.deepEqual(detachedMeal, {
      ...customRecipeMeal,
      title: 'Updated Avery Stew',
      recipe_id: null,
      calories: 1400,
    });
    await request(`/api/meals/${customRecipeMeal.id}`, {
      method: 'DELETE',
      cookie: relogin.cookie ?? undefined,
    });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const failedLogin = await request('/api/auth/login', {
        method: 'POST',
        body: { email: 'nobody@example.com', password: 'incorrect-password' },
      });
      assert.equal(failedLogin.status, 401);
    }
    const rateLimitedLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'nobody@example.com', password: 'incorrect-password' },
    });
    assert.equal(rateLimitedLogin.status, 429);
  } finally {
    if (server) {
      server.close();
      await once(server, 'close');
    }
    if (previousEnvironment.databasePath === undefined) delete process.env.FRESHSENSE_DB_PATH;
    else process.env.FRESHSENSE_DB_PATH = previousEnvironment.databasePath;
    if (previousEnvironment.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment.nodeEnv;
    if (previousEnvironment.appUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = previousEnvironment.appUrl;
    await fs.promises.rm(tempDirectory, { recursive: true, force: true });
  }
});
