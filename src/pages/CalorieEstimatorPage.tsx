import { useEffect, useState } from 'react';
import { Plus, Trash2, Upload } from 'lucide-react';
import { api, fileToDataUrl, imageUrlToDataUrl } from '../lib/api';
import type { CalorieDetectedItem, CalorieLog, MlIntegrationStatus } from '../shared/types';
import {
  ErrorBanner,
  FreshImage,
  LoadingRows,
  MlPlaceholderNotice,
  PageHeader,
} from '../components/UiPrimitives';

export function CalorieEstimatorPage() {
  const [mlInfo, setMlInfo] = useState<MlIntegrationStatus | null>(null);
  const [logs, setLogs] = useState<CalorieLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [mealName, setMealName] = useState('Balanced Herb Lunch');
  const [items, setItems] = useState<CalorieDetectedItem[]>([
    { name: 'Grilled chicken breast', portion: '150 g', calories: 248, protein_g: 46, carbs_g: 0, fat_g: 5 },
    { name: 'Roasted sweet potato', portion: '120 g', calories: 126, protein_g: 2, carbs_g: 25, fat_g: 2 },
  ]);
  const [source, setSource] = useState<'manual' | 'gemini_vision' | 'yolo_placeholder'>('manual');
  const [analyzing, setAnalyzing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoadingLogs(true);
    try {
      const [status, savedLogs] = await Promise.all([api.getMlStatus(), api.getCalorieLogs()]);
      setMlInfo(status.calorie_estimation || null);
      setLogs(savedLogs);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const totalCalories = items.reduce((sum, i) => sum + (Number(i.calories) || 0), 0);
  const totalProtein = items.reduce((sum, i) => sum + (Number(i.protein_g) || 0), 0);

  const handleUpload = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    try {
      const dataUrl = await fileToDataUrl(file);
      setPhotoPreview(dataUrl);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleLoadSample = async () => {
    setError(null);
    setNotice(null);
    try {
      const dataUrl = await imageUrlToDataUrl('/src/assets/images/meal_calorie_sample_1798211241813.jpg');
      setPhotoPreview(dataUrl);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRunPlaceholder = async () => {
    setAnalyzing(true);
    setError(null);
    try {
      const res = await api.runMlPlaceholder('/api/ml/estimate-calories');
      setNotice(res.note);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleGeminiEstimate = async () => {
    if (!photoPreview) return;
    setAnalyzing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.analyzeWithGeminiVision(photoPreview, 'calories');
      const detected = (res.result.items as CalorieDetectedItem[] | undefined) ?? [];
      setMealName(String(res.result.meal_name || 'Estimated Meal'));
      setItems(detected);
      setSource('gemini_vision');
      setNotice(
        String(res.result.notes || 'Visual estimate loaded. Correct any portion or calorie value before saving.')
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleUpdateItem = (idx: number, field: keyof CalorieDetectedItem, value: string) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        if (field === 'calories' || field === 'protein_g' || field === 'carbs_g' || field === 'fat_g') {
          return { ...item, [field]: Number(value) || 0 };
        }
        return { ...item, [field]: value };
      })
    );
  };

  const handleAddRow = () => {
    setItems((prev) => [...prev, { name: '', portion: '1 serving', calories: 150, protein_g: 0 }]);
  };

  const handleSaveLog = async () => {
    const clean = items.filter((i) => i.name.trim().length > 0);
    if (clean.length === 0) {
      setError('Add at least one named food item before logging.');
      return;
    }
    setError(null);
    try {
      await api.addCalorieLog({ meal_name: mealName.trim() || 'Logged Meal', detected_items: clean, source });
      setNotice('Meal saved to your SQLite calorie log.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeleteLog = async (id: number) => {
    try {
      await api.deleteCalorieLog(id);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Calorie Estimator"
        subtitle="Upload a meal photo, review detected foods, make manual corrections, and log meals to SQLite."
      />

      {error ? <ErrorBanner message={error} /> : null}
      {mlInfo ? <MlPlaceholderNotice info={mlInfo} /> : null}

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 bg-white border border-[#E3EAE4] rounded-2xl p-5 space-y-4">
          <div className="aspect-[4/3] w-full rounded-xl overflow-hidden border border-[#E3EAE4] bg-[#F4F7F4]">
            {photoPreview ? (
              <FreshImage
                src={photoPreview}
                alt="Meal upload preview"
                fallbackLabel="Meal photo"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="h-full flex flex-col items-center justify-center p-6 text-center text-[#5C7063]">
                <Upload className="w-6 h-6 mb-2 text-[#3D6B53]" aria-hidden="true" />
                <div className="text-sm font-medium text-[#18241D]">Upload a meal photograph</div>
                <p className="text-xs mt-1 max-w-xs">
                  Use a clear overhead plate shot or load the sample lunch plate to try visual estimation.
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <label className="px-3.5 py-2 text-xs font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Choose image
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => handleUpload(e.target.files?.[0] ?? null)}
              />
            </label>
            <button
              type="button"
              onClick={handleLoadSample}
              className="px-3.5 py-2 text-xs font-medium text-[#2F5642] bg-[#F1F6F2] hover:bg-[#E4EFE7] rounded-xl cursor-pointer"
            >
              Load sample plate
            </button>
          </div>

          {photoPreview ? (
            <div className="flex flex-wrap gap-2 pt-2 border-t border-[#EDF2EE]">
              <button
                type="button"
                disabled={analyzing}
                onClick={handleGeminiEstimate}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl cursor-pointer disabled:opacity-50"
              >
                {analyzing ? 'Estimating…' : 'Estimate with Gemini Vision'}
              </button>
              <button
                type="button"
                disabled={analyzing}
                onClick={handleRunPlaceholder}
                className="px-3.5 py-2 text-xs font-medium text-[#2D3E34] bg-[#F2F6F3] hover:bg-[#E5ECE6] rounded-xl cursor-pointer disabled:opacity-50"
              >
                Test PyTorch Stub
              </button>
            </div>
          ) : null}

          {notice ? (
            <p className="text-xs text-[#3A4D41] bg-[#F4F7F4] rounded-xl px-3.5 py-2.5 leading-relaxed">
              {notice}
            </p>
          ) : null}
        </div>

        {/* Manual correction editor */}
        <div className="lg:col-span-7 bg-white border border-[#E3EAE4] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="flex-1">
              <label className="block text-xs font-semibold text-[#3A4D41] mb-1">Meal title</label>
              <input
                type="text"
                value={mealName}
                onChange={(e) => setMealName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DCE5DD] rounded-xl focus:border-[#3D6B53] focus:outline-none"
              />
            </div>
            <div className="text-right shrink-0">
              <div className="text-xs text-[#64786B]">Total estimate</div>
              <div className="text-2xl font-semibold font-display tabular-nums text-[#2F5642]">
                {totalCalories} kcal
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#64786B]">
                {Math.round(totalProtein)}g protein
              </div>
            </div>
          </div>

          <div className="divide-y divide-[#F0F4F1] border-t border-b border-[#EDF2EE]">
            {items.map((item, idx) => (
              <div key={idx} className="py-3 grid grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  value={item.name}
                  onChange={(e) => handleUpdateItem(idx, 'name', e.target.value)}
                  placeholder="Food item"
                  className="col-span-5 px-2.5 py-1.5 text-sm border border-[#DCE5DD] rounded-lg focus:border-[#3D6B53] focus:outline-none"
                />
                <input
                  type="text"
                  value={item.portion}
                  onChange={(e) => handleUpdateItem(idx, 'portion', e.target.value)}
                  placeholder="Portion"
                  className="col-span-3 px-2.5 py-1.5 text-sm border border-[#DCE5DD] rounded-lg focus:border-[#3D6B53] focus:outline-none"
                />
                <input
                  type="number"
                  min="0"
                  value={item.calories}
                  onChange={(e) => handleUpdateItem(idx, 'calories', e.target.value)}
                  aria-label="Calories"
                  className="col-span-3 px-2.5 py-1.5 text-sm font-mono tabular-nums border border-[#DCE5DD] rounded-lg text-right focus:border-[#3D6B53] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label="Remove item"
                  className="col-span-1 p-1.5 text-[#7A8C80] hover:text-[#992929] flex justify-center cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={handleAddRow}
              className="px-3.5 py-2 text-xs font-medium text-[#224130] bg-[#EEF4EF] hover:bg-[#DFECE2] rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add food row
            </button>
            <button
              type="button"
              onClick={handleSaveLog}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl cursor-pointer"
            >
              Save meal log
            </button>
          </div>
        </div>
      </section>

      {/* Saved meal history */}
      <section className="bg-white border border-[#E3EAE4] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EDF2EE]">
          <h2 className="text-base font-semibold text-[#18241D]">Logged Meals</h2>
          <p className="text-xs text-[#64786B] mt-0.5">Recent estimates stored in SQLite.</p>
        </div>
        {loadingLogs ? (
          <div className="p-5">
            <LoadingRows count={3} />
          </div>
        ) : (
          <div className="divide-y divide-[#F0F4F1]">
            {logs.map((log) => (
              <div key={log.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-[#18241D]">{log.meal_name}</div>
                  <div className="text-xs text-[#64786B]">
                    {log.detected_items.length} items · Source: {log.source} ·{' '}
                    {new Date(log.logged_at).toLocaleDateString()}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-sm font-semibold tabular-nums text-[#2F5642]">
                    {log.total_calories} kcal
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteLog(log.id)}
                    className="p-1.5 text-[#7A8C80] hover:text-[#992929] rounded-lg cursor-pointer"
                    aria-label={`Delete ${log.meal_name}`}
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
