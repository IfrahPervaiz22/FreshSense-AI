import importlib
import os
import shutil
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

from fastapi.testclient import TestClient
from sqlalchemy import delete, event, select
from sqlalchemy.exc import OperationalError


BACKEND_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_ROOT.parent
SOURCE_DATABASE = PROJECT_ROOT / "data" / "freshsense.sqlite"


class GroceryApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if not SOURCE_DATABASE.is_file():
            raise FileNotFoundError("The source SQLite database required by this test is missing.")

        cls.temp_directory = tempfile.TemporaryDirectory(prefix="freshsense grocery tests-")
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

        now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace(
            "+00:00",
            "Z",
        )
        with cls.database.SessionLocal() as db:
            cls.user_a = cls.database.User(
                name="Grocery Test User A",
                email="grocery-test-a@example.test",
                password_hash=cls.auth.hash_password("Grocery-Test-Password-A"),
                created_at=now,
            )
            cls.user_b = cls.database.User(
                name="Grocery Test User B",
                email="grocery-test-b@example.test",
                password_hash=cls.auth.hash_password("Grocery-Test-Password-B"),
                created_at=now,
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

    def setUp(self) -> None:
        with self.database.SessionLocal() as db:
            db.execute(
                delete(self.database.GroceryItem).where(
                    self.database.GroceryItem.user_id.in_(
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
    def _headers(origin: str = "http://testserver") -> dict[str, str]:
        return {"Origin": origin}

    def _create_payload(self, **overrides) -> dict:
        payload = {
            "name": "FreshSense Apple",
            "category": "Produce",
            "quantity": 2,
            "unit": "pcs",
            "expiry_date": (date.today() + timedelta(days=4)).isoformat(),
            "storage_location": "Fridge",
            "estimated_cost": 3.75,
            "notes": "Synthetic test data",
        }
        payload.update(overrides)
        return payload

    def _seed_grocery(
        self,
        user_id: Optional[int],
        *,
        name: str = "Seeded Apple",
        status: str = "active",
        estimated_cost: float = 3.75,
    ) -> int:
        item = self.database.GroceryItem(
            name=name,
            category="Produce",
            quantity=1,
            unit="pcs",
            purchase_date=date.today().isoformat(),
            expiry_date=(date.today() + timedelta(days=4)).isoformat(),
            storage_location="Fridge",
            estimated_cost=estimated_cost,
            status=status,
            notes="",
            created_at=datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace(
                "+00:00",
                "Z",
            ),
            user_id=user_id,
        )
        with self.database.SessionLocal() as db:
            db.add(item)
            db.commit()
            db.refresh(item)
            return item.id

    def test_list_defaults_to_active_and_returns_enriched_user_owned_items(self) -> None:
        owned_active_id = self._seed_grocery(self.user_a_id, name="A active")
        self._seed_grocery(self.user_a_id, name="A wasted", status="wasted")
        self._seed_grocery(self.user_b_id, name="B active")
        self._seed_grocery(None, name="Legacy unowned")

        response = self.client_a.get("/api/groceries")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["id"] for item in response.json()], [owned_active_id])
        item = response.json()[0]
        self.assertEqual(item["user_id"], self.user_a_id)
        self.assertIn("days_until_expiry", item)
        self.assertIn("waste_risk", item)
        self.assertEqual(response.headers["cache-control"], "no-store")

    def test_list_status_filter_all_and_specific_status(self) -> None:
        active_id = self._seed_grocery(self.user_a_id, name="Active item")
        wasted_id = self._seed_grocery(
            self.user_a_id,
            name="Wasted item",
            status="wasted",
        )
        self._seed_grocery(self.user_b_id, name="Other user's item")

        active = self.client_a.get("/api/groceries?status=active")
        wasted = self.client_a.get("/api/groceries?status=wasted")
        all_items = self.client_a.get("/api/groceries?status=all")
        self.assertEqual([item["id"] for item in active.json()], [active_id])
        self.assertEqual([item["id"] for item in wasted.json()], [wasted_id])
        self.assertEqual(
            {item["id"] for item in all_items.json()},
            {active_id, wasted_id},
        )

    def test_create_uses_authenticated_owner_and_existing_response_shape(self) -> None:
        response = self.client_a.post(
            "/api/groceries",
            json=self._create_payload(
                user_id=self.user_b_id,
                status="wasted",
                purchase_date="2026-12-20",
            ),
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 201)
        item = response.json()
        self.assertEqual(item["name"], "FreshSense Apple")
        self.assertEqual(item["user_id"], self.user_a_id)
        self.assertEqual(item["status"], "active")
        self.assertEqual(item["purchase_date"], "2026-12-20")
        self.assertEqual(item["quantity"], 2.0)
        self.assertIn("recommendation", item)
        self.assertEqual(response.headers["cache-control"], "no-store")

    def test_create_defaults_and_clamps_match_express_behavior(self) -> None:
        response = self.client_a.post(
            "/api/groceries",
            json={
                "name": "Minimal item",
                "expiry_date": (date.today() + timedelta(days=1)).isoformat(),
                "quantity": 0,
                "estimated_cost": -2,
            },
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 201)
        item = response.json()
        self.assertEqual(item["category"], "Produce")
        self.assertEqual(item["quantity"], 0.1)
        self.assertEqual(item["unit"], "pcs")
        self.assertEqual(item["storage_location"], "Fridge")
        self.assertEqual(item["estimated_cost"], 0)
        self.assertEqual(item["status"], "active")
        expected_purchase_date = (
            datetime.now()
            .astimezone()
            .replace(hour=0, minute=0, second=0, microsecond=0)
            .astimezone(timezone.utc)
            .date()
            .isoformat()
        )
        self.assertEqual(item["purchase_date"], expected_purchase_date)

    def test_update_changes_allowed_fields_and_ignores_user_id(self) -> None:
        item_id = self._seed_grocery(self.user_a_id)
        response = self.client_a.patch(
            f"/api/groceries/{item_id}",
            json={
                "name": "Updated Apple",
                "quantity": 4,
                "estimated_cost": 7.25,
                "notes": "Updated note",
                "user_id": self.user_b_id,
                "created_at": "spoofed",
            },
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 200)
        updated = response.json()
        self.assertEqual(updated["name"], "Updated Apple")
        self.assertEqual(updated["quantity"], 4)
        self.assertEqual(updated["estimated_cost"], 7.25)
        self.assertEqual(updated["notes"], "Updated note")
        self.assertEqual(updated["user_id"], self.user_a_id)
        self.assertNotEqual(updated["created_at"], "spoofed")

    def test_delete_returns_existing_contract_and_removes_only_owned_item(self) -> None:
        item_id = self._seed_grocery(self.user_a_id)
        response = self.client_a.delete(
            f"/api/groceries/{item_id}",
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"deleted": True, "id": item_id})
        with self.database.SessionLocal() as db:
            self.assertIsNone(db.get(self.database.GroceryItem, item_id))

    def test_invalid_create_and_patch_inputs_return_400(self) -> None:
        invalid_create_payloads = (
            {"expiry_date": "2026-12-31"},
            {"name": "Missing expiry"},
            self._create_payload(quantity="NaN"),
            self._create_payload(expiry_date="not-a-date"),
            self._create_payload(category="Unknown"),
        )
        for payload in invalid_create_payloads:
            with self.subTest(payload=payload):
                response = self.client_a.post(
                    "/api/groceries",
                    json=payload,
                    headers=self._headers(),
                )
                self.assertEqual(response.status_code, 400)
                self.assertIn("error", response.json())

        item_id = self._seed_grocery(self.user_a_id)
        invalid_patch = self.client_a.patch(
            f"/api/groceries/{item_id}",
            json={"status": ["wasted"]},
            headers=self._headers(),
        )
        self.assertEqual(invalid_patch.status_code, 400)

    def test_missing_authentication_is_rejected_for_all_grocery_methods(self) -> None:
        with TestClient(self.app) as anonymous:
            responses = (
                anonymous.get("/api/groceries"),
                anonymous.post(
                    "/api/groceries",
                    json=self._create_payload(),
                    headers=self._headers(),
                ),
                anonymous.patch(
                    "/api/groceries/1",
                    json={"status": "wasted"},
                    headers=self._headers(),
                ),
                anonymous.delete(
                    "/api/groceries/1",
                    headers=self._headers(),
                ),
            )
        self.assertEqual([response.status_code for response in responses], [401] * 4)
        self.assertTrue(all(response.json()["error"] == "Authentication required." for response in responses))

    def test_unsafe_grocery_mutation_requires_same_origin(self) -> None:
        response = self.client_a.post(
            "/api/groceries",
            json=self._create_payload(),
            headers=self._headers("https://untrusted.example"),
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(
            response.json(),
            {"error": "This request origin is not allowed."},
        )

    def test_users_cannot_list_update_or_delete_each_others_items(self) -> None:
        item_b_id = self._seed_grocery(self.user_b_id, name="B private item")
        item_a_id = self._seed_grocery(self.user_a_id, name="A private item")

        list_a = self.client_a.get("/api/groceries?status=all")
        list_b = self.client_b.get("/api/groceries?status=all")
        self.assertEqual({row["id"] for row in list_a.json()}, {item_a_id})
        self.assertEqual({row["id"] for row in list_b.json()}, {item_b_id})

        update_b = self.client_a.patch(
            f"/api/groceries/{item_b_id}",
            json={"name": "Attempted takeover"},
            headers=self._headers(),
        )
        delete_b = self.client_a.delete(
            f"/api/groceries/{item_b_id}",
            headers=self._headers(),
        )
        self.assertEqual(update_b.status_code, 404)
        self.assertEqual(delete_b.status_code, 404)
        with self.database.SessionLocal() as db:
            item_b = db.get(self.database.GroceryItem, item_b_id)
        self.assertEqual(item_b.name, "B private item")
        self.assertEqual(item_b.user_id, self.user_b_id)

    def test_legacy_unowned_groceries_are_hidden(self) -> None:
        legacy_id = self._seed_grocery(None, name="Legacy item")
        response = self.client_a.get("/api/groceries?status=all")
        self.assertEqual(response.status_code, 200)
        self.assertNotIn(legacy_id, {item["id"] for item in response.json()})

    def test_invalid_and_missing_item_ids_match_express_statuses(self) -> None:
        invalid_id = self.client_a.patch(
            "/api/groceries/not-an-id",
            json={"status": "wasted"},
            headers=self._headers(),
        )
        missing_patch = self.client_a.patch(
            "/api/groceries/2147483647",
            json={"status": "wasted"},
            headers=self._headers(),
        )
        missing_delete = self.client_a.delete(
            "/api/groceries/2147483647",
            headers=self._headers(),
        )
        self.assertEqual(invalid_id.status_code, 400)
        self.assertEqual(missing_patch.status_code, 404)
        self.assertEqual(missing_delete.status_code, 404)
        self.assertEqual(missing_patch.json(), {"error": "Grocery item not found."})

    def test_waste_and_savings_transitions_update_current_owned_month(self) -> None:
        wasted_id = self._seed_grocery(
            self.user_a_id,
            name="Wasted transition",
            estimated_cost=4.25,
        )
        consumed_id = self._seed_grocery(
            self.user_a_id,
            name="Consumed transition",
            estimated_cost=6.50,
        )
        self._seed_grocery(
            self.user_b_id,
            name="Other user transition",
            estimated_cost=9.00,
        )
        current_month = datetime.now(timezone.utc)
        current_month_index = current_month.year * 12 + current_month.month
        with self.database.SessionLocal() as db:
            db.add_all(
                [
                    self.database.MonthlyWasteHistory(
                        month_label="Earlier",
                        month_index=current_month_index - 1,
                        waste_cost=10,
                        saved_cost=20,
                        spend_cost=100,
                        items_saved=2,
                        items_wasted=1,
                        user_id=self.user_a_id,
                    ),
                    self.database.MonthlyWasteHistory(
                        month_label=current_month.strftime("%b %Y"),
                        month_index=current_month_index,
                        waste_cost=30,
                        saved_cost=40,
                        spend_cost=200,
                        items_saved=4,
                        items_wasted=3,
                        user_id=self.user_a_id,
                    ),
                    self.database.MonthlyWasteHistory(
                        month_label="Other user",
                        month_index=9,
                        waste_cost=50,
                        saved_cost=60,
                        spend_cost=300,
                        items_saved=6,
                        items_wasted=5,
                        user_id=self.user_b_id,
                    ),
                ]
            )
            db.commit()

        wasted = self.client_a.patch(
            f"/api/groceries/{wasted_id}",
            json={"status": "wasted"},
            headers=self._headers(),
        )
        consumed = self.client_a.patch(
            f"/api/groceries/{consumed_id}",
            json={"status": "consumed"},
            headers=self._headers(),
        )
        self.assertEqual(wasted.status_code, 200)
        self.assertEqual(consumed.status_code, 200)

        with self.database.SessionLocal() as db:
            history = db.execute(
                select(self.database.MonthlyWasteHistory)
                .where(self.database.MonthlyWasteHistory.user_id == self.user_a_id)
                .order_by(self.database.MonthlyWasteHistory.month_index)
            ).scalars().all()
            other_history = db.execute(
                select(self.database.MonthlyWasteHistory).where(
                    self.database.MonthlyWasteHistory.user_id == self.user_b_id
                )
            ).scalar_one()
            self.assertEqual(
                (
                    history[0].waste_cost,
                    history[0].saved_cost,
                    history[0].items_wasted,
                    history[0].items_saved,
                ),
                (10, 20, 1, 2),
            )
            self.assertEqual(
                (
                    history[1].waste_cost,
                    history[1].saved_cost,
                    history[1].items_wasted,
                    history[1].items_saved,
                ),
                (34.25, 46.5, 4, 5),
            )
            self.assertEqual(
                (
                    other_history.waste_cost,
                    other_history.saved_cost,
                    other_history.items_wasted,
                    other_history.items_saved,
                ),
                (50, 60, 5, 6),
            )

    def test_first_status_transitions_create_current_month_history_for_owner(self) -> None:
        wasted_id = self._seed_grocery(
            self.user_a_id,
            name="First wasted transition",
            estimated_cost=4.25,
        )
        consumed_id = self._seed_grocery(
            self.user_a_id,
            name="First consumed transition",
            estimated_cost=6.50,
        )
        current_month = datetime.now(timezone.utc)
        current_month_index = current_month.year * 12 + current_month.month

        wasted = self.client_a.patch(
            f"/api/groceries/{wasted_id}",
            json={"status": "wasted"},
            headers=self._headers(),
        )
        consumed = self.client_a.patch(
            f"/api/groceries/{consumed_id}",
            json={"status": "consumed"},
            headers=self._headers(),
        )

        self.assertEqual(wasted.status_code, 200)
        self.assertEqual(consumed.status_code, 200)
        savings = self.client_a.get("/api/savings")
        self.assertEqual(savings.status_code, 200)
        data = savings.json()
        self.assertEqual(len(data["history"]), 1)
        self.assertEqual(data["history"][0]["month_index"], current_month_index)
        self.assertEqual(
            data["history"][0]["month_label"],
            current_month.strftime("%b %Y"),
        )
        self.assertEqual(data["history"][0]["waste_cost"], 4.25)
        self.assertEqual(data["history"][0]["saved_cost"], 6.5)
        self.assertEqual(data["history"][0]["items_wasted"], 1)
        self.assertEqual(data["history"][0]["items_saved"], 1)
        self.assertEqual(data["cumulative_waste"], 4.25)
        self.assertEqual(data["cumulative_saved"], 6.5)

        other_user_savings = self.client_b.get("/api/savings")
        self.assertEqual(other_user_savings.status_code, 200)
        self.assertEqual(other_user_savings.json()["history"], [])
        self.assertEqual(other_user_savings.json()["cumulative_waste"], 0)
        self.assertEqual(other_user_savings.json()["cumulative_saved"], 0)

    def test_database_errors_return_generic_messages(self) -> None:
        def fail_grocery_select(connection, cursor, statement, parameters, context, executemany):
            if "FROM grocery_items" in statement:
                raise OperationalError(
                    statement,
                    parameters,
                    RuntimeError("private database details"),
                )

        event.listen(self.database.engine, "before_cursor_execute", fail_grocery_select)
        try:
            response = self.client_a.get("/api/groceries")
        finally:
            event.remove(self.database.engine, "before_cursor_execute", fail_grocery_select)
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json(), {"error": "Failed to load groceries."})
        self.assertNotIn("private database details", response.text)


if __name__ == "__main__":
    unittest.main()
