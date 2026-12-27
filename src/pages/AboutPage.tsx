import { Activity, Database, Leaf, Sparkles, Utensils } from 'lucide-react';
import { PublicLayout } from '../components/PublicLayout';

const PROJECT_FEATURES = [
  {
    title: 'Inventory and recipes',
    status: 'Available',
    detail:
      'Grocery tracking, expiry-aware recipe matching, recipe serving adjustments, and shopping-list workflows are implemented.',
    icon: Utensils,
  },
  {
    title: 'Waste risk insights',
    status: 'Rules-based',
    detail:
      'Current risk tiers use transparent shelf-life and inventory rules. A trained waste-prediction model is not loaded.',
    icon: Activity,
  },
  {
    title: 'Visual AI and nutrition',
    status: 'Optional / in progress',
    detail:
      'Gemini image analysis can be used when configured. Custom YOLO, freshness, and calorie models are placeholders; calorie entries can also be manual.',
    icon: Sparkles,
  },
  {
    title: 'Kitchen assistant',
    status: 'Gemini integration',
    detail:
      'The assistant can use Gemini and live inventory actions when the server API key is configured.',
    icon: Leaf,
  },
];

export function AboutPage() {
  return (
    <PublicLayout>
      <section className="bg-gradient-to-b from-[#EEF5EF] to-[#F8FAF8]">
        <div className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-20">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#4A7658]">
            About FreshSense AI
          </p>
          <h1 className="mt-3 max-w-3xl font-display text-4xl font-bold leading-tight tracking-tight text-[#18241D] sm:text-5xl">
            A thoughtful toolkit for everyday food decisions.
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-[#596D60] sm:text-lg sm:leading-8">
            FreshSense AI is a smart kitchen management project that connects grocery inventory,
            recipe ideas, shopping plans, and food insights in one place.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-16 px-5 py-14 sm:px-8 sm:py-16">
        <section className="grid gap-8 md:grid-cols-2">
          <article className="rounded-3xl border border-[#E3EAE4] bg-white p-6 shadow-sm sm:p-8">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#EAF2EC] text-[#3D6B53]">
              <Leaf className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 className="mt-5 font-display text-2xl font-bold text-[#21372A]">Our mission</h2>
            <p className="mt-3 leading-7 text-[#617267]">
              Help households make more of the food they already have. We bring useful inventory
              context into meal and shopping decisions, with clear explanations about what is
              automated and what still needs a trained model.
            </p>
          </article>
          <article className="rounded-3xl border border-[#E3EAE4] bg-white p-6 shadow-sm sm:p-8">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#F7EFE3] text-[#A5682C]">
              <Database className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 className="mt-5 font-display text-2xl font-bold text-[#21372A]">The problem we address</h2>
            <p className="mt-3 leading-7 text-[#617267]">
              Groceries can be forgotten, expiry dates are easy to miss, and planning a meal around
              what is on hand takes effort. FreshSense AI helps make that information visible so
              users can plan meals, track purchases, and reduce avoidable waste.
            </p>
          </article>
        </section>

        <section>
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#4A7658]">
              What is in the project
            </p>
            <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-[#18241D] sm:text-4xl">
              Useful features, clearly described
            </h2>
          </div>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {PROJECT_FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <article
                  key={feature.title}
                  className="rounded-2xl border border-[#E3EAE4] bg-white p-5 sm:p-6"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#F0F5F1] text-[#3D6B53]">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <h3 className="font-display text-lg font-bold text-[#21372A]">
                        {feature.title}
                      </h3>
                    </div>
                    <span className="shrink-0 rounded-full bg-[#F1F5F1] px-2.5 py-1 text-[10px] font-semibold text-[#4A6857]">
                      {feature.status}
                    </span>
                  </div>
                  <p className="mt-4 text-sm leading-6 text-[#617267]">{feature.detail}</p>
                </article>
              );
            })}
          </div>
          <p className="mt-4 rounded-xl border border-[#E7E8D9] bg-[#FBFAF1] px-4 py-3 text-xs leading-5 text-[#716A43]">
            AI availability depends on server configuration. Custom ML model weights are not
            currently trained or loaded; this site does not present placeholder outputs as trained
            predictions.
          </p>
        </section>

        <section className="rounded-3xl bg-[#234031] px-6 py-8 text-white sm:px-9 sm:py-10">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#BBD1BF]">
            Technologies used
          </p>
          <div className="mt-5 grid gap-6 md:grid-cols-2">
            <div>
              <h2 className="font-display text-xl font-bold">Primary application</h2>
              <p className="mt-2 text-sm leading-6 text-[#DAE6DC]">
                React, TypeScript, Vite, Tailwind CSS, Node.js, Express, and SQLite persisted
                through sql.js. Optional Google Gemini integrations provide server-side vision and
                assistant capabilities when configured.
              </p>
            </div>
            <div>
              <h2 className="font-display text-xl font-bold">ML integration scaffold</h2>
              <p className="mt-2 text-sm leading-6 text-[#DAE6DC]">
                The repository also includes a FastAPI and SQLAlchemy backend scaffold with
                documented model integration points for future trained YOLO, scikit-learn, and
                PyTorch models.
              </p>
            </div>
          </div>
        </section>
      </div>
    </PublicLayout>
  );
}
