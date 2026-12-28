import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { api, fileToDataUrl, formatCurrency, formatExpiryRelative, imageUrlToDataUrl } from '../lib/api';
import { notifySuccess } from '../lib/notifications';
import type {
  GroceryCategory,
  GroceryItem,
  MlIntegrationStatus,
  StorageLocation,
} from '../shared/types';
import {
  EmptyState,
  ErrorBanner,
  FreshImage,
  LoadingRows,
  MlPlaceholderNotice,
  PageHeader,
  RiskText,
} from '../components/UiPrimitives';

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

const LOCATIONS: StorageLocation[] = ['Fridge', 'Crisper Drawer', 'Freezer', 'Pantry'];

interface DetectedDraft {
  name: string;
  category: GroceryCategory;
  quantity: number;
  unit: string;
  estimated_days_fresh: number;
  estimated_cost: number;
}

function defaultExpiry(days: number = 7): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function SmartFridgePage({ onInventoryChanged }: { onInventoryChanged: () => void }) {
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [mlInfo, setMlInfo] = useState<MlIntegrationStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'active' | 'consumed' | 'wasted'>('active');

  // Add item form modal/panel state
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingItem, setEditingItem] = useState<GroceryItem | null>(null);
  const [formState, setFormState] = useState({
    name: '',
    category: 'Produce' as GroceryCategory,
    quantity: '1',
    unit: 'pcs',
    expiry_date: defaultExpiry(7),
    storage_location: 'Fridge' as StorageLocation,
    estimated_cost: '4.50',
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);

  // Photo detection state
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [detectLoading, setDetectLoading] = useState(false);
  const [detectNotice, setDetectNotice] = useState<string | null>(null);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [detectedItems, setDetectedItems] = useState<DetectedDraft[]>([]);

  const load = async (targetStatus = statusFilter) => {
    setLoading(true);
    setError(null);
    try {
      const [list, ml] = await Promise.all([api.getGroceries(targetStatus), api.getMlStatus()]);
      setItems(list);
      setMlInfo(ml.grocery_detection || null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(statusFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.storage_location.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [items, search, categoryFilter]);

  const openCreateForm = () => {
    setEditingItem(null);
    setFormState({
      name: '',
      category: 'Produce',
      quantity: '1',
      unit: 'pcs',
      expiry_date: defaultExpiry(7),
      storage_location: 'Fridge',
      estimated_cost: '4.50',
      notes: '',
    });
    setShowAddForm(true);
  };

  const openEditForm = (item: GroceryItem) => {
    setEditingItem(item);
    setFormState({
      name: item.name,
      category: item.category,
      quantity: String(item.quantity),
      unit: item.unit,
      expiry_date: item.expiry_date,
      storage_location: item.storage_location,
      estimated_cost: String(item.estimated_cost),
      notes: item.notes || '',
    });
    setShowAddForm(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!formState.name.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        name: formState.name.trim(),
        category: formState.category,
        quantity: Number(formState.quantity) || 1,
        unit: formState.unit.trim() || 'pcs',
        expiry_date: formState.expiry_date,
        storage_location: formState.storage_location,
        estimated_cost: Number(formState.estimated_cost) || 0,
        notes: formState.notes.trim(),
      };
      if (editingItem) {
        await api.updateGrocery(editingItem.id, payload);
        if (Number(editingItem.quantity) !== payload.quantity) {
          notifySuccess(`Quantity updated for ${payload.name}.`, 'grocery-quantity-updated');
        }
      } else {
        await api.createGrocery(payload);
        notifySuccess(`${payload.name} added to your fridge.`, 'grocery-added');
      }
      setShowAddForm(false);
      setEditingItem(null);
      onInventoryChanged();
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (item: GroceryItem, status: 'consumed' | 'wasted' | 'active') => {
    try {
      await api.updateGrocery(item.id, { status });
      if (status === 'consumed') {
        notifySuccess(`${item.name} marked as consumed!`, `grocery-consumed-${item.id}`);
      } else if (status === 'wasted') {
        notifySuccess(`${item.name} marked as wasted.`, `grocery-wasted-${item.id}`);
      }
      onInventoryChanged();
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.deleteGrocery(id);
      notifySuccess('Grocery item deleted.', 'grocery-deleted');
      onInventoryChanged();
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handlePhotoUpload = async (file: File | null) => {
    if (!file) return;
    setDetectError(null);
    setDetectNotice(null);
    setDetectedItems([]);
    try {
      const url = await fileToDataUrl(file);
      setPhotoPreview(url);
    } catch (err) {
      setDetectError((err as Error).message);
    }
  };

  const handleLoadSample = async () => {
    setDetectError(null);
    setDetectNotice(null);
    setDetectedItems([]);
    try {
      const url = await imageUrlToDataUrl('/src/assets/images/produce_freshness_sample_1798211238842.jpg');
      setPhotoPreview(url);
    } catch (err) {
      setDetectError((err as Error).message);
    }
  };

  const handleRunYoloPlaceholder = async () => {
    setDetectLoading(true);
    setDetectError(null);
    setDetectedItems([]);
    try {
      const res = await api.runMlPlaceholder('/api/ml/detect-groceries');
      setDetectNotice(res.note);
    } catch (err) {
      setDetectError((err as Error).message);
    } finally {
      setDetectLoading(false);
    }
  };

  const handleRunGeminiScan = async () => {
    if (!photoPreview) return;
    setDetectLoading(true);
    setDetectError(null);
    setDetectNotice(null);
    try {
      const res = await api.analyzeWithGeminiVision(photoPreview, 'groceries');
      const itemsList = (res.result.items as DetectedDraft[] | undefined) ?? [];
      setDetectedItems(itemsList);
      setDetectNotice(
        String(res.result.summary || 'Visual scan completed. Review items before saving to SQLite.')
      );
    } catch (err) {
      setDetectError((err as Error).message);
    } finally {
      setDetectLoading(false);
    }
  };

  const handleImportDetected = async (item: DetectedDraft, idx: number) => {
    try {
      await api.createGrocery({
        name: item.name,
        category: item.category,
        quantity: Number(item.quantity || 1),
        unit: item.unit || 'pcs',
        expiry_date: defaultExpiry(Math.max(1, Math.round(item.estimated_days_fresh || 6))),
        storage_location: item.category === 'Pantry' ? 'Pantry' : 'Fridge',
        estimated_cost: Number(item.estimated_cost || 4.0),
        notes: 'Imported from photo scan',
      });
      notifySuccess(`${item.name} added to your fridge.`, 'grocery-added');
      setDetectedItems((prev) => prev.filter((_, i) => i !== idx));
      onInventoryChanged();
      await load('active');
      setStatusFilter('active');
    } catch (err) {
      setDetectError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Smart Fridge Inventory"
        subtitle="Manage groceries persisted in SQLite, monitor expiry dates, or scan grocery photos."
        action={
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Add grocery item
          </button>
        }
      />

      {error ? <ErrorBanner message={error} onRetry={() => load()} /> : null}

      {/* Photo upload + detection panel */}
      <section className="bg-white border border-[#E3EAE4] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#18241D]">Grocery Photo Detection</h2>
            <p className="text-xs text-[#64786B] mt-0.5">
              Upload a photo of your groceries to test the YOLOv8 integration stub or run Gemini visual inspection.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleLoadSample}
              className="px-3 py-1.5 text-xs font-medium text-[#2F5642] bg-[#F1F6F2] hover:bg-[#E4EFE7] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              Load sample photo
            </button>
            <label className="px-3 py-1.5 text-xs font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Upload photo
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => handlePhotoUpload(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>
        </div>

        {mlInfo ? <MlPlaceholderNotice info={mlInfo} /> : null}

        {photoPreview ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 pt-2 items-start">
            <div className="md:col-span-4 rounded-xl overflow-hidden border border-[#E3EAE4] aspect-[4/3]">
              <FreshImage
                src={photoPreview}
                alt="Uploaded grocery items preview"
                fallbackLabel="Uploaded photo"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="md:col-span-8 space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={detectLoading}
                  onClick={handleRunGeminiScan}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  {detectLoading ? 'Analyzing image…' : 'Scan with Gemini Vision'}
                </button>
                <button
                  type="button"
                  disabled={detectLoading}
                  onClick={handleRunYoloPlaceholder}
                  className="px-4 py-2 text-xs font-medium text-[#2D3E34] bg-[#F2F6F3] hover:bg-[#E5ECE6] rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  Test YOLOv8 Placeholder
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPhotoPreview(null);
                    setDetectedItems([]);
                    setDetectNotice(null);
                    setDetectError(null);
                  }}
                  className="px-3 py-2 text-xs text-[#64786B] hover:text-[#18241D] cursor-pointer"
                >
                  Clear
                </button>
              </div>

              {detectError ? <ErrorBanner message={detectError} /> : null}
              {detectNotice ? (
                <p className="text-xs text-[#3A4D41] bg-[#F4F7F4] rounded-xl px-3.5 py-2.5 leading-relaxed">
                  {detectNotice}
                </p>
              ) : null}

              {detectedItems.length > 0 ? (
                <div className="divide-y divide-[#EDF2EE] border border-[#E3EAE4] rounded-xl overflow-hidden">
                  {detectedItems.map((det, idx) => (
                    <div
                      key={`${det.name}-${idx}`}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 bg-white text-sm"
                    >
                      <div>
                        <div className="font-medium text-[#18241D]">{det.name}</div>
                        <div className="text-xs text-[#64786B]">
                          {det.quantity} {det.unit} · {det.category} · ~{det.estimated_days_fresh}d shelf life ·{' '}
                          {formatCurrency(det.estimated_cost)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleImportDetected(det, idx)}
                        className="px-3 py-1.5 text-xs font-semibold text-[#224130] bg-[#EAF2EC] hover:bg-[#DCE9DF] rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        Add to fridge
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      {/* Filter bar */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#EAEFEA] rounded-xl w-fit">
          {(['active', 'consumed', 'wasted'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg capitalize transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-white text-[#18241D] shadow-xs'
                  : 'text-[#54675B] hover:text-[#18241D]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-[#73867A] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search items or storage…"
              className="pl-9 pr-3 py-2 text-sm bg-white border border-[#DCE5DD] rounded-xl w-full sm:w-56 focus:border-[#3D6B53] focus:outline-none"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="px-3 py-2 text-sm bg-white border border-[#DCE5DD] rounded-xl text-[#2D3E34] focus:border-[#3D6B53] focus:outline-none"
          >
            <option value="All">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Inventory table */}
      <section className="bg-white border border-[#E3EAE4] rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-6">
            <LoadingRows count={5} />
          </div>
        ) : filteredItems.length === 0 ? (
          <EmptyState
            title="No grocery items match this view"
            description="Add items manually or adjust your search and category filter to see your kitchen inventory."
            actionLabel={statusFilter === 'active' ? 'Add grocery item' : undefined}
            onAction={statusFilter === 'active' ? openCreateForm : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EDF2EE] bg-[#F9FBF9] text-[11.5px] font-semibold text-[#5C7063]">
                  <th className="py-3 px-5">Item</th>
                  <th className="py-3 px-4">Quantity</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4">Expiry</th>
                  <th className="py-3 px-4">Risk</th>
                  <th className="py-3 px-4 text-right">Est. cost</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F4F1] text-sm">
                {filteredItems.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F8FBF8] transition-colors">
                    <td className="py-3 px-5">
                      <button
                        type="button"
                        onClick={() => openEditForm(item)}
                        className="font-medium text-[#18241D] hover:text-[#3D6B53] text-left cursor-pointer"
                      >
                        {item.name}
                      </button>
                      <div className="text-xs text-[#64786B]">
                        {item.category}
                        {item.notes ? ` · ${item.notes}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#2D3E34] whitespace-nowrap">
                      {item.quantity} {item.unit}
                    </td>
                    <td className="py-3 px-4 text-[#4A5D51] whitespace-nowrap">{item.storage_location}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="text-[#18241D] font-medium">
                        {formatExpiryRelative(item.days_until_expiry)}
                      </div>
                      <div className="text-xs font-mono tabular-nums text-[#6F8276]">{item.expiry_date}</div>
                    </td>
                    <td className="py-3 px-4">
                      {item.status === 'active' ? (
                        <RiskText risk={item.waste_risk ?? 'Low'} />
                      ) : (
                        <span className="text-xs capitalize text-[#64786B]">{item.status}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#2D3E34]">
                      {formatCurrency(item.estimated_cost)}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {item.status === 'active' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStatusChange(item, 'consumed')}
                              title="Mark as used (adds to savings)"
                              className="p-1.5 rounded-lg text-[#236943] hover:bg-[#EAF4ED] transition-colors cursor-pointer"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStatusChange(item, 'wasted')}
                              className="px-2 py-1 text-[11px] font-medium text-[#8C5211] hover:bg-[#FDF2E2] rounded-lg transition-colors cursor-pointer"
                            >
                              Wasted
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(item, 'active')}
                            className="px-2 py-1 text-[11px] font-medium text-[#2F5642] hover:bg-[#EAF2EC] rounded-lg transition-colors cursor-pointer"
                          >
                            Restore
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(item.id)}
                          aria-label={`Delete ${item.name}`}
                          className="p-1.5 rounded-lg text-[#7A8C80] hover:text-[#992929] hover:bg-[#FDF0F0] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add / Edit modal */}
      {showAddForm ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#18241D]/35 backdrop-blur-[1px] p-4">
          <div className="bg-white rounded-2xl border border-[#DCE5DD] w-full max-w-lg p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-[#18241D]">
                {editingItem ? 'Edit Grocery Item' : 'Add Grocery Item'}
              </h2>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="p-1.5 rounded-lg text-[#54675B] hover:bg-[#F2F6F3] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Item name</label>
                <input
                  required
                  type="text"
                  value={formState.name}
                  onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
                  placeholder="e.g. Organic Whole Milk"
                  className="w-full px-3 py-2 text-sm border border-[#DCE5DD] rounded-xl focus:border-[#3D6B53] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Category</label>
                  <select
                    value={formState.category}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, category: e.target.value as GroceryCategory }))
                    }
                    className="w-full px-3 py-2 text-sm border border-[#DCE5DD] rounded-xl bg-white focus:border-[#3D6B53] focus:outline-none"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Storage location</label>
                  <select
                    value={formState.storage_location}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, storage_location: e.target.value as StorageLocation }))
                    }
                    className="w-full px-3 py-2 text-sm border border-[#DCE5DD] rounded-xl bg-white focus:border-[#3D6B53] focus:outline-none"
                  >
                    {LOCATIONS.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Quantity</label>
                  <input
                    required
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={formState.quantity}
                    onChange={(e) => setFormState((s) => ({ ...s, quantity: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-[#DCE5DD] rounded-xl font-mono tabular-nums focus:border-[#3D6B53] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Unit</label>
                  <input
                    required
                    type="text"
                    value={formState.unit}
                    onChange={(e) => setFormState((s) => ({ ...s, unit: e.target.value }))}
                    placeholder="pcs, lb, carton"
                    className="w-full px-3 py-2 text-sm border border-[#DCE5DD] rounded-xl focus:border-[#3D6B53] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Est. cost ($)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formState.estimated_cost}
                    onChange={(e) => setFormState((s) => ({ ...s, estimated_cost: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-[#DCE5DD] rounded-xl font-mono tabular-nums focus:border-[#3D6B53] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Expiry date</label>
                <input
                  required
                  type="date"
                  value={formState.expiry_date}
                  onChange={(e) => setFormState((s) => ({ ...s, expiry_date: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-[#DCE5DD] rounded-xl font-mono focus:border-[#3D6B53] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Notes (optional)</label>
                <input
                  type="text"
                  value={formState.notes}
                  onChange={(e) => setFormState((s) => ({ ...s, notes: e.target.value }))}
                  placeholder="Opened date, prep tip…"
                  className="w-full px-3 py-2 text-sm border border-[#DCE5DD] rounded-xl focus:border-[#3D6B53] focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-4 py-2 text-sm font-medium text-[#4A5D51] hover:bg-[#F2F6F3] rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  {submitting ? 'Saving…' : editingItem ? 'Save changes' : 'Add to fridge'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
