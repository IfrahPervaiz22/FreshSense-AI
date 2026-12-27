import { useEffect, useState } from 'react';
import { Upload } from 'lucide-react';
import { api, fileToDataUrl, imageUrlToDataUrl } from '../lib/api';
import type { MlIntegrationStatus } from '../shared/types';
import {
  ErrorBanner,
  FreshImage,
  MlPlaceholderNotice,
  PageHeader,
} from '../components/UiPrimitives';

interface FreshnessResult {
  produce_detected: string;
  visual_assessment: 'Fresh' | 'Use Soon' | 'Check Closely' | 'Unclear';
  confidence_note: string;
  estimated_days_remaining: number;
  observations: string[];
  storage_tip: string;
}

export function FreshnessPage() {
  const [mlInfo, setMlInfo] = useState<MlIntegrationStatus | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [result, setResult] = useState<FreshnessResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getMlStatus()
      .then((res) => setMlInfo(res.freshness_detection || null))
      .catch((err) => setError((err as Error).message));
  }, []);

  const handleUpload = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    setResult(null);
    try {
      setPhotoPreview(await fileToDataUrl(file));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleLoadSample = async () => {
    setError(null);
    setNotice(null);
    setResult(null);
    try {
      setPhotoPreview(
        await imageUrlToDataUrl('/src/assets/images/produce_freshness_sample_1798211238842.jpg')
      );
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleTestCnnPlaceholder = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await api.runMlPlaceholder('/api/ml/detect-freshness');
      setNotice(res.note);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleGeminiInspect = async () => {
    if (!photoPreview) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.analyzeWithGeminiVision(photoPreview, 'freshness');
      setResult(res.result as unknown as FreshnessResult);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Freshness Detection"
        subtitle="Inspect fruits and vegetables via the PyTorch CNN integration point or optional Gemini visual review."
      />

      {error ? <ErrorBanner message={error} /> : null}
      {mlInfo ? <MlPlaceholderNotice info={mlInfo} /> : null}

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-6 bg-white border border-[#E3EAE4] rounded-2xl p-5 space-y-4">
          <div className="aspect-[4/3] w-full rounded-xl overflow-hidden border border-[#E3EAE4] bg-[#F4F7F4]">
            {photoPreview ? (
              <FreshImage
                src={photoPreview}
                alt="Uploaded produce for freshness inspection"
                fallbackLabel="Produce photo"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="h-full flex flex-col items-center justify-center p-6 text-center text-[#5C7063]">
                <Upload className="w-6 h-6 mb-2 text-[#3D6B53]" aria-hidden="true" />
                <div className="text-sm font-medium text-[#18241D]">Upload fruit or vegetable photo</div>
                <p className="text-xs mt-1 max-w-xs">
                  Good daylight helps assess surface color, firmness cues, and wilting.
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <label className="px-3.5 py-2 text-xs font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Upload photo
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
              Load sample produce
            </button>
          </div>

          {photoPreview ? (
            <div className="flex flex-wrap gap-2 pt-2 border-t border-[#EDF2EE]">
              <button
                type="button"
                disabled={loading}
                onClick={handleGeminiInspect}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-[#3D6B53] hover:bg-[#2F5642] rounded-xl cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Inspecting…' : 'Inspect with Gemini Vision'}
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={handleTestCnnPlaceholder}
                className="px-3.5 py-2 text-xs font-medium text-[#2D3E34] bg-[#F2F6F3] hover:bg-[#E5ECE6] rounded-xl cursor-pointer disabled:opacity-50"
              >
                Test PyTorch CNN Stub
              </button>
            </div>
          ) : null}

          {notice ? (
            <p className="text-xs text-[#3A4D41] bg-[#F4F7F4] rounded-xl px-3.5 py-2.5 leading-relaxed">
              {notice}
            </p>
          ) : null}
        </div>

        <div className="lg:col-span-6 bg-white border border-[#E3EAE4] rounded-2xl p-6">
          <h2 className="text-base font-semibold text-[#18241D]">Visual Assessment Result</h2>
          {!result ? (
            <p className="mt-3 text-sm text-[#54675B] leading-relaxed">
              Upload a close-up produce image and select <span className="font-medium">Inspect with Gemini Vision</span> for visual cues, or connect a trained MobileNetV3/ResNet checkpoint at{' '}
              <code className="font-mono text-xs">backend/app/ml/freshness_cnn.py</code>.
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              <div className="flex items-baseline justify-between gap-4 pb-3 border-b border-[#EDF2EE]">
                <div>
                  <div className="text-xs text-[#64786B]">Detected produce</div>
                  <div className="text-lg font-semibold text-[#18241D]">{result.produce_detected}</div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-[#64786B]">Visual cue</div>
                  <div
                    className={`text-lg font-semibold ${
                      result.visual_assessment === 'Fresh'
                        ? 'text-[#236943]'
                        : result.visual_assessment === 'Use Soon'
                          ? 'text-[#8C5211]'
                          : 'text-[#992929]'
                    }`}
                  >
                    {result.visual_assessment}
                  </div>
                </div>
              </div>

              <div className="text-sm text-[#2D3E34]">
                <span className="font-semibold">Estimated window: </span>
                <span className="font-mono tabular-nums">~{result.estimated_days_remaining} days</span>
              </div>

              <div>
                <div className="text-xs font-semibold text-[#3A4D41] mb-1.5">Observations</div>
                <ul className="space-y-1.5 text-sm text-[#4A5D51] list-disc list-inside">
                  {result.observations.map((obs, i) => (
                    <li key={i}>{obs}</li>
                  ))}
                </ul>
              </div>

              <div className="bg-[#F4F7F4] rounded-xl p-3.5 text-xs text-[#3A4D41] leading-relaxed">
                <span className="font-semibold">Storage tip: </span>
                {result.storage_tip}
              </div>

              <p className="text-[11px] text-[#6F8276]">{result.confidence_note}</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
