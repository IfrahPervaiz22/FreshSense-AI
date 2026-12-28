import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { api, formatCurrency } from '../lib/api';
import type { BudgetSettings, MonthlyHistoryPoint } from '../shared/types';
import { ErrorBanner, LoadingRows, MetricCard, PageHeader } from '../components/UiPrimitives';

export function SavingsPage() {
  const [data, setData] = useState<{
    history: MonthlyHistoryPoint[];
    budget: BudgetSettings;
    cumulative_saved: number;
    cumulative_waste: number;
    total_items_saved: number;
    total_items_wasted: number;
    waste_reduction_rate: number;
    category_breakdown: Array<{ category: string; count: number; value: number }>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.getSavings());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const history = Array.isArray(data?.history) ? data.history : [];
  const hasHistory = history.length > 0;
  const hasSpendHistory = history.some((row) => Number.isFinite(row.spend_cost) && row.spend_cost > 0);
  const wasteReductionRate =
    data && Number.isFinite(data.waste_reduction_rate) ? data.waste_reduction_rate : 0;

  const handleExportCsv = () => {
    if (!data || !hasHistory) return;
    const rows = [
      ['Month', 'Saved ($)', 'Waste ($)', 'Spend ($)', 'Items Saved', 'Items Wasted'].join(','),
      ...history.map((h) =>
        [h.month_label, h.saved_cost, h.waste_cost, h.spend_cost, h.items_saved, h.items_wasted].join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'freshsense-savings-report.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Savings Dashboard" subtitle="Track cumulative food waste reduction and grocery spend." />
        <LoadingRows count={5} />
      </div>
    );
  }

  if (!data && error) {
    return (
      <div className="space-y-6">
        <PageHeader title="Savings Dashboard" subtitle="Track cumulative food waste reduction and grocery spend." />
        <ErrorBanner message={error} onRetry={load} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Savings Dashboard"
        subtitle="Six-month financial impact from rescuing expiring ingredients and staying within your grocery budget."
        action={
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!hasHistory}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#224130] bg-white border border-[#D4DFD6] hover:bg-[#F2F7F3] rounded-xl cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export CSV
          </button>
        }
      />

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Cumulative saved (6 mo)"
          value={formatCurrency(data?.cumulative_saved ?? 0)}
          detail={`${data?.total_items_saved ?? 0} ingredients rescued`}
          tone="sage"
        />
        <MetricCard
          label="Cumulative waste (6 mo)"
          value={formatCurrency(data?.cumulative_waste ?? 0)}
          detail={`${data?.total_items_wasted ?? 0} items discarded`}
          tone="amber"
        />
        <MetricCard
          label="Waste reduction trend"
          value={wasteReductionRate > 0 ? `-${wasteReductionRate}%` : '0%'}
          detail={hasHistory ? 'First to latest tracked month' : 'No monthly history tracked yet'}
          tone="sage"
        />
        <MetricCard
          label="Monthly budget target"
          value={formatCurrency(data?.budget.monthly_budget ?? 0)}
          detail={`Household of ${data?.budget.household_size ?? 2}`}
        />
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-[#E3EAE4] rounded-2xl p-5 sm:p-6">
          <h2 className="text-base font-semibold text-[#18241D]">Monthly Savings vs. Food Waste</h2>
          <p className="text-xs text-[#64786B] mt-0.5 mb-5">Dollars saved by using items before expiry vs. wasted.</p>
          <div className="h-[260px] w-full">
            {hasHistory ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={history} margin={{ top: 4, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E9EFEA" vertical={false} />
                  <XAxis dataKey="month_label" tick={{ fill: '#64786B', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis
                    tickFormatter={(value) => formatCurrency(Number(value))}
                    tick={{ fill: '#64786B', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      formatCurrency(Number(value)),
                      String(name) === 'saved_cost' ? 'Saved' : 'Wasted',
                    ]}
                    contentStyle={{ borderRadius: '12px', border: '1px solid #DCE5DD', fontSize: '12px' }}
                  />
                  <Bar dataKey="saved_cost" fill="#3D6B53" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="waste_cost" fill="#D68B45" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center px-6 text-center" role="status">
                <p className="text-sm text-[#64786B]">
                  No savings data yet. Start tracking your groceries to see your progress.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="bg-white border border-[#E3EAE4] rounded-2xl p-5 sm:p-6">
          <h2 className="text-base font-semibold text-[#18241D]">Monthly Grocery Spend</h2>
          <p className="text-xs text-[#64786B] mt-0.5 mb-5">Tracked spend compared to previous months.</p>
          <div className="h-[260px] w-full">
            {hasSpendHistory ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={history} margin={{ top: 4, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E9EFEA" vertical={false} />
                  <XAxis dataKey="month_label" tick={{ fill: '#64786B', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis
                    tickFormatter={(value) => formatCurrency(Number(value))}
                    tick={{ fill: '#64786B', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(value: unknown) => [formatCurrency(Number(value)), 'Spend']}
                    contentStyle={{ borderRadius: '12px', border: '1px solid #DCE5DD', fontSize: '12px' }}
                  />
                  <Line
                    type="monotone"
                    dataKey="spend_cost"
                    stroke="#2F5642"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#3D6B53' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center px-6 text-center" role="status">
                <p className="text-sm text-[#64786B]">No grocery spend has been recorded yet.</p>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="bg-white border border-[#E3EAE4] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EDF2EE]">
          <h2 className="text-base font-semibold text-[#18241D]">Monthly Breakdown</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F9FBF9] border-b border-[#EDF2EE] text-[11.5px] font-semibold text-[#5C7063]">
                <th className="py-2.5 px-5">Month</th>
                <th className="py-2.5 px-4 text-right">Grocery Spend</th>
                <th className="py-2.5 px-4 text-right">Saved</th>
                <th className="py-2.5 px-4 text-right">Wasted</th>
                <th className="py-2.5 px-4 text-right">Items Saved</th>
                <th className="py-2.5 px-5 text-right">Items Wasted</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F4F1] text-sm font-mono tabular-nums">
              {history.length > 0 ? (
                history.map((row) => (
                  <tr key={row.id} className="hover:bg-[#F8FBF8]">
                    <td className="py-3 px-5 font-sans font-medium text-[#18241D]">{row.month_label}</td>
                    <td className="py-3 px-4 text-right text-[#2D3E34]">
                      {row.spend_cost > 0 ? formatCurrency(row.spend_cost) : 'Not tracked'}
                    </td>
                    <td className="py-3 px-4 text-right text-[#236943]">{formatCurrency(row.saved_cost)}</td>
                    <td className="py-3 px-4 text-right text-[#8C5211]">{formatCurrency(row.waste_cost)}</td>
                    <td className="py-3 px-4 text-right text-[#2D3E34]">{row.items_saved}</td>
                    <td className="py-3 px-5 text-right text-[#64786B]">{row.items_wasted}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="px-5 py-6 text-center font-sans text-sm text-[#64786B]">
                    No monthly records yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
