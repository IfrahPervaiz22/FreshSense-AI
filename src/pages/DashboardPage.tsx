import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Check } from 'lucide-react';
import { api, formatCurrency, formatExpiryRelative } from '../lib/api';
import type { DashboardSummary } from '../shared/types';
import type { NavPageId } from '../components/SidebarLayout';
import {
  ErrorBanner,
  FreshImage,
  LoadingRows,
  MetricCard,
  PageHeader,
  RiskText,
} from '../components/UiPrimitives';

export function DashboardPage({
  onNavigate,
  onInventoryChanged,
}: {
  onNavigate: (page: NavPageId) => void;
  onInventoryChanged: () => void;
}) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDashboard();
      setData(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleMarkConsumed = async (id: number) => {
    setBusyId(id);
    try {
      await api.updateGrocery(id, { status: 'consumed' });
      onInventoryChanged();
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Kitchen Overview"
          subtitle="Track fresh inventory, expiring items, waste trends, and monthly grocery savings."
        />
        <LoadingRows count={6} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kitchen Overview"
        subtitle="Real-time view of your SQLite grocery inventory, upcoming expiries, and estimated food waste savings."
        action={
          <button
            type="button"
            onClick={() => onNavigate('recipes')}
            className="px-4 py-2 text-xs font-semibold text-[#224130] bg-white border border-[#D4DFD6] hover:bg-[#F2F7F3] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Match Recipes
          </button>
        }
      />

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      {/* Editorial welcome split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 bg-white border border-[#E3EAE4] rounded-2xl p-6 sm:p-7 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-[#4A6857]">
              Household snapshot · Updated from local SQLite database
            </div>
            <h2 className="mt-2.5 text-xl sm:text-2xl font-semibold tracking-tight text-[#18241D] leading-snug text-balance">
              {data && data.expiring_soon_count > 0
                ? `${data.expiring_soon_count} ingredient${data.expiring_soon_count === 1 ? ' needs' : 's need'} attention over the next 4 days.`
                : 'Your kitchen inventory is stocked and well within safe shelf life.'}
            </h2>
            <p className="mt-2.5 text-sm text-[#54675B] max-w-xl leading-relaxed">
              Cooking with expiring items before they spoil reduced tracked monthly food waste by{' '}
              <span className="font-semibold text-[#224130] tabular-nums">
                {data?.waste_reduction_rate ?? 0}%
              </span>{' '}
              over the last six months while keeping grocery spend under your{' '}
              <span className="font-semibold text-[#224130] tabular-nums">
                {formatCurrency(data?.monthly_budget ?? 420)}
              </span>{' '}
              target.
            </p>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('fridge')}
              className="px-4 py-2.5 text-sm font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              Open Smart Fridge
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('shopping')}
              className="px-4 py-2.5 text-sm font-medium text-[#2D3E34] hover:bg-[#F2F6F3] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              Review Shopping Plan
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl overflow-hidden border border-[#E3EAE4] min-h-[210px] relative">
          <FreshImage
            src="/src/assets/images/freshsense_hero_kitchen_1798211238751.jpg"
            alt="Organized fresh groceries on a sunlit minimalist kitchen counter"
            fallbackLabel="FreshSense Kitchen"
            className="w-full h-full object-cover lg:absolute lg:inset-0"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#132018]/70 via-[#132018]/15 to-transparent flex items-end p-5">
            <div className="text-white">
              <div className="text-xs font-medium text-white/85">Estimated fridge value</div>
              <div className="text-2xl font-semibold font-display tabular-nums mt-0.5">
                {formatCurrency(data?.estimated_inventory_value ?? 0)}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Primary KPI row */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Total grocery items"
          value={String(data?.total_active_items ?? 0)}
          detail={`${data?.category_breakdown.length ?? 0} categories tracked`}
        />
        <MetricCard
          label="Expiring soon (≤ 4 days)"
          value={String(data?.expiring_soon_count ?? 0)}
          detail={
            data && data.expired_count > 0
              ? `${data.expired_count} past expiry date`
              : 'Prioritize in recipes'
          }
          tone={data && data.expiring_soon_count > 0 ? 'amber' : 'sage'}
        />
        <MetricCard
          label="Estimated saved (this month)"
          value={formatCurrency(data?.monthly_saved ?? 0)}
          detail={`Waste cost: ${formatCurrency(data?.monthly_waste ?? 0)}`}
          tone="sage"
        />
        <MetricCard
          label="Planned shopping list"
          value={formatCurrency(data?.shopping_estimated_total ?? 0)}
          detail={`of ${formatCurrency(data?.monthly_budget ?? 0)} monthly budget`}
        />
      </section>

      {/* Charts row */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-white border border-[#E3EAE4] rounded-2xl p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-5">
            <div>
              <h3 className="text-base font-semibold text-[#18241D]">Monthly Food Waste vs. Savings</h3>
              <p className="text-xs text-[#64786B] mt-0.5">
                Six-month comparison of rescued food value and discarded grocery cost (USD).
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-[#54675B]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#3D6B53]" aria-hidden="true" />
                Saved
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#D68B45]" aria-hidden="true" />
                Wasted
              </span>
            </div>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={data?.monthly_history ?? []}
                margin={{ top: 8, right: 10, left: -12, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="savedGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3D6B53" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#3D6B53" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="wasteGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#D68B45" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#D68B45" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E9EFEA" vertical={false} />
                <XAxis
                  dataKey="month_label"
                  tick={{ fill: '#64786B', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => `$${v}`}
                  tick={{ fill: '#64786B', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(val: unknown, name: unknown) => [
                    formatCurrency(Number(val)),
                    String(name) === 'saved_cost' ? 'Estimated saved' : 'Food waste',
                  ]}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #DCE5DD',
                    boxShadow: '0 4px 16px rgba(24,36,29,0.06)',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="saved_cost"
                  stroke="#3D6B53"
                  strokeWidth={2.2}
                  fill="url(#savedGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="waste_cost"
                  stroke="#D68B45"
                  strokeWidth={2}
                  fill="url(#wasteGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-[#E3EAE4] rounded-2xl p-5 sm:p-6">
          <h3 className="text-base font-semibold text-[#18241D]">Inventory by Category</h3>
          <p className="text-xs text-[#64786B] mt-0.5 mb-5">Estimated value across active stock.</p>
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={(data?.category_breakdown ?? []).slice(0, 6)}
                layout="vertical"
                margin={{ top: 0, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E9EFEA" horizontal={false} />
                <XAxis
                  type="number"
                  tickFormatter={(v) => `$${v}`}
                  tick={{ fill: '#64786B', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="category"
                  width={90}
                  tick={{ fill: '#3A4D41', fontSize: 11.5 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(v: unknown) => [formatCurrency(Number(v)), 'Value']}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #DCE5DD',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="value" fill="#517C64" radius={[0, 6, 6, 0]} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Expiring soon actionable table */}
      <section className="bg-white border border-[#E3EAE4] rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-[#EDF2EE] flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-[#18241D]">Use Soon Priority List</h3>
            <p className="text-xs text-[#64786B] mt-0.5">
              Items expiring within the next four days. Mark items used to record savings.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('waste')}
            className="text-xs font-semibold text-[#3D6B53] hover:text-[#234031] whitespace-nowrap cursor-pointer"
          >
            View waste risk →
          </button>
        </div>

        {data && data.expiring_items.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EDF2EE] bg-[#F9FBF9] text-[11.5px] font-semibold text-[#5C7063]">
                  <th className="py-2.5 px-5 sm:px-6">Item</th>
                  <th className="py-2.5 px-4">Location</th>
                  <th className="py-2.5 px-4">Expiry</th>
                  <th className="py-2.5 px-4">Risk</th>
                  <th className="py-2.5 px-4 text-right">Value</th>
                  <th className="py-2.5 px-5 sm:px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F4F1] text-sm">
                {data.expiring_items.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F8FBF8] transition-colors">
                    <td className="py-3 px-5 sm:px-6">
                      <div className="font-medium text-[#18241D]">{item.name}</div>
                      <div className="text-xs text-[#64786B]">
                        {item.quantity} {item.unit} · {item.category}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-[#4A5D51] whitespace-nowrap">{item.storage_location}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="text-[#18241D] font-medium">
                        {formatExpiryRelative(item.days_until_expiry)}
                      </div>
                      <div className="text-xs font-mono text-[#6F8276] tabular-nums">{item.expiry_date}</div>
                    </td>
                    <td className="py-3 px-4">
                      <RiskText risk={item.waste_risk ?? 'Low'} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#2D3E34]">
                      {formatCurrency(item.estimated_cost)}
                    </td>
                    <td className="py-3 px-5 sm:px-6 text-right">
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleMarkConsumed(item.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#224130] bg-[#EEF4EF] hover:bg-[#DFECE2] rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Mark used
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-6 py-10 text-center text-sm text-[#54675B]">
            Nothing is expiring in the next 4 days. You are all caught up.
          </div>
        )}
      </section>
    </div>
  );
}
