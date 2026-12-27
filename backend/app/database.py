import os
from datetime import datetime
from sqlalchemy import Boolean, Column, DateTime, Float, Integer, String, Text, create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./freshsense.db")

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


class GroceryItem(Base):
    __tablename__ = "grocery_items"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    category = Column(String(60), nullable=False, default="Produce")
    quantity = Column(Float, nullable=False, default=1.0)
    unit = Column(String(30), nullable=False, default="pcs")
    purchase_date = Column(String(10), nullable=False)
    expiry_date = Column(String(10), nullable=False)
    storage_location = Column(String(40), nullable=False, default="Fridge")
    estimated_cost = Column(Float, nullable=False, default=0.0)
    status = Column(String(20), nullable=False, default="active")
    notes = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.utcnow)


class ShoppingItem(Base):
    __tablename__ = "shopping_items"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    category = Column(String(60), nullable=False, default="Produce")
    quantity = Column(Float, nullable=False, default=1.0)
    unit = Column(String(30), nullable=False, default="pcs")
    estimated_cost = Column(Float, nullable=False, default=0.0)
    purchased = Column(Boolean, default=False)
    source = Column(String(30), default="manual")
    created_at = Column(DateTime, default=datetime.utcnow)


class MealPlan(Base):
    __tablename__ = "meal_plans"

    id = Column(Integer, primary_key=True, index=True)
    day_of_week = Column(String(16), nullable=False)
    meal_type = Column(String(20), nullable=False)
    title = Column(String(160), nullable=False)
    recipe_id = Column(String(80), nullable=True)
    calories = Column(Integer, default=0)
    notes = Column(Text, default="")


class CalorieLog(Base):
    __tablename__ = "calorie_logs"

    id = Column(Integer, primary_key=True, index=True)
    meal_name = Column(String(160), nullable=False)
    detected_items_json = Column(Text, nullable=False)
    total_calories = Column(Integer, nullable=False)
    source = Column(String(32), default="manual")
    logged_at = Column(DateTime, default=datetime.utcnow)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
