import os
import sqlite3
from pathlib import Path
from typing import Generator

from sqlalchemy import (
    CheckConstraint,
    Column,
    ForeignKey,
    Index,
    Integer,
    Text,
    create_engine,
    event,
    text,
)
from sqlalchemy.dialects.sqlite import REAL
from sqlalchemy.engine import URL
from sqlalchemy.orm import Session, declarative_base, sessionmaker

from dotenv import load_dotenv

load_dotenv()

PROJECT_ROOT = Path(__file__).resolve().parents[2]
_configured_path = os.environ.get("FRESHSENSE_DB_PATH")
if _configured_path is None:
    DATABASE_PATH = (PROJECT_ROOT / "data" / "freshsense.sqlite").resolve()
elif not _configured_path.strip():
    raise ValueError("FRESHSENSE_DB_PATH must be a non-empty path.")
else:
    DATABASE_PATH = Path(_configured_path).expanduser().resolve()

if not DATABASE_PATH.is_file():
    raise FileNotFoundError(
        f"Configured FreshSense SQLite database does not exist: {DATABASE_PATH}"
    )

engine = create_engine(
    URL.create("sqlite", database=str(DATABASE_PATH)),
    connect_args={"check_same_thread": False},
)


@event.listens_for(engine, "connect")
def _enable_sqlite_foreign_keys(
    dbapi_connection: sqlite3.Connection,
    _connection_record: object,
) -> None:
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("PRAGMA foreign_keys=ON")
    finally:
        cursor.close()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


class User(Base):
    __tablename__ = "users"
    __table_args__ = {"sqlite_autoincrement": True}

    id = Column(Integer, primary_key=True, nullable=False)
    name = Column(Text, nullable=False)
    email = Column(Text(collation="NOCASE"), nullable=False, unique=True)
    password_hash = Column(Text, nullable=False)
    created_at = Column(Text, nullable=False)


class AuthSession(Base):
    __tablename__ = "auth_sessions"
    __table_args__ = (
        Index("idx_auth_sessions_user_expiry", "user_id", "expires_at"),
    )

    token_hash = Column(Text, primary_key=True, nullable=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at = Column(Text, nullable=False)
    expires_at = Column(Text, nullable=False)


class GroceryItem(Base):
    __tablename__ = "grocery_items"
    __table_args__ = (
        Index("idx_grocery_items_user_expiry", "user_id", "expiry_date"),
        {"sqlite_autoincrement": True},
    )

    id = Column(Integer, primary_key=True, nullable=False)
    name = Column(Text, nullable=False)
    category = Column(Text, nullable=False, server_default=text("'Produce'"))
    quantity = Column(REAL, nullable=False, server_default=text("1"))
    unit = Column(Text, nullable=False, server_default=text("'pcs'"))
    purchase_date = Column(Text, nullable=False)
    expiry_date = Column(Text, nullable=False)
    storage_location = Column(Text, nullable=False, server_default=text("'Fridge'"))
    estimated_cost = Column(REAL, nullable=False, server_default=text("0"))
    status = Column(Text, nullable=False, server_default=text("'active'"))
    notes = Column(Text, nullable=True, server_default=text("''"))
    created_at = Column(Text, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)


class ShoppingItem(Base):
    __tablename__ = "shopping_items"
    __table_args__ = (
        Index("idx_shopping_items_user", "user_id"),
        {"sqlite_autoincrement": True},
    )

    id = Column(Integer, primary_key=True, nullable=False)
    name = Column(Text, nullable=False)
    category = Column(Text, nullable=False, server_default=text("'Produce'"))
    quantity = Column(REAL, nullable=False, server_default=text("1"))
    unit = Column(Text, nullable=False, server_default=text("'pcs'"))
    estimated_cost = Column(REAL, nullable=False, server_default=text("0"))
    purchased = Column(Integer, nullable=False, server_default=text("0"))
    source = Column(Text, nullable=False, server_default=text("'manual'"))
    created_at = Column(Text, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)


class BudgetSettings(Base):
    __tablename__ = "budget_settings"
    __table_args__ = (CheckConstraint("id = 1"),)

    id = Column(Integer, primary_key=True, nullable=False)
    monthly_budget = Column(REAL, nullable=False, server_default=text("420"))
    household_size = Column(Integer, nullable=False, server_default=text("2"))
    updated_at = Column(Text, nullable=False)


class UserBudgetSettings(Base):
    __tablename__ = "user_budget_settings"

    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
        nullable=False,
    )
    monthly_budget = Column(REAL, nullable=False, server_default=text("420"))
    household_size = Column(Integer, nullable=False, server_default=text("2"))
    updated_at = Column(Text, nullable=False)


class MealPlan(Base):
    __tablename__ = "meal_plans"
    __table_args__ = (
        Index("idx_meal_plans_user", "user_id"),
        {"sqlite_autoincrement": True},
    )

    id = Column(Integer, primary_key=True, nullable=False)
    day_of_week = Column(Text, nullable=False)
    meal_type = Column(Text, nullable=False)
    title = Column(Text, nullable=False)
    recipe_id = Column(Text, nullable=True)
    calories = Column(Integer, nullable=True, server_default=text("0"))
    notes = Column(Text, nullable=True, server_default=text("''"))
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    servings = Column(Integer, nullable=False, server_default=text("1"))


class Recipe(Base):
    __tablename__ = "recipes"
    __table_args__ = (
        Index("idx_recipes_owner", "owner_user_id", text("title COLLATE NOCASE")),
    )

    id = Column(Text, primary_key=True, nullable=True)
    owner_user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    is_system = Column(Integer, nullable=False, server_default=text("0"))
    title = Column(Text, nullable=False)
    description = Column(Text, nullable=False, server_default=text("''"))
    image = Column(Text, nullable=True)
    original_servings = Column(Integer, nullable=False)
    ingredients_json = Column(Text, nullable=False)
    steps_json = Column(Text, nullable=False)
    prep_minutes = Column(Integer, nullable=False)
    calories_per_serving = Column(REAL, nullable=False)
    dietary_tags_json = Column(Text, nullable=False)
    accent_label = Column(Text, nullable=False, server_default=text("'Your recipe'"))
    created_at = Column(Text, nullable=False)
    updated_at = Column(Text, nullable=False)


class CalorieLog(Base):
    __tablename__ = "calorie_logs"
    __table_args__ = (
        Index("idx_calorie_logs_user", "user_id", "logged_at"),
        {"sqlite_autoincrement": True},
    )

    id = Column(Integer, primary_key=True, nullable=False)
    meal_name = Column(Text, nullable=False)
    detected_items_json = Column(Text, nullable=False)
    total_calories = Column(Integer, nullable=False)
    source = Column(Text, nullable=False, server_default=text("'manual'"))
    logged_at = Column(Text, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)


class MonthlyWasteHistory(Base):
    __tablename__ = "monthly_waste_history"
    __table_args__ = (
        Index("idx_monthly_waste_history_user", "user_id", "month_index"),
        {"sqlite_autoincrement": True},
    )

    id = Column(Integer, primary_key=True, nullable=False)
    month_label = Column(Text, nullable=False)
    month_index = Column(Integer, nullable=False)
    waste_cost = Column(REAL, nullable=False)
    saved_cost = Column(REAL, nullable=False)
    spend_cost = Column(REAL, nullable=False)
    items_saved = Column(Integer, nullable=False)
    items_wasted = Column(Integer, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)


class AssistantMessage(Base):
    __tablename__ = "assistant_messages"
    __table_args__ = (
        Index("idx_assistant_messages_user", "user_id", "created_at"),
        {"sqlite_autoincrement": True},
    )

    id = Column(Integer, primary_key=True, nullable=False)
    role = Column(Text, nullable=False)
    content = Column(Text, nullable=False)
    action_summary = Column(Text, nullable=True)
    created_at = Column(Text, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
