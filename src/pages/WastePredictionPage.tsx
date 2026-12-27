import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Check } from 'lucide-react';
import { api, formatCurrency, formatExpiryRelative } from '../lib/api';
import type { GroceryItem, MlIntegrationStatus } from '../shared/types';
import {
  ErrorBanner,
  LoadingRows,
  MetricCard,
  MlPlaceholderNotice,
  PageHeader,
  RiskText,
} from '../components/UiPrimitives';

export function WastePredictionPage({ onInventoryChanged }: { onInventoryChanged: () => void }) {
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [counts, setCounts] = useState({ Low: 0, Medium: 0, High: 0 });
  const [valueAtRisk, setValueAtRisk] = useState(0);
  const [modelInfo, setModelInfo] = useState<MlIntegrationStatus | null>(null);
  const [riskFilter, setRiskFilter] = useState<'All' | 'High' | 'Medium' | 'Low'>('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getWastePredictions();
      setItems(res.items);
      setCounts(res.counts);
      setValueAtRisk(res.value_at_risk);
      setModelInfo(res.model_info);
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
    try {
      await api.updateGrocery(id, { status: 'consumed' });
      onInventoryChanged();
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const chartData = [
    { tier: 'High Risk', count: counts.High, color: '#B44343' },
    { tier: 'Medium Risk', count: counts.Medium, color: '#C57B27' },
    { tier: 'Low Risk', count: counts.Low, color: '#3D6B53' },
  ];

  const visible = riskFilter === 'All' ? items : items.filter((i) => i.waste_risk === riskFilter);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Food Waste Prediction"
        subtitle="Identify High, Medium, and Low spoilage risk items using shelf-life rules, ready for scikit-learn model integration."
      />

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}
      {modelInfo ? <MlPlaceholderNotice info={modelInfo} /> : null}

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="High risk items"
          value={String(counts.High)}
          detail="Use today or freeze"
          tone={counts.High > 0 ? 'danger' : 'sage'}
        />
        <MetricCard
          label="Medium risk items"
          value={String(counts.Medium)}
          detail="Plan within 3–5 days"
          tone={counts.Medium > 0 ? 'amber' : 'sage'}
        />
        <MetricCard
          label="Low risk items"
          value={String(counts.Low)}
          detail="Healthy shelf life"
          tone="sage"
        />
        <MetricCard
          label="Value at risk"
          value={formatCurrency(valueAtRisk)}
          detail="High + Medium tier stock"
        />
      </section>

      <section className="bg-white border border-[#E3EAE4] rounded-2xl p-5 sm:p-6">
        <h2 className="text-base font-semibold text-[#18241D]">Risk Tier Distribution</h2>
        <p className="text-xs text-[#64786B] mt-0.5 mb-5">
          Number of active grocery items grouped by current rule-based risk tier.
        </p>
        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 4, right: 16, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E9EFEA" vertical={false} />
              <XAxis
                dataKey="tier"
                tick={{ fill: '#3A4D41', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: '#64786B', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  borderRadius: '12px',
                  border: '1px solid #DCE5DD',
                  fontSize: '12px',
                }}
              />
              <Bar dataKey="count" radius={[8, 8, 0, 0]} barSize={56}>
                {chartData.map((entry) => (
                  <Cell key={entry.tier} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="bg-white border border-[#E3EAE4] rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-[#EDF2EE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#18241D]">Item Risk & Recommendations</h2>
            <p className="text-xs text-[#64786B] mt-0.5">
              Heuristic ranking prior to attaching a trained scikit-learn classifier.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#EAEFEA] rounded-xl w-fit">
            {(['All', 'High', 'Medium', 'Low'] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setRiskFilter(tier)}
                className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  riskFilter === tier
                    ? 'bg-white text-[#18241D] shadow-xs'
                    : 'text-[#54675B] hover:text-[#18241D]'
                }`}
              >
                {tier}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="p-6">
            <LoadingRows count={5} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EDF2EE] bg-[#F9FBF9] text-[11.5px] font-semibold text-[#5C7063]">
                  <th className="py-3 px-5">Item</th>
                  <th className="py-3 px-4">Risk level</th>
                  <th className="py-3 px-4">Expiry</th>
                  <th className="py-3 px-4">Recommendation</th>
                  <th className="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F4F1] text-sm">
                {visible.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F8FBF8] transition-colors">
                    <td className="py-3 px-5">
                      <div className="font-medium text-[#18241D]">{item.name}</div>
                      <div className="text-xs text-[#64786B]">
                        {item.category} · {formatCurrency(item.estimated_cost)}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <RiskText risk={item.waste_risk ?? 'Low'} />
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-[#2D3E34]">
                      <div>{formatExpiryRelative(item.days_until_expiry)}</div>
                      <div className="text-xs font-mono tabular-nums text-[#6F8276]">
                        {item.expiry_date}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#4A5D51] max-w-sm leading-relaxed">
                      {item.recommendation}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => handleMarkConsumed(item.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#224130] bg-[#EEF4EF] hover:bg-[#DFECE2] rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Rescued
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
