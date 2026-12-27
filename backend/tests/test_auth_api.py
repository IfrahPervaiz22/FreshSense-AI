import hashlib
import importlib
import os
import shutil
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select


BACKEND_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_ROOT.parent
SOURCE_DATABASE = PROJECT_ROOT / "data" / "freshsense.sqlite"


class AuthenticationApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if not SOURCE_DATABASE.is_file():
            raise FileNotFoundError("The source SQLite database required by this test is missing.")

        cls.temp_directory = tempfile.TemporaryDirectory(prefix="freshsense auth tests-")
        cls.test_database = Path(cls.temp_directory.name) / "freshsense-test.sqlite"
        shutil.copy2(SOURCE_DATABASE, cls.test_database)
        cls.database_hash_before_app_import = hashlib.sha256(
            cls.test_database.read_bytes()
        ).digest()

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
        cls.auth_router = importlib.import_module("app.routers.auth")
        cls.main = importlib.import_module("main")
        cls.app = cls.main.app
        cls.database_hash_after_app_import = hashlib.sha256(
            cls.test_database.read_bytes()
        ).digest()

        with cls.database.SessionLocal() as db:
            row = db.execute(
                select(cls.database.User.id, cls.database.User.password_hash).limit(1)
            ).one_or_none()
        cls.preexisting_user_id = row.id if row else None
        cls.preexisting_password_hash = row.password_hash if row else None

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
        for limiter in (
            self.auth_router.LOGIN_RATE_LIMITER,
            self.auth_router.REGISTRATION_RATE_LIMITER,
        ):
            with limiter._lock:
                limiter._attempts.clear()
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    @staticmethod
    def _origin_headers(origin: str = "http://testserver") -> dict[str, str]:
        return {"Origin": origin}

    def _register(
        self,
        *,
        client: TestClient | None = None,
        email: str | None = None,
        password: str = "FreshSense-Test-Password-12",
        extra: dict | None = None,
    ):
        registration_email = email or f"{self._testMethodName}@example.test"
        payload = {
            "name": "FreshSense Test User",
            "email": registration_email,
            "password": password,
        }
        if extra:
            payload.update(extra)
        target = client or self.client
        return target.post(
            "/api/auth/register",
            json=payload,
            headers=self._origin_headers(),
        )

    def test_registration_persists_bcrypt_user_budget_and_hashed_session(self) -> None:
        response = self._register()
        self.assertEqual(response.status_code, 201)
        user_data = response.json()["user"]
        self.assertEqual(set(user_data), {"id", "name", "email"})
        self.assertEqual(user_data["email"], f"{self._testMethodName}@example.test")

        token = self.client.cookies.get("freshsense_session")
        if token is None:
            self.fail("Registration did not issue a session cookie.")
        self.assertEqual(len(token), 43)
        set_cookie = response.headers["set-cookie"].lower()
        self.assertIn("httponly", set_cookie)
        self.assertIn("samesite=lax", set_cookie)
        self.assertIn("max-age=604800", set_cookie)
        self.assertNotIn("; secure", set_cookie)

        with self.database.SessionLocal() as db:
            user = db.get(self.database.User, user_data["id"])
            budget = db.get(self.database.UserBudgetSettings, user_data["id"])
        if token is None:
            self.fail("Registration did not issue a session cookie.")
        with self.database.SessionLocal() as db:
            session = db.get(
                self.database.AuthSession,
                self.auth.hash_session_token(token),
            )
        if user is None or budget is None:
            self.fail("Registration did not persist the user and budget settings.")
        if session is None:
            self.fail("Registration did not create its server-side session.")
        self.assertNotEqual(user.password_hash, "FreshSense-Test-Password-12")
        self.assertTrue(user.password_hash.startswith("$2"))
        self.assertEqual(session.user_id, user_data["id"])
        self.assertNotIn(token, session.token_hash)
        created_at = datetime.fromisoformat(session.created_at.replace("Z", "+00:00"))
        expires_at = datetime.fromisoformat(session.expires_at.replace("Z", "+00:00"))
        self.assertAlmostEqual((expires_at - created_at).total_seconds(), 7 * 86400, delta=1)

    def test_registration_rejects_duplicate_email_case_insensitively(self) -> None:
        email = f"{self._testMethodName}@example.test"
        self.assertEqual(self._register(email=email).status_code, 201)
        duplicate = self._register(email=email.upper())
        self.assertEqual(duplicate.status_code, 409)

    def test_registration_rejects_invalid_password_length(self) -> None:
        short = self._register(password="short")
        too_many_bytes = self._register(
            email=f"{self._testMethodName}-long@example.test",
            password="é" * 37,
        )
        self.assertEqual(short.status_code, 400)
        self.assertEqual(too_many_bytes.status_code, 400)

    def test_login_accepts_correct_password_and_rejects_incorrect_password(self) -> None:
        email = f"{self._testMethodName}@example.test"
        self.assertEqual(self._register(email=email).status_code, 201)

        wrong = self.client.post(
            "/api/auth/login",
            json={"email": email, "password": "Wrong-password-123"},
            headers=self._origin_headers(),
        )
        self.assertEqual(wrong.status_code, 401)

        correct = self.client.post(
            "/api/auth/login",
            json={"email": email, "password": "FreshSense-Test-Password-12"},
            headers=self._origin_headers(),
        )
        self.assertEqual(correct.status_code, 200)
        self.assertEqual(correct.json()["user"]["email"], email)

    def test_login_can_verify_an_existing_bcrypt_hash(self) -> None:
        if self.preexisting_user_id is None or self.preexisting_password_hash is None:
            self.fail("The copied database did not contain an existing user.")
        self.assertTrue(
            self.preexisting_password_hash.startswith(("$2a$", "$2b$", "$2y$"))
        )
        self.assertFalse(
            self.auth.verify_password(
                "known-test-password",
                self.preexisting_password_hash,
            )
        )

    def test_session_is_readable_after_new_client_and_me_returns_user(self) -> None:
        registration = self._register()
        self.assertEqual(registration.status_code, 201)
        user_data = registration.json()["user"]
        token = self.client.cookies.get("freshsense_session")
        if token is None:
            self.fail("Registration did not issue a session cookie.")

        with TestClient(self.app) as second_client:
            second_client.cookies.set("freshsense_session", token)
            response = second_client.get("/api/auth/me")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["user"], user_data)
        self.assertEqual(response.headers["cache-control"], "no-store")

    def test_logout_deletes_server_session_and_clears_cookie(self) -> None:
        registration = self._register()
        self.assertEqual(registration.status_code, 201)
        token = self.client.cookies.get("freshsense_session")
        if token is None:
            self.fail("Registration did not issue a session cookie.")
        token_hash = self.auth.hash_session_token(token)

        response = self.client.post(
            "/api/auth/logout",
            headers=self._origin_headers(),
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"logged_out": True})
        self.assertIn("max-age=0", response.headers["set-cookie"].lower())
        with self.database.SessionLocal() as db:
            self.assertIsNone(db.get(self.database.AuthSession, token_hash))

        after_logout = self.client.get("/api/auth/me")
        self.assertEqual(after_logout.status_code, 401)

    def test_me_rejects_missing_invalid_and_expired_sessions(self) -> None:
        missing = self.client.get("/api/auth/me")
        malformed = self.client.get(
            "/api/auth/me",
            headers={"Cookie": "freshsense_session=not-a-valid-token"},
        )
        self.assertEqual(missing.status_code, 401)
        self.assertEqual(malformed.status_code, 401)

        if self.preexisting_user_id is None:
            self.fail("The copied database did not contain an existing user.")
        token = "E" * 43
        expired_at = "2000-01-01T00:00:00.000Z"
        with self.database.SessionLocal() as db:
            db.add(
                self.database.AuthSession(
                    token_hash=self.auth.hash_session_token(token),
                    user_id=self.preexisting_user_id,
                    created_at=expired_at,
                    expires_at=expired_at,
                )
            )
            db.commit()
        expired = self.client.get(
            "/api/auth/me",
            headers={"Cookie": f"freshsense_session={token}"},
        )
        self.assertEqual(expired.status_code, 401)
        self.assertIn("max-age=0", expired.headers["set-cookie"].lower())

        self.assertEqual(self._register().status_code, 201)
        with self.database.SessionLocal() as db:
            self.assertIsNone(
                db.get(
                    self.database.AuthSession,
                    self.auth.hash_session_token(token),
                )
            )

    def test_production_session_cookie_has_secure_flag(self) -> None:
        os.environ["NODE_ENV"] = "production"
        try:
            response = self._register()
        finally:
            os.environ.pop("NODE_ENV", None)
        self.assertEqual(response.status_code, 201)
        self.assertIn("; secure", response.headers["set-cookie"].lower())

    def test_registration_and_logout_require_same_origin(self) -> None:
        wrong_origin = self.client.post(
            "/api/auth/register",
            json={
                "name": "FreshSense Test User",
                "email": f"{self._testMethodName}-origin@example.test",
                "password": "FreshSense-Test-Password-12",
            },
            headers=self._origin_headers("https://untrusted.example"),
        )
        self.assertEqual(wrong_origin.status_code, 403)
        logout = self.client.post(
            "/api/auth/logout",
            headers=self._origin_headers("https://untrusted.example"),
        )
        self.assertEqual(logout.status_code, 403)

    def test_login_rate_limit_returns_retry_after(self) -> None:
        payload = {"email": "invalid", "password": "bad"}
        for _ in range(5):
            self.assertEqual(
                self.client.post(
                    "/api/auth/login",
                    json=payload,
                    headers=self._origin_headers(),
                ).status_code,
                400,
            )
        limited = self.client.post(
            "/api/auth/login",
            json=payload,
            headers=self._origin_headers(),
        )
        self.assertEqual(limited.status_code, 429)
        self.assertGreater(int(limited.headers["retry-after"]), 0)

    def test_registration_rate_limit_returns_retry_after(self) -> None:
        for _ in range(10):
            response = self.client.post(
                "/api/auth/register",
                json={},
                headers=self._origin_headers(),
            )
            self.assertEqual(response.status_code, 400)
        limited = self.client.post(
            "/api/auth/register",
            json={},
            headers=self._origin_headers(),
        )
        self.assertEqual(limited.status_code, 429)
        self.assertGreater(int(limited.headers["retry-after"]), 0)

    def test_user_id_from_request_is_ignored_and_sessions_are_user_scoped(self) -> None:
        first_client = self.client
        first = self._register(
            client=first_client,
            email=f"{self._testMethodName}-one@example.test",
            extra={"user_id": 987654},
        )
        self.assertEqual(first.status_code, 201)
        first_user = first.json()["user"]
        self.assertNotEqual(first_user["id"], 987654)

        with TestClient(self.app) as second_client:
            second = self._register(
                client=second_client,
                email=f"{self._testMethodName}-two@example.test",
            )
            self.assertEqual(second.status_code, 201)
            second_user = second.json()["user"]
            self.assertNotEqual(first_user["id"], second_user["id"])

            first_response = first_client.get("/api/auth/me")
            second_response = second_client.get("/api/auth/me")
        self.assertEqual(first_response.json()["user"]["email"], f"{self._testMethodName}-one@example.test")
        self.assertEqual(second_response.json()["user"]["email"], f"{self._testMethodName}-two@example.test")

    def test_app_import_does_not_change_the_test_database(self) -> None:
        self.assertEqual(
            self.database_hash_after_app_import,
            self.database_hash_before_app_import,
        )


if __name__ == "__main__":
    unittest.main()
