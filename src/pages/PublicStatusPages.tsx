import { ArrowRight, Leaf } from 'lucide-react';
import { PublicLayout } from '../components/PublicLayout';

export function NotFoundPage() {
  return (
    <PublicLayout>
      <section className="grid min-h-[68vh] place-items-center px-5 py-16 sm:px-8">
        <div className="text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#EAF2EC] text-[#3D6B53]">
            <Leaf className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="mt-5 text-xs font-bold uppercase tracking-[0.18em] text-[#4A7658]">
            Page not found
          </p>
          <h1 className="mt-2 font-display text-3xl font-bold text-[#18241D]">
            Let’s get you back on track.
          </h1>
          <a
            href="/"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#3D6B53] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#2F5642]"
          >
            Return home <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </section>
    </PublicLayout>
  );
}
