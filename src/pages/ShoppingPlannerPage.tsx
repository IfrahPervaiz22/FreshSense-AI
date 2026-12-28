import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRightLeft, Plus, Trash2 } from 'lucide-react';
import { api, formatCurrency } from '../lib/api';
import { notifySuccess } from '../lib/notifications';
import type { BudgetSettings, GroceryCategory, ShoppingItem } from '../shared/types';
import { EmptyState, ErrorBanner, LoadingRows, PageHeader } from '../components/UiPrimitives';

const CATEGORIES: GroceryCategory[] = [
  'Produce',
  'Dairy & Eggs',
  'Proteins',
  'Pantry',
  'Bakery',
  'Beverages',
  'Frozen',
  'Herbs & Spices',
];

export function ShoppingPlannerPage({ onInventoryChanged }: { onInventoryChanged: () => void }) {
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [budget, setBudget] = useState<BudgetSettings>({
    monthly_budget: 420,
    household_size: 2,
    updated_at: '',
  });
  const [budgetDraft, setBudgetDraft] = useState('420');
  const [householdDraft, setHouseholdDraft] = useState('2');
  const [estimatedTotal, setEstimatedTotal] = useState(0);
  const [remainingTotal, setRemainingTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [newItem, setNewItem] = useState({
    name: '',
    category: 'Produce' as GroceryCategory,
    quantity: '1',
    unit: 'pcs',
    estimated_cost: '4.50',
  });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getShopping();
      setItems(res.items);
      setBudget(res.budget);
      setBudgetDraft(String(res.budget.monthly_budget));
      setHouseholdDraft(String(res.budget.household_size));
      setEstimatedTotal(res.estimated_total);
      setRemainingTotal(res.remaining_total);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const flash = (msg: string) => {
    setMessage(msg);
    setTimeout(() => setMessage(null), 3500);
  };

  const handleSaveBudget = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.updateBudget(Number(budgetDraft), Number(householdDraft));
      flash('Monthly budget updated.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAddItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!newItem.name.trim()) return;
    try {
      const added = await api.addShoppingItem({
        name: newItem.name.trim(),
        category: newItem.category,
        quantity: Number(newItem.quantity) || 1,
        unit: newItem.unit.trim() || 'pcs',
        estimated_cost: Number(newItem.estimated_cost) || 0,
        source: 'manual',
      });
      notifySuccess(`${added.name} added to your shopping list.`, 'shopping-item-added');
      setNewItem({ name: '', category: 'Produce', quantity: '1', unit: 'pcs', estimated_cost: '4.50' });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAutoGenerate = async () => {
    try {
      const res = await api.generateShoppingList();
      if (res.added_count > 0) {
        notifySuccess(
          `Added ${res.added_count} restock item${res.added_count === 1 ? '' : 's'} based on your fridge stock.`,
          'shopping-restock-generated'
        );
      } else {
        flash('Your shopping list already covers expiring and staple items.');
      }
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleTogglePurchased = async (item: ShoppingItem) => {
    const purchased = !item.purchased;
    try {
      await api.updateShoppingItem(item.id, { purchased });
      notifySuccess(
        purchased
          ? `${item.name} marked as purchased!`
          : `${item.name} marked as not purchased.`,
        `shopping-item-purchase-state-${item.id}`
      );
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleMoveToFridge = async (item: ShoppingItem) => {
    try {
      await api.moveShoppingToFridge(item.id, 7);
      notifySuccess(`${item.name} moved into your fridge.`, 'grocery-added');
      onInventoryChanged();
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.deleteShoppingItem(id);
      notifySuccess('Shopping list item removed.', 'shopping-item-removed');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const budgetUsagePct =
    budget.monthly_budget > 0 ? Math.min(100, Math.round((estimatedTotal / budget.monthly_budget) * 100)) : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Smart Shopping Planner"
        subtitle="Set a monthly grocery budget, auto-generate restock lists from your fridge, and track estimated spend."
        action={
          <button
            type="button"
            onClick={handleAutoGenerate}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            Auto-generate restock list
          </button>
        }
      />

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}
      {message ? (
        <div className="bg-[#EAF4ED] border border-[#C6DFCD] rounded-xl px-4 py-2.5 text-sm text-[#1F5635]">
          {message}
        </div>
      ) : null}

      {/* Budget settings & progress */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleSaveBudget}
          className="lg:col-span-5 bg-white border border-[#E3EAE4] rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <div>
            <h2 className="text-base font-semibold text-[#18241D]">Monthly Grocery Budget</h2>
            <p className="text-xs text-[#64786B] mt-0.5">Persisted to SQLite budget settings.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Monthly limit ($)</label>
              <input
                type="number"
                min="50"
                step="5"
                value={budgetDraft}
                onChange={(e) => setBudgetDraft(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DCE5DD] rounded-xl font-mono tabular-nums focus:border-[#3D6B53] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Household size</label>
              <input
                type="number"
                min="1"
                max="16"
                value={householdDraft}
                onChange={(e) => setHouseholdDraft(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DCE5DD] rounded-xl font-mono tabular-nums focus:border-[#3D6B53] focus:outline-none"
              />
            </div>
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl transition-colors cursor-pointer"
          >
            Save budget
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-[#E3EAE4] rounded-2xl p-5 sm:p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-[#54675B]">Current list estimate</div>
              <div className="mt-1 text-3xl font-semibold font-display tabular-nums text-[#18241D]">
                {formatCurrency(estimatedTotal)}
              </div>
              <div className="mt-1 text-xs text-[#64786B]">
                Unpurchased remaining: <span className="font-mono tabular-nums">{formatCurrency(remainingTotal)}</span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-[#54675B]">Remaining of monthly target</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-[#2F5642]">
                {formatCurrency(Math.max(0, budget.monthly_budget - estimatedTotal))}
              </div>
            </div>
          </div>

          <div className="mt-6">
            <div className="flex justify-between text-xs text-[#54675B] mb-1.5">
              <span>Shopping list share of monthly budget</span>
              <span className="font-mono tabular-nums">{budgetUsagePct}%</span>
            </div>
            <div className="h-2.5 w-full bg-[#ECF2ED] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#3D6B53] rounded-full transition-all"
                style={{ width: `${budgetUsagePct}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Add shopping item form */}
      <form
        onSubmit={handleAddItem}
        className="bg-white border border-[#E3EAE4] rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
      >
        <div className="sm:col-span-4">
          <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Add item</label>
          <input
            required
            type="text"
            value={newItem.name}
            onChange={(e) => setNewItem((s) => ({ ...s, name: e.target.value }))}
            placeholder="e.g. Organic Rolled Oats"
            className="w-full px-3 py-2 text-sm border border-[#DCE5DD] rounded-xl focus:border-[#3D6B53] focus:outline-none"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Category</label>
          <select
            value={newItem.category}
            onChange={(e) => setNewItem((s) => ({ ...s, category: e.target.value as GroceryCategory }))}
            className="w-full px-3 py-2 text-sm border border-[#DCE5DD] rounded-xl bg-white focus:border-[#3D6B53] focus:outline-none"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Qty / Unit</label>
          <div className="flex gap-1.5">
            <input
              type="number"
              min="0.1"
              step="0.1"
              value={newItem.quantity}
              onChange={(e) => setNewItem((s) => ({ ...s, quantity: e.target.value }))}
              className="w-16 px-2 py-2 text-sm border border-[#DCE5DD] rounded-xl font-mono tabular-nums focus:border-[#3D6B53] focus:outline-none"
            />
            <input
              type="text"
              value={newItem.unit}
              onChange={(e) => setNewItem((s) => ({ ...s, unit: e.target.value }))}
              className="w-full min-w-0 px-2 py-2 text-sm border border-[#DCE5DD] rounded-xl focus:border-[#3D6B53] focus:outline-none"
            />
          </div>
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Est. unit ($)</label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={newItem.estimated_cost}
            onChange={(e) => setNewItem((s) => ({ ...s, estimated_cost: e.target.value }))}
            className="w-full px-3 py-2 text-sm border border-[#DCE5DD] rounded-xl font-mono tabular-nums focus:border-[#3D6B53] focus:outline-none"
          />
        </div>
        <div className="sm:col-span-2">
          <button
            type="submit"
            className="w-full py-2 px-3 text-sm font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Add
          </button>
        </div>
      </form>

      {/* List */}
      <section className="bg-white border border-[#E3EAE4] rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-6">
            <LoadingRows count={4} />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="Your shopping list is empty"
            description="Add items above or auto-generate a restock list from expiring fridge ingredients."
            actionLabel="Auto-generate restock list"
            onAction={handleAutoGenerate}
          />
        ) : (
          <div className="divide-y divide-[#F0F4F1]">
            {items.map((item) => (
              <div
                key={item.id}
                className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                  item.purchased ? 'bg-[#F4F7F4]' : 'hover:bg-[#F8FBF8]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={item.purchased}
                    onChange={() => handleTogglePurchased(item)}
                    className="w-4 h-4 accent-[#3D6B53] cursor-pointer"
                    aria-label={`Mark ${item.name} ${item.purchased ? 'not purchased' : 'purchased'}`}
                  />
                  <div className="min-w-0">
                    <div
                      className={`text-sm font-medium ${
                        item.purchased ? 'line-through text-[#809286]' : 'text-[#18241D]'
                      }`}
                    >
                      {item.name}
                    </div>
                    <div className="text-xs text-[#64786B]">
                      {item.quantity} {item.unit} · {item.category} · Source: {item.source}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                  <span className="font-mono text-sm tabular-nums text-[#2D3E34]">
                    {formatCurrency(item.estimated_cost * item.quantity)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleMoveToFridge(item)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#224130] bg-[#EEF4EF] hover:bg-[#DFECE2] rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    To fridge
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    aria-label={`Remove ${item.name}`}
                    className="p-1.5 text-[#7A8C80] hover:text-[#992929] hover:bg-[#FDF0F0] rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
