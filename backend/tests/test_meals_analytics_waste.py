import importlib
import json
import os
import shutil
import sys
import tempfile
import unittest
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import delete


BACKEND_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_ROOT.parent
SOURCE_DATABASE = PROJECT_ROOT / "data" / "freshsense.sqlite"


class MealsAnalyticsWasteApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if not SOURCE_DATABASE.is_file():
            raise FileNotFoundError("The source SQLite database required by this test is missing.")

        cls.temp_directory = tempfile.TemporaryDirectory(
            prefix="freshsense meals-analytics-waste tests-"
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
        cls.waste_router = importlib.import_module("app.routers.waste")
        cls.app = cls.main.app

        timestamp = cls._now_iso()
        with cls.database.SessionLocal() as db:
            cls.user_a = cls.database.User(
                name="Meals Analytics User A",
                email=f"meals-user-a-{uuid.uuid4()}@example.test",
                password_hash=cls.auth.hash_password("Meals-Test-Password-A"),
                created_at=timestamp,
            )
            cls.user_b = cls.database.User(
                name="Meals Analytics User B",
                email=f"meals-user-b-{uuid.uuid4()}@example.test",
                password_hash=cls.auth.hash_password("Meals-Test-Password-B"),
                created_at=timestamp,
            )
            db.add_all((cls.user_a, cls.user_b))
            db.flush()
            cls.user_a_id = cls.user_a.id
            cls.user_b_id = cls.user_b.id
            cls.token_a = cls.auth.add_auth_session(db, cls.user_a_id)
            cls.token_b = cls.auth.add_auth_session(db, cls.user_b_id)
            db.commit()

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
                delete(self.database.MonthlyWasteHistory).where(
                    self.database.MonthlyWasteHistory.user_id.in_(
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
        self.client = TestClient(self.app)
        self.addCleanup(self.client_a.close)
        self.addCleanup(self.client_b.close)
        self.addCleanup(self.client.close)

    def _authorized_client(self, token: str) -> TestClient:
        client = TestClient(self.app)
        client.cookies.set("freshsense_session", token)
        return client

    @staticmethod
    def _headers(origin: str = "http://testserver") -> dict[str, str]:
        return {"Origin": origin}

    def _seed_recipe(self, user_id: int, recipe_id: str) -> None:
        recipe = self.database.Recipe(
            id=recipe_id,
            owner_user_id=user_id,
            is_system=0,
            title="Roasted Test Vegetables",
            description="Test recipe",
            image=None,
            original_servings=2,
            ingredients_json=json.dumps(
                [{"name": "Carrots", "quantity": 2, "unit": "pcs"}]
            ),
            steps_json=json.dumps(["Roast the carrots."]),
            prep_minutes=20,
            calories_per_serving=230.625,
            dietary_tags_json="[]",
            accent_label="Your recipe",
            created_at=self._now_iso(),
            updated_at=self._now_iso(),
        )
        with self.database.SessionLocal() as db:
            db.add(recipe)
            db.commit()

    def _seed_grocery(
        self,
        user_id: int | None,
        *,
        name: str,
        days_until_expiry: int,
        estimated_cost: float,
        category: str = "Produce",
        quantity: float = 1,
        status: str = "active",
    ) -> int:
        item = self.database.GroceryItem(
            name=name,
            category=category,
            quantity=quantity,
            unit="pcs",
            purchase_date=date.today().isoformat(),
            expiry_date=(date.today() + timedelta(days=days_until_expiry)).isoformat(),
            storage_location="Fridge",
            estimated_cost=estimated_cost,
            status=status,
            notes="",
            created_at=self._now_iso(),
            user_id=user_id,
        )
        with self.database.SessionLocal() as db:
            db.add(item)
            db.commit()
            db.refresh(item)
            return item.id

    def _seed_shopping(
        self,
        user_id: int | None,
        *,
        name: str,
        quantity: float,
        estimated_cost: float,
        purchased: bool = False,
    ) -> None:
        item = self.database.ShoppingItem(
            name=name,
            category="Produce",
            quantity=quantity,
            unit="pcs",
            estimated_cost=estimated_cost,
            purchased=int(purchased),
            source="manual",
            created_at=self._now_iso(),
            user_id=user_id,
        )
        with self.database.SessionLocal() as db:
            db.add(item)
            db.commit()

    def _seed_history(
        self,
        user_id: int | None,
        *,
        month_index: int,
        month_label: str,
        waste_cost: float,
        saved_cost: float,
        spend_cost: float,
        items_saved: int,
        items_wasted: int,
    ) -> None:
        history = self.database.MonthlyWasteHistory(
            month_label=month_label,
            month_index=month_index,
            waste_cost=waste_cost,
            saved_cost=saved_cost,
            spend_cost=spend_cost,
            items_saved=items_saved,
            items_wasted=items_wasted,
            user_id=user_id,
        )
        with self.database.SessionLocal() as db:
            db.add(history)
            db.commit()

    def _seed_budget(self, user_id: int, monthly_budget: float, household_size: int) -> None:
        settings = self.database.UserBudgetSettings(
            user_id=user_id,
            monthly_budget=monthly_budget,
            household_size=household_size,
            updated_at=self._now_iso(),
        )
        with self.database.SessionLocal() as db:
            db.add(settings)
            db.commit()

    @staticmethod
    def _meal_payload(**overrides) -> dict:
        payload = {
            "day_of_week": "Monday",
            "meal_type": "Dinner",
            "title": "Custom meal",
            "recipe_id": None,
            "servings": 1,
            "calories": 100,
            "notes": "",
        }
        payload.update(overrides)
        return payload

    def test_meal_crud_recalculates_recipe_calories_and_persists_owner(self) -> None:
        recipe_id = f"test-recipe-{uuid.uuid4()}"
        self._seed_recipe(self.user_a_id, recipe_id)
        created = self.client_a.post(
            "/api/meals",
            json=self._meal_payload(
                title="Untrusted title",
                recipe_id=recipe_id,
                servings=4,
                calories=1,
                user_id=self.user_b_id,
            ),
            headers=self._headers(),
        )
        self.assertEqual(created.status_code, 201)
        meal = created.json()
        self.assertEqual(meal["title"], "Roasted Test Vegetables")
        self.assertEqual(meal["servings"], 4)
        self.assertEqual(meal["calories"], 923)
        self.assertEqual(meal["user_id"], self.user_a_id)

        listed = self.client_a.get("/api/meals")
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.json(), [meal])
        self.assertEqual(self.client_b.get("/api/meals").json(), [])

        updated = self.client_a.patch(
            f"/api/meals/{meal['id']}",
            json=self._meal_payload(
                day_of_week="Wednesday",
                meal_type="Lunch",
                title="Ignored title",
                recipe_id=recipe_id,
                servings=2,
                calories=999,
                notes="Updated meal",
            ),
            headers=self._headers(),
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.json()["calories"], 461)
        self.assertEqual(updated.json()["day_of_week"], "Wednesday")
        self.assertEqual(updated.json()["notes"], "Updated meal")
        self.assertEqual(self.client_a.get("/api/meals").json()[0], updated.json())

        self.assertEqual(
            self.client_b.patch(
                f"/api/meals/{meal['id']}",
                json=self._meal_payload(),
                headers=self._headers(),
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client_b.delete(
                f"/api/meals/{meal['id']}",
                headers=self._headers(),
            ).status_code,
            404,
        )
        removed = self.client_a.delete(
            f"/api/meals/{meal['id']}",
            headers=self._headers(),
        )
        self.assertEqual(removed.status_code, 200)
        self.assertEqual(removed.json(), {"deleted": True})
        self.assertEqual(self.client_a.get("/api/meals").json(), [])

    def test_meals_reject_invalid_values_private_recipes_and_missing_auth(self) -> None:
        self.assertEqual(self.client.get("/api/meals").status_code, 401)
        self.assertEqual(
            self.client.post(
                "/api/meals",
                json=self._meal_payload(),
                headers=self._headers(),
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client_a.post("/api/meals", json=self._meal_payload()).status_code,
            403,
        )
        invalid_payloads = (
            self._meal_payload(day_of_week=[]),
            self._meal_payload(meal_type="Snack"),
            self._meal_payload(servings=True),
            self._meal_payload(servings=21),
            self._meal_payload(servings=2.5),
            self._meal_payload(title=""),
            self._meal_payload(calories="100"),
            self._meal_payload(notes="x" * 501),
        )
        for payload in invalid_payloads:
            with self.subTest(payload=payload):
                response = self.client_a.post(
                    "/api/meals",
                    json=payload,
                    headers=self._headers(),
                )
                self.assertEqual(response.status_code, 400)
                self.assertIn("error", response.json())

        private_recipe_id = f"private-recipe-{uuid.uuid4()}"
        self._seed_recipe(self.user_b_id, private_recipe_id)
        private_recipe = self.client_a.post(
            "/api/meals",
            json=self._meal_payload(recipe_id=private_recipe_id),
            headers=self._headers(),
        )
        self.assertEqual(private_recipe.status_code, 400)
        self.assertEqual(self.client_a.get("/api/meals").json(), [])

    def test_legacy_unowned_meals_remain_hidden(self) -> None:
        legacy = self.database.MealPlan(
            day_of_week="Friday",
            meal_type="Lunch",
            title="Legacy unowned meal",
            recipe_id=None,
            calories=250,
            notes="",
            user_id=None,
            servings=1,
        )
        with self.database.SessionLocal() as db:
            db.add(legacy)
            db.commit()
        self.assertEqual(self.client_a.get("/api/meals").json(), [])
        self.assertEqual(self.client_b.get("/api/meals").json(), [])

    def test_dashboard_returns_user_scoped_database_statistics_and_contract(self) -> None:
        self._seed_grocery(
            self.user_a_id,
            name="Soon milk",
            days_until_expiry=2,
            estimated_cost=4,
            category="Dairy & Eggs",
            quantity=3,
        )
        self._seed_grocery(
            self.user_a_id,
            name="Expired bread",
            days_until_expiry=-1,
            estimated_cost=2.5,
            category="Bakery",
            quantity=2,
        )
        self._seed_grocery(
            self.user_a_id,
            name="Later beans",
            days_until_expiry=12,
            estimated_cost=7,
            category="Pantry",
        )
        self._seed_grocery(
            self.user_b_id,
            name="B private",
            days_until_expiry=1,
            estimated_cost=900,
        )
        self._seed_grocery(
            None,
            name="Legacy private",
            days_until_expiry=1,
            estimated_cost=700,
        )
        self._seed_shopping(
            self.user_a_id,
            name="A unpurchased",
            quantity=2,
            estimated_cost=2.5,
        )
        self._seed_shopping(
            self.user_a_id,
            name="A purchased",
            quantity=3,
            estimated_cost=5,
            purchased=True,
        )
        self._seed_shopping(
            self.user_b_id,
            name="B shopping",
            quantity=10,
            estimated_cost=50,
        )
        self._seed_shopping(
            None,
            name="Legacy shopping",
            quantity=10,
            estimated_cost=100,
        )
        self._seed_history(
            self.user_a_id,
            month_index=1,
            month_label="Nov 2026",
            waste_cost=20,
            saved_cost=5,
            spend_cost=50,
            items_saved=3,
            items_wasted=2,
        )
        self._seed_history(
            self.user_a_id,
            month_index=2,
            month_label="Dec 2026",
            waste_cost=10,
            saved_cost=7.5,
            spend_cost=60,
            items_saved=4,
            items_wasted=1,
        )
        self._seed_history(
            self.user_b_id,
            month_index=3,
            month_label="B private month",
            waste_cost=900,
            saved_cost=900,
            spend_cost=900,
            items_saved=99,
            items_wasted=99,
        )
        self._seed_history(
            None,
            month_index=4,
            month_label="Legacy month",
            waste_cost=700,
            saved_cost=700,
            spend_cost=700,
            items_saved=88,
            items_wasted=88,
        )
        self._seed_budget(self.user_a_id, 300, 3)
        self._seed_budget(self.user_b_id, 900, 9)

        response = self.client_a.get("/api/dashboard")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store")
        data = response.json()
        self.assertEqual(
            set(data),
            {
                "total_active_items",
                "expiring_soon_count",
                "expired_count",
                "estimated_inventory_value",
                "monthly_saved",
                "monthly_waste",
                "monthly_budget",
                "shopping_estimated_total",
                "waste_reduction_rate",
                "expiring_items",
                "monthly_history",
                "category_breakdown",
                "risk_counts",
            },
        )
        self.assertEqual(data["total_active_items"], 3)
        self.assertEqual(data["expiring_soon_count"], 2)
        self.assertEqual(data["expired_count"], 1)
        self.assertEqual(data["estimated_inventory_value"], 13.5)
        self.assertEqual(data["shopping_estimated_total"], 5)
        self.assertEqual(data["monthly_budget"], 300)
        self.assertEqual(data["monthly_saved"], 7.5)
        self.assertEqual(data["monthly_waste"], 10)
        self.assertEqual(data["waste_reduction_rate"], 50)
        self.assertEqual(data["risk_counts"], {"Low": 1, "Medium": 0, "High": 2})
        self.assertEqual([row["month_label"] for row in data["monthly_history"]], ["Nov 2026", "Dec 2026"])
        self.assertTrue(all(row["user_id"] == self.user_a_id for row in data["monthly_history"]))
        self.assertEqual(
            {row["category"]: row["value"] for row in data["category_breakdown"]},
            {"Dairy & Eggs": 4, "Bakery": 2.5, "Pantry": 7},
        )
        self.assertTrue(all(item["user_id"] == self.user_a_id for item in data["expiring_items"]))
        self.assertEqual(self.client_b.get("/api/dashboard").json()["total_active_items"], 1)
        self.assertEqual(self.client.get("/api/dashboard").status_code, 401)

    def test_savings_returns_scoped_cumulative_totals_history_and_charts(self) -> None:
        self._seed_grocery(
            self.user_a_id,
            name="A active",
            days_until_expiry=8,
            estimated_cost=6,
        )
        self._seed_grocery(
            self.user_b_id,
            name="B active",
            days_until_expiry=8,
            estimated_cost=600,
        )
        self._seed_grocery(
            None,
            name="Legacy active",
            days_until_expiry=8,
            estimated_cost=700,
        )
        self._seed_history(
            self.user_a_id,
            month_index=10,
            month_label="October",
            waste_cost=20.25,
            saved_cost=1.1,
            spend_cost=30,
            items_saved=2,
            items_wasted=3,
        )
        self._seed_history(
            self.user_a_id,
            month_index=11,
            month_label="November",
            waste_cost=10.1,
            saved_cost=2.2,
            spend_cost=40,
            items_saved=4,
            items_wasted=1,
        )
        self._seed_history(
            self.user_b_id,
            month_index=12,
            month_label="Private",
            waste_cost=999,
            saved_cost=999,
            spend_cost=999,
            items_saved=99,
            items_wasted=99,
        )
        self._seed_history(
            None,
            month_index=13,
            month_label="Legacy",
            waste_cost=800,
            saved_cost=800,
            spend_cost=800,
            items_saved=80,
            items_wasted=80,
        )
        self._seed_budget(self.user_a_id, 250, 4)

        response = self.client_a.get("/api/savings")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(
            set(data),
            {
                "history",
                "budget",
                "cumulative_saved",
                "cumulative_waste",
                "total_items_saved",
                "total_items_wasted",
                "waste_reduction_rate",
                "category_breakdown",
            },
        )
        self.assertEqual(data["cumulative_saved"], 3.3)
        self.assertEqual(data["cumulative_waste"], 30.35)
        self.assertEqual(data["total_items_saved"], 6)
        self.assertEqual(data["total_items_wasted"], 4)
        self.assertEqual(data["waste_reduction_rate"], 50)
        self.assertEqual(data["budget"]["monthly_budget"], 250)
        self.assertEqual(data["budget"]["household_size"], 4)
        self.assertEqual([row["month_label"] for row in data["history"]], ["October", "November"])
        self.assertTrue(all(row["user_id"] == self.user_a_id for row in data["history"]))
        self.assertEqual(data["category_breakdown"][0]["category"], "Produce")
        self.assertEqual(data["category_breakdown"][0]["value"], 6)
        self.assertEqual(self.client.get("/api/savings").status_code, 401)

    def test_waste_predictions_are_rule_based_and_only_include_owned_inventory(self) -> None:
        self._seed_grocery(
            self.user_a_id,
            name="Expired high",
            days_until_expiry=-2,
            estimated_cost=5.25,
        )
        self._seed_grocery(
            self.user_a_id,
            name="Expiring medium",
            days_until_expiry=4,
            estimated_cost=8,
        )
        self._seed_grocery(
            self.user_a_id,
            name="Fresh low",
            days_until_expiry=10,
            estimated_cost=2.5,
        )
        self._seed_grocery(
            self.user_a_id,
            name="Inactive item",
            days_until_expiry=-3,
            estimated_cost=100,
            status="consumed",
        )
        self._seed_grocery(
            self.user_b_id,
            name="B high",
            days_until_expiry=-1,
            estimated_cost=900,
        )
        self._seed_grocery(
            None,
            name="Legacy high",
            days_until_expiry=-1,
            estimated_cost=700,
        )

        response = self.client_a.get("/api/waste/predictions")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store")
        data = response.json()
        self.assertEqual(data["counts"], {"Low": 1, "Medium": 1, "High": 1})
        self.assertEqual(data["value_at_risk"], 13.25)
        self.assertEqual(
            [item["name"] for item in data["items"]],
            ["Expired high", "Expiring medium", "Fresh low"],
        )
        self.assertTrue(all(item["user_id"] == self.user_a_id for item in data["items"]))
        self.assertEqual(data["model_info"]["status"], "untrained_placeholder")
        self.assertEqual(data["model_info"]["endpoint"], "/api/ml/predict-waste-risk")
        self.assertEqual(self.client.get("/api/waste/predictions").status_code, 401)

    def test_ml_waste_endpoint_requires_auth_and_limits_features_to_current_user(self) -> None:
        owned_id = self._seed_grocery(
            self.user_a_id,
            name="A feature",
            days_until_expiry=3,
            estimated_cost=3,
        )
        self._seed_grocery(
            self.user_b_id,
            name="B feature",
            days_until_expiry=3,
            estimated_cost=3,
        )
        self._seed_grocery(
            None,
            name="Legacy feature",
            days_until_expiry=3,
            estimated_cost=3,
        )
        self._seed_grocery(
            self.user_a_id,
            name="Inactive feature",
            days_until_expiry=3,
            estimated_cost=3,
            status="wasted",
        )

        self.assertEqual(
            self.client.post(
                "/api/ml/predict-waste-risk",
                json={},
                headers=self._headers(),
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client_a.post("/api/ml/predict-waste-risk", json={}).status_code,
            403,
        )
        captured_features = []
        original_predictor = self.waste_router.predict_waste_risk_sklearn

        def capture_user_features(features):
            captured_features.extend(features)
            return original_predictor(features)

        with patch.object(
            self.waste_router,
            "predict_waste_risk_sklearn",
            side_effect=capture_user_features,
        ):
            response = self.client_a.post(
                "/api/ml/predict-waste-risk",
                json={},
                headers=self._headers(),
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["model_status"], "untrained_placeholder")
        self.assertEqual(response.json()["predictions"], [])
        self.assertEqual([feature["id"] for feature in captured_features], [owned_id])
        self.assertEqual(response.headers["cache-control"], "no-store")


if __name__ == "__main__":
    unittest.main()
