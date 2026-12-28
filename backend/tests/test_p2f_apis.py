import importlib
import json
import os
import shutil
import sys
import tempfile
import unittest
import uuid
from datetime import date, datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import delete, select


BACKEND_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_ROOT.parent
SOURCE_DATABASE = PROJECT_ROOT / "data" / "freshsense.sqlite"


class RemainingApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if not SOURCE_DATABASE.is_file():
            raise FileNotFoundError("The source SQLite database required by this test is missing.")

        cls.temp_directory = tempfile.TemporaryDirectory(
            prefix="freshsense p2f api tests-"
        )
        cls.test_database = Path(cls.temp_directory.name) / "freshsense-test.sqlite"
        shutil.copy2(SOURCE_DATABASE, cls.test_database)
        cls.previous_environment = {
            key: os.environ.get(key)
            for key in ("FRESHSENSE_DB_PATH", "APP_URL", "NODE_ENV", "GEMINI_API_KEY")
        }
        os.environ["FRESHSENSE_DB_PATH"] = str(cls.test_database)
        os.environ["APP_URL"] = "http://testserver:80/"
        os.environ.pop("NODE_ENV", None)
        os.environ.pop("GEMINI_API_KEY", None)
        cls._purge_backend_modules()

        cls.database = importlib.import_module("app.database")
        cls.auth = importlib.import_module("app.auth")
        cls.main = importlib.import_module("main")
        cls.gemini = importlib.import_module("app.gemini")
        cls.assistant_router = importlib.import_module("app.routers.assistant")
        cls.vision_router = importlib.import_module("app.routers.vision")
        cls.app = cls.main.app

        created_at = cls._now_iso()
        with cls.database.SessionLocal() as db:
            cls.user_a = cls.database.User(
                name="P2F Test User A",
                email=f"p2f-a-{uuid.uuid4()}@example.test",
                password_hash=cls.auth.hash_password("P2F-Test-Password-A"),
                created_at=created_at,
            )
            cls.user_b = cls.database.User(
                name="P2F Test User B",
                email=f"p2f-b-{uuid.uuid4()}@example.test",
                password_hash=cls.auth.hash_password("P2F-Test-Password-B"),
                created_at=created_at,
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
            for model in (
                self.database.CalorieLog,
                self.database.AssistantMessage,
                self.database.GroceryItem,
                self.database.ShoppingItem,
                self.database.MonthlyWasteHistory,
            ):
                db.execute(
                    delete(model).where(
                        model.user_id.in_((self.user_a_id, self.user_b_id))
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

    def _seed_grocery(
        self,
        user_id: int | None,
        name: str,
        *,
        status: str = "active",
        estimated_cost: float = 4.5,
    ) -> int:
        item = self.database.GroceryItem(
            name=name,
            category="Produce",
            quantity=2,
            unit="pcs",
            purchase_date=date.today().isoformat(),
            expiry_date=(date.today() + timedelta(days=6)).isoformat(),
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

    def _seed_assistant_message(self, user_id: int | None, content: str) -> None:
        message = self.database.AssistantMessage(
            role="assistant",
            content=content,
            action_summary=None,
            created_at=self._now_iso(),
            user_id=user_id,
        )
        with self.database.SessionLocal() as db:
            db.add(message)
            db.commit()

    def _seed_monthly_history(self, user_id: int, saved_cost: float = 0) -> None:
        current_month = date.today()
        history = self.database.MonthlyWasteHistory(
            month_label=current_month.strftime("%b %Y"),
            month_index=current_month.year * 12 + current_month.month,
            waste_cost=0,
            saved_cost=saved_cost,
            spend_cost=0,
            items_saved=0,
            items_wasted=0,
            user_id=user_id,
        )
        with self.database.SessionLocal() as db:
            db.add(history)
            db.commit()

    @staticmethod
    def _calorie_payload(**overrides) -> dict:
        payload = {
            "meal_name": "Test lunch",
            "detected_items": [
                {
                    "name": "Chicken",
                    "portion": "150 g",
                    "calories": 248.4,
                    "protein_g": 46,
                },
                {
                    "name": "Rice",
                    "portion": "1 cup",
                    "calories": 0.5,
                    "carbs_g": 44,
                },
            ],
        }
        payload.update(overrides)
        return payload

    def _assistant_result(self, action: dict, reply: str = "Done.") -> dict:
        return {"reply": reply, "action": action}

    def test_calorie_logs_create_validate_calculate_and_isolate_users(self) -> None:
        self.assertEqual(self.client.get("/api/calories/logs").status_code, 401)
        self.assertEqual(
            self.client_a.post(
                "/api/calories/logs",
                json=self._calorie_payload(),
            ).status_code,
            403,
        )
        created = self.client_a.post(
            "/api/calories/logs",
            json=self._calorie_payload(user_id=self.user_b_id),
            headers=self._headers(),
        )
        self.assertEqual(created.status_code, 201)
        log = created.json()
        self.assertEqual(log["meal_name"], "Test lunch")
        self.assertEqual(log["total_calories"], 249)
        self.assertEqual(log["source"], "manual")
        self.assertEqual(
            set(log),
            {"id", "meal_name", "detected_items", "total_calories", "source", "logged_at"},
        )
        self.assertEqual(log["detected_items"][0]["protein_g"], 46)
        self.assertEqual(self.client_a.get("/api/calories/logs").json(), [log])
        self.assertEqual(self.client_b.get("/api/calories/logs").json(), [])

        legacy = self.database.CalorieLog(
            user_id=None,
            meal_name="Legacy",
            detected_items_json="[]",
            total_calories=0,
            source="manual",
            logged_at=self._now_iso(),
        )
        with self.database.SessionLocal() as db:
            db.add(legacy)
            db.commit()
        self.assertEqual(self.client_a.get("/api/calories/logs").json(), [log])

        invalid_payloads = (
            self._calorie_payload(detected_items=[]),
            self._calorie_payload(detected_items=[{"name": "No portion", "calories": 10}]),
            self._calorie_payload(detected_items=[{"name": "Food", "portion": "1 serving", "calories": -1}]),
            self._calorie_payload(detected_items=[{"name": "Food", "portion": "1 serving", "calories": True}]),
            self._calorie_payload(source="unknown"),
            self._calorie_payload(meal_name="M" * 121),
        )
        for payload in invalid_payloads:
            with self.subTest(payload=payload):
                response = self.client_a.post(
                    "/api/calories/logs",
                    json=payload,
                    headers=self._headers(),
                )
                self.assertEqual(response.status_code, 400)
                self.assertIn("error", response.json())

    def test_calorie_log_delete_is_scoped_and_returns_existing_contract(self) -> None:
        body = self._calorie_payload()
        created_a = self.client_a.post(
            "/api/calories/logs",
            json=body,
            headers=self._headers(),
        ).json()
        created_b = self.client_b.post(
            "/api/calories/logs",
            json=body,
            headers=self._headers(),
        ).json()
        cross_user = self.client_a.delete(
            f"/api/calories/logs/{created_b['id']}",
            headers=self._headers(),
        )
        self.assertEqual(cross_user.status_code, 404)
        self.assertEqual(
            self.client_a.delete(
                f"/api/calories/logs/{created_a['id']}",
                headers=self._headers(),
            ).json(),
            {"deleted": True},
        )
        self.assertEqual(self.client_a.get("/api/calories/logs").json(), [])
        self.assertEqual(self.client_b.get("/api/calories/logs").json(), [created_b])

    def test_assistant_messages_are_scoped_and_clear_returns_fresh_start_message(self) -> None:
        self._seed_assistant_message(self.user_a_id, "A conversation")
        self._seed_assistant_message(self.user_b_id, "B conversation")
        self._seed_assistant_message(None, "Legacy conversation")

        self.assertEqual(self.client.get("/api/assistant/messages").status_code, 401)
        messages = self.client_a.get("/api/assistant/messages")
        self.assertEqual(messages.status_code, 200)
        self.assertEqual([item["content"] for item in messages.json()], ["A conversation"])
        self.assertEqual(messages.json()[0]["user_id"], self.user_a_id)
        self.assertEqual(
            self.client_a.delete("/api/assistant/messages").status_code,
            403,
        )
        cleared = self.client_a.delete(
            "/api/assistant/messages",
            headers=self._headers(),
        )
        self.assertEqual(cleared.status_code, 200)
        self.assertEqual(len(cleared.json()), 1)
        self.assertIn("Conversation cleared.", cleared.json()[0]["content"])
        self.assertEqual(cleared.json()[0]["action_summary"], None)
        self.assertEqual(
            [item["content"] for item in self.client_b.get("/api/assistant/messages").json()],
            ["B conversation"],
        )

    def test_assistant_grocery_and_shopping_commands_use_current_user(self) -> None:
        self._seed_grocery(self.user_b_id, "B's apples")
        actions = [
            self._assistant_result(
                {
                    "type": "add_grocery",
                    "name": "Oat milk",
                    "category": "Beverages",
                    "quantity": 2,
                    "unit": "cartons",
                    "days_until_expiry": 7,
                    "estimated_cost": 4.79,
                },
                "Added oat milk.",
            ),
            self._assistant_result(
                {
                    "type": "add_shopping",
                    "name": "Greek yogurt",
                    "category": "Dairy & Eggs",
                    "quantity": 1,
                    "unit": "tub",
                    "estimated_cost": 5.49,
                },
                "Added yogurt.",
            ),
        ]
        with patch.object(
            self.assistant_router,
            "run_kitchen_assistant",
            side_effect=actions,
        ):
            fridge = self.client_a.post(
                "/api/assistant/chat",
                json={"message": "Add 2 cartons of oat milk expiring in 7 days", "user_id": self.user_b_id},
                headers=self._headers(),
            )
            shopping = self.client_a.post(
                "/api/assistant/chat",
                json={"message": "Add Greek yogurt to my shopping list"},
                headers=self._headers(),
            )
        self.assertEqual(fridge.status_code, 200)
        self.assertTrue(fridge.json()["action_summary"].startswith("Added to Smart Fridge: 2 cartons Oat milk"))
        self.assertEqual(fridge.json()["reply"]["content"], "Added oat milk.")
        self.assertEqual(shopping.status_code, 200)
        self.assertTrue(shopping.json()["action_summary"].startswith("Added to Shopping List: 1 tub Greek yogurt"))

        with self.database.SessionLocal() as db:
            owned_groceries = db.execute(
                select(self.database.GroceryItem).where(
                    self.database.GroceryItem.user_id == self.user_a_id
                )
            ).scalars().all()
            owned_shopping = db.execute(
                select(self.database.ShoppingItem).where(
                    self.database.ShoppingItem.user_id == self.user_a_id
                )
            ).scalars().all()
            other_user_groceries = db.execute(
                select(self.database.GroceryItem).where(
                    self.database.GroceryItem.user_id == self.user_b_id
                )
            ).scalars().all()
            other_user_shopping = db.execute(
                select(self.database.ShoppingItem).where(
                    self.database.ShoppingItem.user_id == self.user_b_id
                )
            ).scalars().all()
        self.assertEqual([(item.name, item.quantity) for item in owned_groceries], [("Oat milk", 2)])
        self.assertEqual([(item.name, item.source) for item in owned_shopping], [("Greek yogurt", "assistant")])
        self.assertEqual([item.name for item in other_user_groceries], ["B's apples"])
        self.assertEqual(other_user_shopping, [])
        self.assertEqual(self.client_b.get("/api/assistant/messages").json(), [])

    def test_assistant_consume_command_updates_user_monthly_savings(self) -> None:
        grocery_id = self._seed_grocery(self.user_a_id, "Red apples", estimated_cost=6.75)
        self._seed_monthly_history(self.user_a_id, saved_cost=2)
        self._seed_grocery(self.user_b_id, "Red apples", estimated_cost=900)
        with patch.object(
            self.assistant_router,
            "run_kitchen_assistant",
            return_value=self._assistant_result(
                {"type": "consume_grocery", "name": "apples"},
                "Marked the apples as used.",
            ),
        ):
            response = self.client_a.post(
                "/api/assistant/chat",
                json={"message": "I used the apples"},
                headers=self._headers(),
            )
        self.assertEqual(response.status_code, 200)
        self.assertIn("Marked as consumed: Red apples", response.json()["action_summary"])
        with self.database.SessionLocal() as db:
            grocery = db.get(self.database.GroceryItem, grocery_id)
            history = db.execute(
                select(self.database.MonthlyWasteHistory).where(
                    self.database.MonthlyWasteHistory.user_id == self.user_a_id
                )
            ).scalar_one()
            other_user = db.execute(
                select(self.database.GroceryItem).where(
                    self.database.GroceryItem.user_id == self.user_b_id
                )
            ).scalar_one()
        self.assertEqual(grocery.status, "consumed")
        self.assertEqual(history.saved_cost, 8.75)
        self.assertEqual(history.items_saved, 1)
        self.assertEqual(other_user.status, "active")

    def test_assistant_rejects_empty_text_and_reports_missing_gemini_configuration(self) -> None:
        missing = self.client_a.post(
            "/api/assistant/chat",
            json={"message": "   "},
            headers=self._headers(),
        )
        self.assertEqual(missing.status_code, 400)
        self.assertEqual(self.client_a.get("/api/assistant/messages").json(), [])
        with patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            response = self.client_a.post(
                "/api/assistant/chat",
                json={"message": "Suggest a dinner using my groceries"},
                headers=self._headers(),
            )
        self.assertEqual(response.status_code, 502)
        self.assertIn("GEMINI_API_KEY is not configured", response.json()["error"])
        self.assertEqual(self.client_b.get("/api/assistant/messages").json(), [])

    @staticmethod
    def _tiny_png_data_url() -> str:
        encoded = (
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l3sAAAAASUVORK5CYII="
        )
        return f"data:image/png;base64,{encoded}"

    def test_vision_requires_auth_validates_input_and_handles_missing_key(self) -> None:
        payload = {"imageDataUrl": self._tiny_png_data_url(), "mode": "groceries"}
        self.assertEqual(
            self.client.post(
                "/api/vision/analyze",
                json=payload,
                headers=self._headers(),
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client_a.post("/api/vision/analyze", json=payload).status_code,
            403,
        )
        invalid_payloads = (
            {"imageDataUrl": "", "mode": "groceries"},
            {"imageDataUrl": "data:image/gif;base64,R0lGODlh", "mode": "groceries"},
            {"imageDataUrl": "data:image/png;base64,not-base64!", "mode": "groceries"},
            {"imageDataUrl": "data:image/png;base64,AAAA", "mode": "groceries"},
            {"imageDataUrl": self._tiny_png_data_url(), "mode": []},
        )
        for invalid in invalid_payloads:
            with self.subTest(payload=invalid):
                response = self.client_a.post(
                    "/api/vision/analyze",
                    json=invalid,
                    headers=self._headers(),
                )
                self.assertEqual(response.status_code, 400)
                self.assertIn("error", response.json())

        too_large = self.client_a.post(
            "/api/vision/analyze",
            json={},
            headers={
                **self._headers(),
                "Content-Length": str(self.vision_router.MAX_REQUEST_BODY_BYTES + 1),
            },
        )
        self.assertEqual(too_large.status_code, 413)

        with patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            unavailable = self.client_a.post(
                "/api/vision/analyze",
                json=payload,
                headers=self._headers(),
            )
        self.assertEqual(unavailable.status_code, 502)
        self.assertIn("GEMINI_API_KEY is not configured", unavailable.json()["error"])

    def test_vision_mode_response_contract_and_secret_remains_server_side(self) -> None:
        mode_results = [
            {"items": [], "summary": "Mock provider response"},
            {"meal_name": "Lunch", "items": [], "notes": "Visual estimate."},
            {
                "produce_detected": "Apple",
                "visual_assessment": "Unclear",
                "confidence_note": "Visual only.",
                "estimated_days_remaining": 2,
                "observations": ["Lighting is limited."],
                "storage_tip": "Check the apple directly.",
            },
        ]
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-key-not-for-network"}):
            with patch.object(
                self.vision_router,
                "analyze_food_image",
                side_effect=mode_results,
            ) as analyze:
                responses = [
                    self.client_a.post(
                        "/api/vision/analyze",
                        json={
                            "imageDataUrl": self._tiny_png_data_url(),
                            "mode": mode,
                        },
                        headers=self._headers(),
                    )
                    for mode in ("groceries", "calories", "freshness")
                ]
        for mode, response, result in zip(
            ("groceries", "calories", "freshness"),
            responses,
            mode_results,
        ):
            with self.subTest(mode=mode):
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["provider"], "gemini_vision")
                self.assertEqual(response.json()["mode"], mode)
                self.assertEqual(response.json()["result"], result)
                self.assertNotIn("test-key-not-for-network", response.text)
        self.assertEqual(analyze.call_count, 3)

    def test_gemini_api_key_is_sent_only_in_server_side_request_header(self) -> None:
        captured = {}
        api_response = BytesIO(
            json.dumps(
                {"output_text": json.dumps({"items": [], "summary": "Provider result"})}
            ).encode("utf-8")
        )

        def fake_urlopen(request, timeout):
            captured["url"] = request.full_url
            captured["key_header"] = request.get_header("X-goog-api-key")
            captured["body"] = json.loads(request.data)
            captured["timeout"] = timeout
            return api_response

        with patch.dict(os.environ, {"GEMINI_API_KEY": "server-only-test-key"}):
            with patch.object(self.gemini, "urlopen", side_effect=fake_urlopen):
                result = self.gemini.analyze_food_image("aGVsbG8=", "image/png", "groceries")
        self.assertEqual(result["summary"], "Provider result")
        self.assertEqual(captured["key_header"], "server-only-test-key")
        self.assertNotIn("server-only-test-key", captured["url"])
        self.assertNotIn("server-only-test-key", json.dumps(captured["body"]))
        self.assertGreater(captured["timeout"], 0)

    def test_ml_status_and_placeholder_contracts_are_explicit_and_protected(self) -> None:
        status = self.client.get("/api/ml/status")
        self.assertEqual(status.status_code, 200)
        self.assertEqual(
            set(status.json()),
            {
                "grocery_detection",
                "waste_prediction",
                "calorie_estimation",
                "freshness_detection",
            },
        )
        self.assertTrue(
            all(item["status"] == "untrained_placeholder" for item in status.json().values())
        )
        unknown_api = self.client_a.get("/api/not-a-real-endpoint")
        self.assertEqual(unknown_api.status_code, 404)
        self.assertEqual(unknown_api.json(), {"error": "API endpoint not found."})

        cases = (
            (
                "/api/ml/detect-groceries",
                "grocery_detection",
                "detected_items",
                [],
            ),
            (
                "/api/ml/estimate-calories",
                "calorie_estimation",
                "items",
                [],
            ),
            (
                "/api/ml/detect-freshness",
                "freshness_detection",
                "prediction",
                None,
            ),
        )
        for endpoint, model_key, result_key, expected_result in cases:
            with self.subTest(endpoint=endpoint):
                unauthenticated = self.client.post(
                    endpoint,
                    json={},
                    headers=self._headers(),
                )
                self.assertEqual(unauthenticated.status_code, 401)
                self.assertEqual(
                    self.client_a.post(endpoint, json={}).status_code,
                    403,
                )
                response = self.client_a.post(
                    endpoint,
                    json={},
                    headers=self._headers(),
                )
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["model_status"], status.json()[model_key])
                self.assertEqual(response.json()[result_key], expected_result)
                self.assertIn("note", response.json())

    def test_frontend_serving_is_confined_to_dist_and_preserves_api_404s(self) -> None:
        with tempfile.TemporaryDirectory(prefix="freshsense frontend dist-") as directory:
            frontend_dist = Path(directory) / "dist"
            assets = frontend_dist / "assets"
            assets.mkdir(parents=True)
            (frontend_dist / "index.html").write_text(
                "<main>FreshSense frontend</main>",
                encoding="utf-8",
            )
            (assets / "app.js").write_text("window.ready = true;", encoding="utf-8")
            (frontend_dist / "freshsense.sqlite").write_bytes(b"private database")
            (frontend_dist / ".env").write_text(
                "SECRET=private",
                encoding="utf-8",
            )
            outside_file = Path(directory) / "private.txt"
            outside_file.write_text("outside dist", encoding="utf-8")

            with patch.object(self.main, "FRONTEND_DIST_DIR", frontend_dist):
                homepage = self.client.get("/")
                client_route = self.client.get("/dashboard/planner")
                asset = self.client.get("/assets/app.js")
                database_file = self.client.get("/freshsense.sqlite")
                environment_file = self.client.get("/.env")
                escaped_file = self.client.get("/%2e%2e/private.txt")
                unknown_api = self.client.get("/api/not-a-real-endpoint")

        self.assertEqual(homepage.status_code, 200)
        self.assertIn("FreshSense frontend", homepage.text)
        self.assertEqual(client_route.status_code, 200)
        self.assertIn("FreshSense frontend", client_route.text)
        self.assertEqual(asset.text, "window.ready = true;")
        self.assertEqual(database_file.status_code, 404)
        self.assertEqual(environment_file.status_code, 404)
        self.assertNotIn("outside dist", escaped_file.text)
        self.assertEqual(unknown_api.status_code, 404)
        self.assertEqual(unknown_api.json(), {"error": "API endpoint not found."})


if __name__ == "__main__":
    unittest.main()
