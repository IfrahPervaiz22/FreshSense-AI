import type {
  AssistantMessage,
  BudgetSettings,
  CalorieDetectedItem,
  CalorieLog,
  DashboardSummary,
  GroceryCategory,
  GroceryItem,
  ItemStatus,
  MealPlanInput,
  MealPlanEntry,
  MlIntegrationStatus,
  MonthlyHistoryPoint,
  RecipeDefinition,
  RecipeInput,
  RecipeRecommendation,
  ShoppingItem,
  StorageLocation,
  UserProfile,
} from '../shared/types';
import { notifyError } from './notifications';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const API_REQUEST_TIMEOUT_MS = 5000;

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const method = (options?.method || 'GET').toUpperCase();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      credentials: options?.credentials ?? 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers || {}),
      },
    });
    let data: unknown;
    try {
      data = await res.json();
    } catch (error) {
      if (controller.signal.aborted) throw error;
      throw new ApiError(
        res.ok
          ? 'The server returned an invalid response for this API request. Restart the FreshSense server so its API routes are up to date.'
          : `The API endpoint returned an unexpected response (${res.status}). Restart the FreshSense server and try again.`,
        res.ok ? 502 : res.status
      );
    }
    if (!res.ok) {
      const error = new ApiError(
        (data as { error?: string }).error || `Request failed (${res.status})`,
        res.status
      );
      if (
        res.status === 401 &&
        !url.startsWith('/api/auth/') &&
        typeof window !== 'undefined'
      ) {
        window.dispatchEvent(new Event('freshsense:auth-required'));
      }
      throw error;
    }
    return data as T;
  } catch (error) {
    const requestError =
      error instanceof ApiError
        ? error
        : controller.signal.aborted
          ? new ApiError('The request timed out. Check that the FreshSense server is running and try again.', 0)
          : error instanceof TypeError
            ? new ApiError('Could not connect to the FreshSense server. Check that it is running and try again.', 0)
            : error instanceof Error
              ? error
              : new Error('The request failed.');
    if (method !== 'GET' && !url.startsWith('/api/auth/')) {
      notifyError(requestError);
    }
    throw requestError;
  } finally {
    clearTimeout(timeout);
  }
}

function requireUserResponse(data: { user?: UserProfile }): { user: UserProfile } {
  const user = data.user;
  if (
    !user ||
    typeof user.id !== 'number' ||
    typeof user.name !== 'string' ||
    typeof user.email !== 'string'
  ) {
    throw new ApiError(
      'The authentication API returned an invalid response. Restart the FreshSense server and try again.',
      502
    );
  }
  return { user };
}

export const api = {
  getCurrentUser: async () =>
    requireUserResponse(await request<{ user?: UserProfile }>('/api/auth/me')),

  register: async (payload: { name: string; email: string; password: string }) =>
    requireUserResponse(
      await request<{ user?: UserProfile }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    ),

  login: async (payload: { email: string; password: string }) =>
    requireUserResponse(
      await request<{ user?: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    ),

  logout: async () => {
    const result = await request<{ logged_out?: boolean }>('/api/auth/logout', {
      method: 'POST',
    });
    if (result.logged_out !== true) {
      throw new ApiError('The server did not confirm that you were signed out.', 502);
    }
    return { logged_out: true };
  },

  getDashboard: () => request<DashboardSummary>('/api/dashboard'),

  getMlStatus: () => request<Record<string, MlIntegrationStatus>>('/api/ml/status'),

  getGroceries: (status: string = 'active') =>
    request<GroceryItem[]>(`/api/groceries?status=${encodeURIComponent(status)}`),

  createGrocery: (payload: {
    name: string;
    category: GroceryCategory;
    quantity: number;
    unit: string;
    purchase_date?: string;
    expiry_date: string;
    storage_location?: StorageLocation;
    estimated_cost?: number;
    notes?: string;
  }) =>
    request<GroceryItem>('/api/groceries', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateGrocery: (
    id: number,
    payload: Partial<{
      name: string;
      category: GroceryCategory;
      quantity: number;
      unit: string;
      expiry_date: string;
      storage_location: StorageLocation;
      estimated_cost: number;
      status: ItemStatus;
      notes: string;
    }>
  ) =>
    request<GroceryItem>(`/api/groceries/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteGrocery: (id: number) =>
    request<{ deleted: boolean }>(`/api/groceries/${id}`, { method: 'DELETE' }),

  getRecipes: () => request<RecipeRecommendation[]>('/api/recipes/recommendations'),

  createRecipe: (payload: RecipeInput) =>
    request<RecipeDefinition>('/api/recipes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateRecipe: (id: string, payload: RecipeInput) =>
    request<RecipeDefinition>(`/api/recipes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteRecipe: (id: string) =>
    request<{ deleted: boolean }>(`/api/recipes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getWastePredictions: () =>
    request<{
      model_info: MlIntegrationStatus;
      counts: { Low: number; Medium: number; High: number };
      value_at_risk: number;
      items: GroceryItem[];
    }>('/api/waste/predictions'),

  getShopping: () =>
    request<{
      items: ShoppingItem[];
      budget: BudgetSettings;
      estimated_total: number;
      remaining_total: number;
    }>('/api/shopping'),

  addShoppingItem: (payload: {
    name: string;
    category?: GroceryCategory;
    quantity?: number;
    unit?: string;
    estimated_cost?: number;
    source?: 'manual' | 'recipe' | 'restock' | 'assistant';
  }) =>
    request<ShoppingItem>('/api/shopping', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  generateShoppingList: () =>
    request<{ added_count: number; items: ShoppingItem[] }>('/api/shopping/generate', {
      method: 'POST',
    }),

  updateShoppingItem: (
    id: number,
    payload: Partial<{
      name: string;
      category: GroceryCategory;
      quantity: number;
      unit: string;
      estimated_cost: number;
      purchased: boolean;
    }>
  ) =>
    request<ShoppingItem>(`/api/shopping/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  moveShoppingToFridge: (id: number, days_until_expiry: number = 7) =>
    request<GroceryItem>(`/api/shopping/${id}/move-to-fridge`, {
      method: 'POST',
      body: JSON.stringify({ days_until_expiry }),
    }),

  deleteShoppingItem: (id: number) =>
    request<{ deleted: boolean }>(`/api/shopping/${id}`, { method: 'DELETE' }),

  updateBudget: (monthly_budget: number, household_size: number) =>
    request<BudgetSettings>('/api/budget', {
      method: 'PUT',
      body: JSON.stringify({ monthly_budget, household_size }),
    }),

  getMeals: () => request<MealPlanEntry[]>('/api/meals'),

  addMeal: (payload: MealPlanInput) =>
    request<MealPlanEntry>('/api/meals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMeal: (id: number, payload: MealPlanInput) =>
    request<MealPlanEntry>(`/api/meals/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteMeal: (id: number) =>
    request<{ deleted: boolean }>(`/api/meals/${id}`, { method: 'DELETE' }),

  getCalorieLogs: () => request<CalorieLog[]>('/api/calories/logs'),

  addCalorieLog: (payload: {
    meal_name: string;
    detected_items: CalorieDetectedItem[];
    source: 'manual' | 'gemini_vision' | 'yolo_placeholder';
  }) =>
    request<CalorieLog>('/api/calories/logs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteCalorieLog: (id: number) =>
    request<{ deleted: boolean }>(`/api/calories/logs/${id}`, { method: 'DELETE' }),

  getSavings: () =>
    request<{
      history: MonthlyHistoryPoint[];
      budget: BudgetSettings;
      cumulative_saved: number;
      cumulative_waste: number;
      total_items_saved: number;
      total_items_wasted: number;
      waste_reduction_rate: number;
      category_breakdown: Array<{ category: string; count: number; value: number }>;
    }>('/api/savings'),

  getAssistantMessages: () => request<AssistantMessage[]>('/api/assistant/messages'),

  clearAssistantMessages: () =>
    request<AssistantMessage[]>('/api/assistant/messages', { method: 'DELETE' }),

  sendAssistantMessage: (message: string) =>
    request<{ reply: AssistantMessage; action_summary: string | null; messages: AssistantMessage[] }>(
      '/api/assistant/chat',
      {
        method: 'POST',
        body: JSON.stringify({ message }),
      }
    ),

  runMlPlaceholder: (endpoint: string) =>
    request<{ model_status: MlIntegrationStatus; note: string }>(endpoint, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  analyzeWithGeminiVision: (imageDataUrl: string, mode: 'groceries' | 'calories' | 'freshness') =>
    request<{ provider: string; mode: string; result: Record<string, unknown> }>('/api/vision/analyze', {
      method: 'POST',
      body: JSON.stringify({ imageDataUrl, mode }),
    }),
};

export function formatCurrency(value: number): string {
  return `$${Number(value || 0).toFixed(2)}`;
}

export function formatExpiryRelative(days?: number): string {
  if (days === undefined) return 'Unknown';
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}

export async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

export async function imageUrlToDataUrl(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Could not load sample image.');
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not convert sample image.'));
    reader.readAsDataURL(blob);
  });
}
