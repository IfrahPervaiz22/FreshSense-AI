import { useState, type ReactNode } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Leaf } from 'lucide-react';
import type { MlIntegrationStatus } from '../shared/types';

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between mb-6">
      <div className="min-w-0">
        <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-[#18241D] leading-tight text-balance">
          {title}
        </h1>
        <p className="mt-1 text-sm text-[#54675B] max-w-2xl leading-relaxed">{subtitle}</p>
      </div>
      {action ? <div className="flex items-center gap-2.5 shrink-0">{action}</div> : null}
    </div>
  );
}

export function MetricCard({
  label,
  value,
  detail,
  tone = 'default',
}: {
  label: string;
  value: string;
  detail: string;
  tone?: 'default' | 'sage' | 'amber' | 'danger';
}) {
  const valueColor =
    tone === 'sage'
      ? 'text-[#2F5642]'
      : tone === 'amber'
        ? 'text-[#8C5211]'
        : tone === 'danger'
          ? 'text-[#992929]'
          : 'text-[#18241D]';

  return (
    <div className="bg-white border border-[#E3EAE4] rounded-2xl p-5 flex flex-col justify-between transition-colors hover:border-[#C8D6CB]">
      <span className="text-[13px] font-medium text-[#54675B]">{label}</span>
      <div className={`mt-2.5 text-[28px] font-semibold tracking-tight tabular-nums font-display leading-none ${valueColor}`}>
        {value}
      </div>
      <span className="mt-2.5 text-xs text-[#64786B]">{detail}</span>
    </div>
  );
}

export function RiskText({ risk }: { risk: 'Low' | 'Medium' | 'High' }) {
  if (risk === 'High') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#992929] whitespace-nowrap">
        <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
        High risk
      </span>
    );
  }
  if (risk === 'Medium') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8C5211] whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
        Medium risk
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#236943] whitespace-nowrap">
      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
      Low risk
    </span>
  );
}

export function MlPlaceholderNotice({ info }: { info: MlIntegrationStatus }) {
  return (
    <div className="bg-[#F4F7F4] border border-[#D8E3DA] rounded-2xl p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <Info className="w-4 h-4 text-[#3D6B53] mt-0.5 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#3D6B53] font-medium">
            <span>Integration Placeholder (Untrained Model)</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[11px]">{info.framework}</span>
          </div>
          <p className="mt-1.5 text-sm text-[#2D3E34] leading-relaxed">{info.message}</p>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#54675B] pt-3 border-t border-[#DEE7DF]">
            <div className="truncate">
              <span className="font-medium text-[#2D3E34]">Endpoint: </span>
              <code className="font-mono text-[11px]">{info.endpoint}</code>
            </div>
            <div className="truncate">
              <span className="font-medium text-[#2D3E34]">Python module: </span>
              <code className="font-mono text-[11px]">{info.python_module}</code>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="bg-[#FDF2F2] border border-[#F0D0D0] rounded-2xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-[#8F2424]">
      <div className="flex items-center gap-2.5 min-w-0">
        <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{message}</span>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="px-3 py-1.5 text-xs font-medium bg-white border border-[#E6BDBD] rounded-lg hover:bg-[#FAF0F0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="bg-white border border-[#E3EAE4] rounded-2xl px-6 py-12 text-center">
      <div className="mx-auto w-10 h-10 rounded-xl bg-[#EEF4EF] flex items-center justify-center text-[#3D6B53] mb-3">
        <Leaf className="w-5 h-5" aria-hidden="true" />
      </div>
      <h3 className="text-base font-semibold text-[#18241D]">{title}</h3>
      <p className="mt-1 text-sm text-[#54675B] max-w-md mx-auto">{description}</p>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 px-4 py-2 text-sm font-medium text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl transition-colors cursor-pointer"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

export function LoadingRows({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-3" aria-label="Loading content">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="h-12 w-full rounded-xl bg-[#EDF2EE] animate-pulse"
        />
      ))}
    </div>
  );
}

export function FreshImage({
  src,
  alt,
  className = '',
  fallbackLabel,
}: {
  src?: string;
  alt: string;
  className?: string;
  fallbackLabel: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={`${alt} image unavailable`}
        className={`relative overflow-hidden bg-gradient-to-br from-[#EDF4EE] via-[#E3EDE5] to-[#D4E3D7] flex flex-col items-center justify-center p-4 text-center ${className}`}
      >
        <div
          aria-hidden="true"
          className="absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/30"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-12 -left-8 h-36 w-36 rounded-full bg-[#BFD3C4]/35"
        />
        <div className="relative flex flex-col items-center">
          <div className="mb-2 grid h-12 w-12 place-items-center rounded-full border border-white/80 bg-white/65 shadow-sm">
            <Leaf className="w-6 h-6 text-[#3D6B53]/80" aria-hidden="true" />
          </div>
          <span className="text-xs font-semibold text-[#2F5642]">{fallbackLabel}</span>
          <span className="mt-1 text-[10px] font-medium tracking-wide text-[#64786B]">
            Recipe photo unavailable
          </span>
        </div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
