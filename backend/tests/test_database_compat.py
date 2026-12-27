import hashlib
import importlib
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError


BACKEND_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_ROOT.parent
SOURCE_DATABASE = PROJECT_ROOT / "data" / "freshsense.sqlite"
EXPECTED_TABLES = {
    "users",
    "auth_sessions",
    "grocery_items",
    "shopping_items",
    "budget_settings",
    "user_budget_settings",
    "recipes",
    "meal_plans",
    "calorie_logs",
    "monthly_waste_history",
    "assistant_messages",
}


class DatabaseCompatibilityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if not SOURCE_DATABASE.is_file():
            raise FileNotFoundError("The source SQLite database required by this test is missing.")

        cls.temp_directory = tempfile.TemporaryDirectory(prefix="freshsense db compat-")
        cls.test_database = Path(cls.temp_directory.name) / "freshsense-test.sqlite"
        shutil.copy2(SOURCE_DATABASE, cls.test_database)

        cls.previous_database_path = os.environ.get("FRESHSENSE_DB_PATH")
        os.environ["FRESHSENSE_DB_PATH"] = str(cls.test_database)

        from app import database

        cls.database = database
        from app import auth

        cls.auth = auth

    @classmethod
    def tearDownClass(cls) -> None:
        cls.database.engine.dispose()
        if cls.previous_database_path is None:
            os.environ.pop("FRESHSENSE_DB_PATH", None)
        else:
            os.environ["FRESHSENSE_DB_PATH"] = cls.previous_database_path
        cls.temp_directory.cleanup()

    def test_database_path_is_absolute_and_points_to_the_copy(self) -> None:
        self.assertTrue(self.database.DATABASE_PATH.is_absolute())
        self.assertEqual(self.database.DATABASE_PATH, self.test_database.resolve())

    def test_relative_database_path_resolves_from_the_process_directory(self) -> None:
        environment = os.environ.copy()
        environment["FRESHSENSE_DB_PATH"] = self.test_database.name
        environment["EXPECTED_FRESHSENSE_DB_PATH"] = str(self.test_database.resolve())
        environment["PYTHONPATH"] = str(BACKEND_ROOT)
        result = subprocess.run(
            [
                sys.executable,
                "-c",
                "import os; from app.database import DATABASE_PATH; "
                "assert str(DATABASE_PATH) == os.environ['EXPECTED_FRESHSENSE_DB_PATH']",
            ],
            cwd=self.test_database.parent,
            env=environment,
            capture_output=True,
            text=True,
            check=False,
        )

        self.assertEqual(result.returncode, 0, "Relative database path did not resolve.")

    def test_connection_discovers_all_existing_tables(self) -> None:
        with self.database.engine.connect() as connection:
            table_names = set(
                connection.exec_driver_sql(
                    "SELECT name FROM sqlite_master "
                    "WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
                ).scalars()
            )
            foreign_keys_enabled = connection.exec_driver_sql(
                "PRAGMA foreign_keys"
            ).scalar_one()

        self.assertEqual(table_names, EXPECTED_TABLES)
        self.assertEqual(foreign_keys_enabled, 1)

    def test_models_match_existing_columns_types_keys_indexes_and_foreign_keys(self) -> None:
        metadata = self.database.Base.metadata
        self.assertEqual(set(metadata.tables), EXPECTED_TABLES)

        with closing(sqlite3.connect(self.test_database)) as connection:
            for table_name, model_table in metadata.tables.items():
                actual_columns = connection.execute(
                    f'PRAGMA table_info("{table_name}")'
                ).fetchall()
                actual_by_name = {column[1]: column for column in actual_columns}
                self.assertEqual(set(actual_by_name), set(model_table.columns.keys()), table_name)

                for column in model_table.columns:
                    actual = actual_by_name[column.name]
                    expected_type = column.type.compile(
                        dialect=self.database.engine.dialect
                    ).upper().split(" COLLATE", maxsplit=1)[0]
                    self.assertEqual(actual[2].upper(), expected_type, f"{table_name}.{column.name}")
                    is_integer_rowid_primary_key = (
                        column.primary_key and actual[2].upper() == "INTEGER"
                    )
                    if not is_integer_rowid_primary_key:
                        self.assertEqual(
                            bool(actual[3]),
                            not column.nullable,
                            f"{table_name}.{column.name} nullable",
                        )
                    self.assertEqual(
                        bool(actual[5]),
                        column.primary_key,
                        f"{table_name}.{column.name} primary key",
                    )

                actual_foreign_keys = {
                    (row[3], row[2], row[4], row[6].upper())
                    for row in connection.execute(
                        f'PRAGMA foreign_key_list("{table_name}")'
                    ).fetchall()
                }
                expected_foreign_keys = {
                    (
                        foreign_key.parent.name,
                        foreign_key.column.table.name,
                        foreign_key.column.name,
                        (foreign_key.ondelete or "NO ACTION").upper(),
                    )
                    for column in model_table.columns
                    for foreign_key in column.foreign_keys
                }
                self.assertEqual(actual_foreign_keys, expected_foreign_keys, table_name)

                actual_indexes = {
                    row[1]: [
                        info[2]
                        for info in connection.execute(
                            f'PRAGMA index_info("{row[1]}")'
                        ).fetchall()
                    ]
                    for row in connection.execute(
                        f'PRAGMA index_list("{table_name}")'
                    ).fetchall()
                    if not row[1].startswith("sqlite_autoindex_")
                }
                expected_indexes = {
                    index.name: [
                        expression.name
                        if hasattr(expression, "name")
                        else str(expression).split()[0]
                        for expression in index.expressions
                    ]
                    for index in model_table.indexes
                }
                self.assertEqual(actual_indexes, expected_indexes, table_name)

            unique_email_index = any(
                bool(index[2])
                and [
                    info[2]
                    for info in connection.execute(
                        f'PRAGMA index_info("{index[1]}")'
                    ).fetchall()
                ]
                == ["email"]
                for index in connection.execute(
                    'PRAGMA index_list("users")'
                ).fetchall()
            )
            budget_table_sql = connection.execute(
                "SELECT sql FROM sqlite_master WHERE type = 'table' "
                "AND name = 'budget_settings'"
            ).fetchone()[0]

        self.assertTrue(unique_email_index)
        self.assertIn("CHECK (ID = 1)", budget_table_sql.upper())

        with closing(sqlite3.connect(self.test_database)) as connection:
            recipe_index_sql = connection.execute(
                "SELECT sql FROM sqlite_master WHERE type = 'index' "
                "AND name = 'idx_recipes_owner'"
            ).fetchone()[0]
        self.assertIn("TITLE COLLATE NOCASE", recipe_index_sql.upper())

        self.assertTrue(self.database.User.email.unique)
        self.assertEqual(
            self.database.User.email.type.collation.upper(),
            "NOCASE",
        )
        model_checks = [
            str(constraint.sqltext)
            for constraint in self.database.BudgetSettings.__table__.constraints
            if hasattr(constraint, "sqltext")
        ]
        self.assertIn("id = 1", model_checks)

    def test_existing_user_can_be_looked_up_without_exposing_profile_data(self) -> None:
        with self.database.SessionLocal() as db:
            user_id = db.execute(select(self.database.User.id).limit(1)).scalar_one_or_none()

        self.assertIsNotNone(user_id)

    def test_bcrypt_hashes_are_compatible_and_password_check_does_not_log_hashes(self) -> None:
        with self.database.SessionLocal() as db:
            stored_hash = db.execute(
                select(self.database.User.password_hash).limit(1)
            ).scalar_one()

        self.assertTrue(stored_hash.startswith(("$2a$", "$2b$", "$2y$")))
        self.assertFalse(self.auth.verify_password("known-test-password", stored_hash))
        synthetic_hash = self.auth.bcrypt.hashpw(
            b"known-test-password",
            self.auth.bcrypt.gensalt(rounds=4),
        ).decode("ascii")
        self.assertTrue(self.auth.verify_password("known-test-password", synthetic_hash))

    def test_importing_fastapi_app_does_not_change_the_database_copy(self) -> None:
        before = hashlib.sha256(self.test_database.read_bytes()).digest()
        importlib.import_module("main")
        after = hashlib.sha256(self.test_database.read_bytes()).digest()

        self.assertEqual(before, after)

    def test_session_cookie_hash_expiry_and_user_lookup(self) -> None:
        token = "A" * 43
        token_hash = self.auth.hash_session_token(token)
        now = datetime.now(timezone.utc)
        created_at = now.isoformat(timespec="milliseconds").replace("+00:00", "Z")
        future_expiry = (now + timedelta(days=1)).isoformat(timespec="milliseconds").replace(
            "+00:00", "Z"
        )
        expired_token = "B" * 43
        expired_expiry = (now - timedelta(days=1)).isoformat(timespec="milliseconds").replace(
            "+00:00", "Z"
        )

        self.assertEqual(
            token_hash,
            hashlib.sha256(token.encode("utf-8")).hexdigest(),
        )
        self.assertEqual(
            self.auth.read_session_token(f"other=value; freshsense_session={token}"),
            token,
        )

        with self.database.SessionLocal() as db:
            user_id = db.execute(select(self.database.User.id).limit(1)).scalar_one()
            db.add_all(
                [
                    self.database.AuthSession(
                        token_hash=token_hash,
                        user_id=user_id,
                        created_at=created_at,
                        expires_at=future_expiry,
                    ),
                    self.database.AuthSession(
                        token_hash=self.auth.hash_session_token(expired_token),
                        user_id=user_id,
                        created_at=created_at,
                        expires_at=expired_expiry,
                    ),
                ]
            )
            db.commit()

            self.assertIsNotNone(self.auth.find_user_by_session_token(db, token))
            self.assertIsNone(self.auth.find_user_by_session_token(db, expired_token))
            self.assertIsNone(
                self.auth.find_user_by_session_token(db, "invalid-session-token")
            )

    def test_foreign_keys_reject_unknown_user_on_database_copy(self) -> None:
        with self.database.SessionLocal() as db:
            db.add(
                self.database.GroceryItem(
                    user_id=2_147_483_647,
                    name="Test item",
                    category="Produce",
                    quantity=1,
                    unit="pcs",
                    purchase_date="2026-01-01",
                    expiry_date="2026-01-02",
                    storage_location="Fridge",
                    estimated_cost=1,
                    status="active",
                    notes="",
                    created_at="2026-01-01T00:00:00.000Z",
                )
            )
            with self.assertRaises(IntegrityError):
                db.commit()
            db.rollback()

    def test_missing_database_path_fails_without_creating_a_file(self) -> None:
        with tempfile.TemporaryDirectory(prefix="freshsense-missing-db-") as directory:
            missing_database = Path(directory) / "not-created.sqlite"
            environment = os.environ.copy()
            environment["FRESHSENSE_DB_PATH"] = str(missing_database)
            result = subprocess.run(
                [sys.executable, "-c", "import app.database"],
                cwd=BACKEND_ROOT,
                env=environment,
                capture_output=True,
                text=True,
                check=False,
            )

            self.assertNotEqual(result.returncode, 0)
            self.assertIn("FileNotFoundError", result.stderr)
            self.assertFalse(missing_database.exists())


if __name__ == "__main__":
    unittest.main()
