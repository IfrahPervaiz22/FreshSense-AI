import importlib
import os
import shutil
import sys
import tempfile
import unittest
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

from fastapi.testclient import TestClient
from sqlalchemy import delete, select


BACKEND_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_ROOT.parent
SOURCE_DATABASE = PROJECT_ROOT / "data" / "freshsense.sqlite"


class RecipeShoppingApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if not SOURCE_DATABASE.is_file():
            raise FileNotFoundError("The source SQLite database required by this test is missing.")

        cls.temp_directory = tempfile.TemporaryDirectory(
            prefix="freshsense recipe-shopping tests-"
        )
        cls.test_database = Path(cls.temp_directory.name) / "freshsense-test.sqlite"
        shutil.copy2(SOURCE_DATABASE, cls.test_database)
        cls.previous_environment = {
            key: os.environ.get(key)
            for key in ("FRESHSENSE_DB_PATH", "APP_URL", "NODE_ENV")
        }
        os.environ["FRESHSENSE_DB_PATH"] = str(cls.test_database)
        os.environ["APP_URL"] = "http://testserver:80/"
        os.environ.pop("NODE_ENV", None)
        cls._purge_backend_modules()

        cls.database = importlib.import_module("app.database")
        cls.auth = importlib.import_module("app.auth")
        cls.main = importlib.import_module("main")
        cls.app = cls.main.app

        timestamp = cls._now_iso()
        with cls.database.SessionLocal() as db:
            cls.user_a = cls.database.User(
                name="Recipe Shopping User A",
                email=f"recipe-user-a-{uuid.uuid4()}@example.test",
                password_hash=cls.auth.hash_password("Recipe-Test-Password-A"),
                created_at=timestamp,
            )
            cls.user_b = cls.database.User(
                name="Recipe Shopping User B",
                email=f"recipe-user-b-{uuid.uuid4()}@example.test",
                password_hash=cls.auth.hash_password("Recipe-Test-Password-B"),
                created_at=timestamp,
            )
            db.add_all((cls.user_a, cls.user_b))
            db.flush()
            cls.user_a_id = cls.user_a.id
            cls.user_b_id = cls.user_b.id
            cls.token_a = cls.auth.add_auth_session(db, cls.user_a_id)
            cls.token_b = cls.auth.add_auth_session(db, cls.user_b_id)
            db.commit()
            system_recipe = db.execute(
                select(cls.database.Recipe).where(cls.database.Recipe.is_system == 1).limit(1)
            ).scalar_one_or_none()
            cls.system_recipe_id = system_recipe.id if system_recipe else None

    @classmethod
    def tearDownClass(cls) -> None:
        cls.app = None
        cls.database.engine.dispose()
        cls._purge_backend_modules()
        for key, value in cls.previous_environment.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        cls.temp_directory.cleanup()

    @classmethod
    def _purge_backend_modules(cls) -> None:
        for module_name in list(sys.modules):
            if module_name == "main" or module_name == "app" or module_name.startswith("app."):
                sys.modules.pop(module_name, None)

    @staticmethod
    def _now_iso() -> str:
        return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace(
            "+00:00",
            "Z",
        )

    def setUp(self) -> None:
        with self.database.SessionLocal() as db:
            db.execute(
                delete(self.database.MealPlan).where(
                    self.database.MealPlan.user_id.in_(
                        (self.user_a_id, self.user_b_id)
                    )
                )
            )
            db.execute(
                delete(self.database.Recipe).where(
                    self.database.Recipe.owner_user_id.in_(
                        (self.user_a_id, self.user_b_id)
                    )
                )
            )
            db.execute(
                delete(self.database.GroceryItem).where(
                    self.database.GroceryItem.user_id.in_(
                        (self.user_a_id, self.user_b_id)
                    )
                )
            )
            db.execute(
                delete(self.database.ShoppingItem).where(
                    self.database.ShoppingItem.user_id.in_(
                        (self.user_a_id, self.user_b_id)
                    )
                )
            )
            db.execute(
                delete(self.database.UserBudgetSettings).where(
                    self.database.UserBudgetSettings.user_id.in_(
                        (self.user_a_id, self.user_b_id)
                    )
                )
            )
            db.commit()
        self.client_a = self._authorized_client(self.token_a)
        self.client_b = self._authorized_client(self.token_b)
        self.addCleanup(self.client_a.close)
        self.addCleanup(self.client_b.close)

    def _authorized_client(self, token: str) -> TestClient:
        client = TestClient(self.app)
        client.cookies.set("freshsense_session", token)
        return client

    @staticmethod
    def _headers() -> dict[str, str]:
        return {"Origin": "http://testserver"}

    @staticmethod
    def _recipe_payload(**overrides) -> dict:
        payload = {
            "title": "Test Lentil Toast",
            "description": "A test recipe with preserved details.",
            "image": "data:image/png;base64,QQ==",
            "original_servings": 2,
            "ingredients": [
                {"name": "Lentils", "quantity": 1.5, "unit": "cups"},
                {"name": "Bread", "quantity": 2, "unit": "slices"},
            ],
            "steps": ["Cook the lentils.", "Serve on toast."],
            "prep_minutes": 25,
            "calories_per_serving": 320.5,
            "dietary_tags": ["Vegetarian", "High Protein"],
        }
        payload.update(overrides)
        return payload

    def _create_recipe(self, client: TestClient | None = None, **overrides):
        return (client or self.client_a).post(
            "/api/recipes",
            json=self._recipe_payload(**overrides),
            headers=self._headers(),
        )

    def _seed_grocery(
        self,
        user_id: int,
        name: str,
        *,
        days_until_expiry: int = 7,
    ) -> int:
        item = self.database.GroceryItem(
            name=name,
            category="Produce",
            quantity=1,
            unit="pcs",
            purchase_date=date.today().isoformat(),
            expiry_date=(date.today() + timedelta(days=days_until_expiry)).isoformat(),
            storage_location="Fridge",
            estimated_cost=3.25,
            status="active",
            notes="",
            created_at=self._now_iso(),
            user_id=user_id,
        )
        with self.database.SessionLocal() as db:
            db.add(item)
            db.commit()
            db.refresh(item)
            return item.id

    def _seed_shopping_item(self, user_id: Optional[int], **overrides) -> int:
        values = {
            "name": "Shopping Test Item",
            "category": "Produce",
            "quantity": 2,
            "unit": "pcs",
            "estimated_cost": 3.5,
            "purchased": 0,
            "source": "manual",
            "created_at": self._now_iso(),
            "user_id": user_id,
        }
        values.update(overrides)
        item = self.database.ShoppingItem(**values)
        with self.database.SessionLocal() as db:
            db.add(item)
            db.commit()
            db.refresh(item)
            return item.id

    def test_create_recipe_persists_all_fields_and_owner(self) -> None:
        response = self._create_recipe()
        self.assertEqual(response.status_code, 201)
        recipe = response.json()
        self.assertTrue(recipe["id"].startswith(f"user-{self.user_a_id}-"))
        self.assertEqual(recipe["title"], "Test Lentil Toast")
        self.assertEqual(recipe["image"], "data:image/png;base64,QQ==")
        self.assertEqual(recipe["ingredients"][0], {"name": "Lentils", "quantity": 1.5, "unit": "cups"})
        self.assertEqual(recipe["steps"], ["Cook the lentils.", "Serve on toast."])
        self.assertEqual(recipe["original_servings"], 2)
        self.assertEqual(recipe["calories_per_serving"], 320.5)
        self.assertEqual(recipe["dietary_tags"], ["Vegetarian", "High Protein"])
        with self.database.SessionLocal() as db:
            stored = db.get(self.database.Recipe, recipe["id"])
        self.assertIsNotNone(stored)
        self.assertEqual(stored.owner_user_id, self.user_a_id)
        self.assertEqual(stored.is_system, 0)

    def test_recipe_input_validation_matches_existing_rules(self) -> None:
        invalid_payloads = (
            self._recipe_payload(title=""),
            self._recipe_payload(original_servings=21),
            self._recipe_payload(prep_minutes=0),
            self._recipe_payload(calories_per_serving=10001),
            self._recipe_payload(ingredients=[]),
            self._recipe_payload(steps=[]),
            self._recipe_payload(dietary_tags=["x" * 41]),
            self._recipe_payload(image="not-an-image"),
        )
        for payload in invalid_payloads:
            with self.subTest(payload=payload):
                response = self.client_a.post(
                    "/api/recipes",
                    json=payload,
                    headers=self._headers(),
                )
                self.assertEqual(response.status_code, 400)
                self.assertIn("error", response.json())

    def test_recipe_mutations_enforce_same_origin_and_all_routes_require_auth(self) -> None:
        unsafe = self.client_a.post(
            "/api/recipes",
            json=self._recipe_payload(),
            headers={"Origin": "https://untrusted.example"},
        )
        self.assertEqual(unsafe.status_code, 403)

        with TestClient(self.app) as anonymous:
            responses = (
                anonymous.get("/api/recipes/recommendations"),
                anonymous.post(
                    "/api/recipes",
                    json=self._recipe_payload(),
                    headers=self._headers(),
                ),
                anonymous.patch(
                    "/api/recipes/missing",
                    json=self._recipe_payload(),
                    headers=self._headers(),
                ),
                anonymous.delete(
                    "/api/recipes/missing",
                    headers=self._headers(),
                ),
            )
        self.assertEqual([response.status_code for response in responses], [401] * 4)

    def test_update_recipe_preserves_fields_and_updates_scheduled_meal(self) -> None:
        created = self._create_recipe()
        recipe_id = created.json()["id"]
        with self.database.SessionLocal() as db:
            db.add(
                self.database.MealPlan(
                    day_of_week="Monday",
                    meal_type="Dinner",
                    title="Old title",
                    recipe_id=recipe_id,
                    calories=640,
                    notes="Keep this scheduled meal",
                    user_id=self.user_a_id,
                    servings=2,
                )
            )
            db.commit()

        updated_payload = self._recipe_payload(
            title="Updated Lentil Toast",
            image=None,
            calories_per_serving=450,
        )
        response = self.client_a.patch(
            f"/api/recipes/{recipe_id}",
            json=updated_payload,
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["title"], "Updated Lentil Toast")
        self.assertNotIn("image", response.json())
        with self.database.SessionLocal() as db:
            meal = db.execute(
                select(self.database.MealPlan).where(
                    self.database.MealPlan.user_id == self.user_a_id,
                    self.database.MealPlan.recipe_id == recipe_id,
                )
            ).scalar_one()
        self.assertEqual(meal.title, "Updated Lentil Toast")
        self.assertEqual(meal.calories, 900)
        self.assertEqual(meal.notes, "Keep this scheduled meal")

    def test_users_cannot_edit_or_delete_other_users_recipes(self) -> None:
        created = self._create_recipe()
        recipe_id = created.json()["id"]
        update = self.client_b.patch(
            f"/api/recipes/{recipe_id}",
            json=self._recipe_payload(title="Attempted edit"),
            headers=self._headers(),
        )
        deletion = self.client_b.delete(
            f"/api/recipes/{recipe_id}",
            headers=self._headers(),
        )
        self.assertEqual(update.status_code, 404)
        self.assertEqual(deletion.status_code, 404)
        with self.database.SessionLocal() as db:
            recipe = db.get(self.database.Recipe, recipe_id)
        self.assertEqual(recipe.owner_user_id, self.user_a_id)

    def test_system_recipes_remain_visible_and_are_immutable(self) -> None:
        if self.system_recipe_id is None:
            self.fail("The copied database contains no existing system recipe.")
        recommendations = self.client_a.get("/api/recipes/recommendations")
        self.assertEqual(recommendations.status_code, 200)
        ids = {recipe["id"] for recipe in recommendations.json()}
        self.assertIn(self.system_recipe_id, ids)

        update = self.client_a.patch(
            f"/api/recipes/{self.system_recipe_id}",
            json=self._recipe_payload(),
            headers=self._headers(),
        )
        deletion = self.client_a.delete(
            f"/api/recipes/{self.system_recipe_id}",
            headers=self._headers(),
        )
        self.assertEqual(update.status_code, 404)
        self.assertEqual(deletion.status_code, 404)
        with self.database.SessionLocal() as db:
            system_recipe = db.get(self.database.Recipe, self.system_recipe_id)
        self.assertEqual(system_recipe.is_system, 1)

    def test_delete_recipe_clears_own_meal_reference_without_deleting_meal(self) -> None:
        created = self._create_recipe()
        recipe_id = created.json()["id"]
        with self.database.SessionLocal() as db:
            db.add(
                self.database.MealPlan(
                    day_of_week="Tuesday",
                    meal_type="Lunch",
                    title="Preserved meal title",
                    recipe_id=recipe_id,
                    calories=500,
                    notes="Keep scheduled meal",
                    user_id=self.user_a_id,
                    servings=1,
                )
            )
            db.commit()
        response = self.client_a.delete(
            f"/api/recipes/{recipe_id}",
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"deleted": True})
        with self.database.SessionLocal() as db:
            self.assertIsNone(db.get(self.database.Recipe, recipe_id))
            meal = db.execute(
                select(self.database.MealPlan).where(
                    self.database.MealPlan.user_id == self.user_a_id
                )
            ).scalar_one()
        self.assertIsNone(meal.recipe_id)
        self.assertEqual(meal.title, "Preserved meal title")

    def test_recommendations_match_user_inventory_and_prioritize_expiring_items(self) -> None:
        recipe_response = self._create_recipe(
            title="Spinach Lentil Toast",
            ingredients=[
                {"name": "Baby Spinach", "quantity": 1, "unit": "cup"},
                {"name": "Farm Eggs", "quantity": 2, "unit": "pcs"},
                {"name": "Tomato", "quantity": 1, "unit": "pcs"},
            ],
        )
        recipe_id = recipe_response.json()["id"]
        self._seed_grocery(
            self.user_a_id,
            "Spinach",
            days_until_expiry=1,
        )
        self._seed_grocery(
            self.user_b_id,
            "Farm Eggs",
            days_until_expiry=1,
        )

        response = self.client_a.get("/api/recipes/recommendations")
        self.assertEqual(response.status_code, 200)
        recipes = response.json()
        recipe = next(item for item in recipes if item["id"] == recipe_id)
        self.assertEqual(recipe["matched_ingredients"], ["Baby Spinach"])
        self.assertEqual(recipe["expiring_matched_ingredients"], ["Baby Spinach"])
        self.assertEqual(recipe["missing_ingredients"], ["Farm Eggs", "Tomato"])
        self.assertEqual(recipe["match_percentage"], 33)
        self.assertEqual(recipe["priority_score"], 51)
        self.assertTrue(recipe["is_user_created"])
        self.assertIn("ingredients", recipe)
        self.assertIn("steps", recipe)

    def test_recipe_recommendations_only_include_system_and_requesting_user_recipes(self) -> None:
        own = self._create_recipe()
        other = self._create_recipe(self.client_b, title="Private User B Recipe")
        response = self.client_a.get("/api/recipes/recommendations")
        ids = {item["id"] for item in response.json()}
        self.assertIn(own.json()["id"], ids)
        self.assertNotIn(other.json()["id"], ids)

    def test_get_shopping_returns_owned_items_budget_and_totals(self) -> None:
        self._seed_shopping_item(
            self.user_a_id,
            name="Unpurchased",
            quantity=2,
            estimated_cost=3.25,
        )
        self._seed_shopping_item(
            self.user_a_id,
            name="Purchased",
            quantity=3,
            estimated_cost=1.5,
            purchased=1,
        )
        self._seed_shopping_item(self.user_b_id, name="Private item")
        self._seed_shopping_item(None, name="Legacy item")

        response = self.client_a.get("/api/shopping")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual({item["name"] for item in data["items"]}, {"Unpurchased", "Purchased"})
        self.assertEqual(data["estimated_total"], 11)
        self.assertEqual(data["remaining_total"], 6.5)
        self.assertEqual(data["budget"]["monthly_budget"], 420)
        self.assertEqual(data["budget"]["household_size"], 2)

    def test_add_and_update_shopping_items_and_preserve_duplicates(self) -> None:
        first = self.client_a.post(
            "/api/shopping",
            json={
                "name": "Oats",
                "quantity": 2,
                "estimated_cost": 4.5,
                "source": "recipe",
            },
            headers=self._headers(),
        )
        second = self.client_a.post(
            "/api/shopping",
            json={"name": "Oats", "quantity": 1},
            headers=self._headers(),
        )
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 201)
        self.assertNotEqual(first.json()["id"], second.json()["id"])
        self.assertEqual(first.json()["source"], "recipe")
        self.assertEqual(first.json()["category"], "Produce")
        self.assertEqual(first.json()["purchased"], False)

        updated = self.client_a.patch(
            f"/api/shopping/{first.json()['id']}",
            json={"quantity": 4, "purchased": True, "user_id": self.user_b_id},
            headers=self._headers(),
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.json()["quantity"], 4)
        self.assertTrue(updated.json()["purchased"])
        with self.database.SessionLocal() as db:
            stored = db.get(self.database.ShoppingItem, first.json()["id"])
        self.assertEqual(stored.user_id, self.user_a_id)

    def test_purchased_status_toggles_persistently_and_remains_user_scoped(self) -> None:
        item_id = self._seed_shopping_item(self.user_a_id, name="Checkbox Test Item")

        checked = self.client_a.patch(
            f"/api/shopping/{item_id}",
            json={"purchased": True},
            headers=self._headers(),
        )
        self.assertEqual(checked.status_code, 200)
        self.assertTrue(checked.json()["purchased"])

        other_user_update = self.client_b.patch(
            f"/api/shopping/{item_id}",
            json={"purchased": False},
            headers=self._headers(),
        )
        self.assertEqual(other_user_update.status_code, 404)

        persisted_checked = self.client_a.get("/api/shopping")
        self.assertTrue(
            next(
                item for item in persisted_checked.json()["items"]
                if item["id"] == item_id
            )["purchased"]
        )

        unchecked = self.client_a.patch(
            f"/api/shopping/{item_id}",
            json={"purchased": False},
            headers=self._headers(),
        )
        self.assertEqual(unchecked.status_code, 200)
        self.assertFalse(unchecked.json()["purchased"])

        persisted_unchecked = self.client_a.get("/api/shopping")
        self.assertFalse(
            next(
                item for item in persisted_unchecked.json()["items"]
                if item["id"] == item_id
            )["purchased"]
        )
        with self.database.SessionLocal() as db:
            stored = db.get(self.database.ShoppingItem, item_id)
            grocery = db.execute(
                select(self.database.GroceryItem).where(
                    self.database.GroceryItem.user_id == self.user_a_id,
                    self.database.GroceryItem.name == "Checkbox Test Item",
                )
            ).scalar_one_or_none()
        self.assertEqual(stored.user_id, self.user_a_id)
        self.assertEqual(stored.purchased, 0)
        self.assertIsNone(grocery)

    def test_shopping_data_isolated_and_legacy_rows_hidden(self) -> None:
        user_a_id = self._seed_shopping_item(self.user_a_id, name="A item")
        user_b_id = self._seed_shopping_item(self.user_b_id, name="B item")
        legacy_id = self._seed_shopping_item(None, name="Legacy")
        list_a = self.client_a.get("/api/shopping").json()["items"]
        list_b = self.client_b.get("/api/shopping").json()["items"]
        self.assertEqual({item["id"] for item in list_a}, {user_a_id})
        self.assertEqual({item["id"] for item in list_b}, {user_b_id})
        self.assertNotIn(legacy_id, {item["id"] for item in list_a})

        update = self.client_a.patch(
            f"/api/shopping/{user_b_id}",
            json={"name": "Takeover"},
            headers=self._headers(),
        )
        deletion = self.client_a.delete(
            f"/api/shopping/{user_b_id}",
            headers=self._headers(),
        )
        self.assertEqual(update.status_code, 404)
        self.assertEqual(deletion.status_code, 404)

    def test_invalid_shopping_payloads_and_missing_authentication(self) -> None:
        invalid = self.client_a.post(
            "/api/shopping",
            json={"name": "   "},
            headers=self._headers(),
        )
        self.assertEqual(invalid.status_code, 400)
        self.assertEqual(
            invalid.json(),
            {"error": "Shopping item name is required."},
        )
        bad_update = self.client_a.patch(
            "/api/shopping/1",
            json={"purchased": "yes"},
            headers=self._headers(),
        )
        self.assertEqual(bad_update.status_code, 400)

        with TestClient(self.app) as anonymous:
            responses = (
                anonymous.get("/api/shopping"),
                anonymous.post(
                    "/api/shopping",
                    json={"name": "Unauthenticated"},
                    headers=self._headers(),
                ),
                anonymous.post(
                    "/api/shopping/generate",
                    headers=self._headers(),
                ),
                anonymous.put(
                    "/api/budget",
                    json={"monthly_budget": 500, "household_size": 2},
                    headers=self._headers(),
                ),
            )
        self.assertEqual([response.status_code for response in responses], [401] * 4)

    def test_delete_shopping_item_is_owned_and_returns_existing_shape(self) -> None:
        item_id = self._seed_shopping_item(self.user_a_id)
        response = self.client_a.delete(
            f"/api/shopping/{item_id}",
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"deleted": True, "id": item_id})
        with self.database.SessionLocal() as db:
            self.assertIsNone(db.get(self.database.ShoppingItem, item_id))

    def test_generate_shopping_list_caps_items_and_is_idempotent(self) -> None:
        first = self.client_a.post(
            "/api/shopping/generate",
            headers=self._headers(),
        )
        second = self.client_a.post(
            "/api/shopping/generate",
            headers=self._headers(),
        )
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json()["added_count"], 5)
        self.assertEqual(len(first.json()["items"]), 5)
        self.assertTrue(all(item["source"] == "restock" for item in first.json()["items"]))
        self.assertEqual(second.json(), {"added_count": 0, "items": []})

    def test_generate_restock_includes_expiring_owned_item_but_not_legacy_item(self) -> None:
        self._seed_grocery(self.user_a_id, "Almost Expired Pear", days_until_expiry=1)
        self._seed_grocery(self.user_b_id, "B Almost Expired Pear", days_until_expiry=1)
        self._seed_grocery(None, "Legacy Expired Produce", days_until_expiry=1)
        response = self.client_a.post(
            "/api/shopping/generate",
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 200)
        names = {item["name"] for item in response.json()["items"]}
        self.assertIn("Almost Expired Pear", names)
        self.assertNotIn("B Almost Expired Pear", names)
        self.assertNotIn("Legacy Expired Produce", names)

    def test_move_to_fridge_transfers_item_and_preserves_quantity(self) -> None:
        item_id = self._seed_shopping_item(
            self.user_a_id,
            name="Moved Oat Milk",
            category="Beverages",
            quantity=3.5,
            unit="cartons",
            estimated_cost=4.75,
        )
        response = self.client_a.post(
            f"/api/shopping/{item_id}/move-to-fridge",
            json={"days_until_expiry": 10},
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 200)
        grocery = response.json()
        self.assertEqual(grocery["name"], "Moved Oat Milk")
        self.assertEqual(grocery["quantity"], 3.5)
        self.assertEqual(grocery["estimated_cost"], 4.75)
        self.assertEqual(grocery["notes"], "Moved from shopping list")
        with self.database.SessionLocal() as db:
            self.assertIsNone(db.get(self.database.ShoppingItem, item_id))
            stored_grocery = db.get(self.database.GroceryItem, grocery["id"])
        self.assertEqual(stored_grocery.user_id, self.user_a_id)

    def test_user_cannot_move_another_users_shopping_item(self) -> None:
        item_id = self._seed_shopping_item(self.user_b_id)
        response = self.client_a.post(
            f"/api/shopping/{item_id}/move-to-fridge",
            json={"days_until_expiry": 7},
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 404)
        with self.database.SessionLocal() as db:
            self.assertIsNotNone(db.get(self.database.ShoppingItem, item_id))

    def test_budget_clamps_values_and_isolated_by_user(self) -> None:
        response = self.client_a.put(
            "/api/budget",
            json={"monthly_budget": 30000, "household_size": 40},
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["monthly_budget"], 20000)
        self.assertEqual(response.json()["household_size"], 16)
        self.assertEqual(self.client_b.get("/api/shopping").json()["budget"]["monthly_budget"], 420)

        defaults = self.client_b.put(
            "/api/budget",
            json={"monthly_budget": 0, "household_size": 0},
            headers=self._headers(),
        )
        self.assertEqual(defaults.status_code, 200)
        self.assertEqual(defaults.json()["monthly_budget"], 420)
        self.assertEqual(defaults.json()["household_size"], 2)

    def test_budget_rejects_non_numeric_values_without_internal_errors(self) -> None:
        response = self.client_a.put(
            "/api/budget",
            json={"monthly_budget": "invalid", "household_size": 2},
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("error", response.json())


if __name__ == "__main__":
    unittest.main()
