export type GroceryCategory =
  | 'Produce'
  | 'Dairy & Eggs'
  | 'Proteins'
  | 'Pantry'
  | 'Bakery'
  | 'Beverages'
  | 'Frozen'
  | 'Herbs & Spices';

export type StorageLocation = 'Fridge' | 'Freezer' | 'Pantry' | 'Crisper Drawer';

export type ItemStatus = 'active' | 'consumed' | 'wasted';

export interface GroceryItem {
  id: number;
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
  created_at: string;
  days_until_expiry?: number;
  waste_risk?: 'Low' | 'Medium' | 'High';
  waste_risk_score?: number;
  waste_reason?: string;
  recommendation?: string;
}

export interface ShoppingItem {
  id: number;
  name: string;
  category: GroceryCategory;
  quantity: number;
  unit: string;
  estimated_cost: number;
  purchased: boolean;
  source: 'manual' | 'recipe' | 'restock' | 'assistant';
  created_at: string;
}

export interface BudgetSettings {
  monthly_budget: number;
  household_size: number;
  updated_at: string;
}

export interface MonthlyHistoryPoint {
  id: number;
  month_label: string;
  month_index: number;
  waste_cost: number;
  saved_cost: number;
  spend_cost: number;
  items_saved: number;
  items_wasted: number;
}

export interface DashboardSummary {
  total_active_items: number;
  expiring_soon_count: number;
  expired_count: number;
  estimated_inventory_value: number;
  monthly_saved: number;
  monthly_waste: number;
  monthly_budget: number;
  shopping_estimated_total: number;
  waste_reduction_rate: number;
  expiring_items: GroceryItem[];
  monthly_history: MonthlyHistoryPoint[];
  category_breakdown: Array<{ category: string; count: number; value: number }>;
  risk_counts: { Low: number; Medium: number; High: number };
}

export interface RecipeRecommendation {
  id: string;
  title: string;
  description: string;
  prep_minutes: number;
  original_servings: number;
  servings?: number;
  calories_per_serving: number;
  dietary_tags: string[];
  image?: string;
  accent_label: string;
  ingredients: RecipeIngredient[];
  matched_ingredients: string[];
  expiring_matched_ingredients: string[];
  missing_ingredients: string[];
  match_percentage: number;
  priority_score: number;
  steps: string[];
  is_user_created: boolean;
}

export interface RecipeIngredient {
  name: string;
  quantity: number;
  unit: string;
}

export interface RecipeDefinition {
  id: string;
  title: string;
  description: string;
  prep_minutes: number;
  original_servings: number;
  calories_per_serving: number;
  dietary_tags: string[];
  image?: string;
  accent_label: string;
  ingredients: RecipeIngredient[];
  steps: string[];
}

export type RecipeInput = Omit<RecipeDefinition, 'id' | 'accent_label'>;

export type DayOfWeek =
  | 'Monday'
  | 'Tuesday'
  | 'Wednesday'
  | 'Thursday'
  | 'Friday'
  | 'Saturday'
  | 'Sunday';

export type MealType = 'Breakfast' | 'Lunch' | 'Dinner';

export interface MealPlanEntry {
  id: number;
  day_of_week: DayOfWeek;
  meal_type: MealType;
  title: string;
  recipe_id: string | null;
  servings: number;
  calories: number;
  notes: string;
}

export interface MealPlanInput {
  day_of_week: DayOfWeek;
  meal_type: MealType;
  title: string;
  recipe_id: string | null;
  servings: number;
  calories: number;
  notes: string;
}

export interface CalorieDetectedItem {
  name: string;
  portion: string;
  calories: number;
  protein_g?: number;
  carbs_g?: number;
  fat_g?: number;
}

export interface CalorieLog {
  id: number;
  meal_name: string;
  detected_items: CalorieDetectedItem[];
  total_calories: number;
  source: 'manual' | 'gemini_vision' | 'yolo_placeholder';
  logged_at: string;
}

export interface AssistantMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  action_summary?: string | null;
  created_at: string;
}

export interface UserProfile {
  id: number;
  name: string;
  email: string;
}

export interface MlIntegrationStatus {
  model_name: string;
  framework: string;
  status: 'untrained_placeholder';
  endpoint: string;
  python_module: string;
  message: string;
  expected_inputs: string;
  expected_outputs: string;
}
