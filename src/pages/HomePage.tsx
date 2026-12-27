import {
  Activity,
  ArrowRight,
  Camera,
  ChefHat,
  Flame,
  MessageSquareText,
  ShoppingBasket,
} from 'lucide-react';
import heroKitchen from '../assets/images/freshsense_hero_kitchen_1798211238751.jpg';
import { PublicLayout } from '../components/PublicLayout';

const FEATURES = [
  {
    icon: Camera,
    title: 'AI Food Recognition',
    description: 'Optional Gemini image analysis can help identify groceries; custom YOLO weights are not yet trained.',
    tone: 'bg-[#EAF2EC] text-[#3D6B53]',
  },
  {
    icon: ChefHat,
    title: 'Smart Recipe Recommendations',
    description: 'Find recipes matched to your active groceries and ingredients that need using soon.',
    tone: 'bg-[#F7EFE3] text-[#A5682C]',
  },
  {
    icon: Activity,
    title: 'Food Waste Prediction',
    description: 'See transparent shelf-life risk estimates based on your inventory, not a trained prediction model.',
    tone: 'bg-[#EAF0F5] text-[#4B6A83]',
  },
  {
    icon: Flame,
    title: 'Calorie Estimation',
    description: 'Log nutrition manually or use optional Gemini visual estimates; the custom model is not trained.',
    tone: 'bg-[#F8EBE7] text-[#A65743]',
  },
  {
    icon: ShoppingBasket,
    title: 'Smart Shopping Planner',
    description: 'Organize your list, track quantities, and plan around a household budget.',
    tone: 'bg-[#F1ECF7] text-[#72558B]',
  },
  {
    icon: MessageSquareText,
    title: 'AI Kitchen Assistant',
    description: 'Ask Gemini for kitchen help and inventory actions when a server API key is configured.',
    tone: 'bg-[#E8F3F2] text-[#3F7771]',
  },
];

const BENEFITS = [
  { title: 'Reduce food waste', detail: 'Notice what is expiring and plan to use it.' },
  { title: 'Save money', detail: 'Keep grocery spending and planned purchases in view.' },
  { title: 'Plan meals easily', detail: 'Connect your fridge inventory with recipe ideas.' },
  { title: 'Track nutrition', detail: 'Record calorie estimates alongside your meals.' },
];

export function HomePage() {
  return (
    <PublicLayout>
      <section className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-40 -top-44 h-[520px] w-[520px] rounded-full bg-[#EAF2EC] blur-3xl"
        />
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-16 sm:px-8 sm:py-20 lg:grid-cols-2 lg:gap-14 lg:py-24">
          <div className="landing-rise relative z-10">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#DCE8DE] bg-white/80 px-3.5 py-2 text-xs font-semibold text-[#3D6B53] shadow-sm">
              <span className="h-2 w-2 rounded-full bg-[#74A57F]" />
              A calmer, smarter way to run your kitchen
            </div>
            <h1 className="max-w-2xl font-display text-4xl font-bold leading-[1.08] tracking-tight text-[#18241D] sm:text-5xl lg:text-[62px]">
              Your Smart Kitchen{' '}
              <span className="text-[#3D6B53]">Starts Here</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-[#596D60] sm:text-lg sm:leading-8">
              Reduce food waste, discover delicious recipes, track groceries, and make smarter food
              choices with AI.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <a
                href="/signup"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#3D6B53] px-6 py-3.5 text-sm font-semibold text-white shadow-md shadow-[#3D6B53]/15 transition-all hover:-translate-y-0.5 hover:bg-[#2F5642] hover:shadow-lg"
              >
                Get Started <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
              <a
                href="#features"
                className="inline-flex items-center justify-center rounded-xl border border-[#D5E1D7] bg-white px-6 py-3.5 text-sm font-semibold text-[#34543F] transition-all hover:-translate-y-0.5 hover:border-[#9EB9A5] hover:bg-[#F5F8F5]"
              >
                Explore Features
              </a>
            </div>
            <p className="mt-6 text-xs leading-5 text-[#77877C]">
              AI vision and assistant features depend on optional Gemini configuration. Some custom
              ML models are still placeholders.
            </p>
          </div>

          <div className="landing-rise relative mx-auto w-full max-w-xl lg:max-w-none">
            <div className="absolute -inset-4 rounded-[2rem] bg-gradient-to-br from-[#DCE9DE] to-[#F1F5F0] rotate-2" />
            <div className="relative overflow-hidden rounded-[1.7rem] border border-white/80 bg-white p-2 shadow-[0_30px_70px_-35px_rgba(35,64,49,0.45)]">
              <img
                src={heroKitchen}
                alt="Fresh ingredients organized in a bright home kitchen"
                className="aspect-[5/4] w-full rounded-[1.25rem] object-cover"
              />
              <div className="absolute bottom-5 left-5 right-5 rounded-2xl border border-white/70 bg-white/90 p-4 shadow-lg backdrop-blur-sm sm:bottom-7 sm:left-7 sm:right-7 sm:p-5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#718176]">
                      From fridge to table
                    </p>
                    <p className="mt-1 font-display text-base font-bold text-[#21372A] sm:text-lg">
                      Make what you have go further.
                    </p>
                  </div>
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#EAF2EC] text-[#3D6B53]">
                    <ChefHat className="h-5 w-5" aria-hidden="true" />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="scroll-mt-24 bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#4A7658]">
              Kitchen tools, thoughtfully connected
            </p>
            <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-[#18241D] sm:text-4xl">
              A little more clarity in every corner
            </h2>
            <p className="mt-4 leading-7 text-[#617267]">
              Bring everyday kitchen planning together, from keeping an eye on groceries to
              deciding what to cook next.
            </p>
          </div>
          <div className="mt-11 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <article
                  key={feature.title}
                  className="rounded-2xl border border-[#E5ECE6] bg-white p-5 transition-all duration-200 hover:-translate-y-1 hover:border-[#C6D8C9] hover:shadow-[0_16px_35px_-24px_rgba(35,64,49,0.35)] sm:p-6"
                >
                  <span className={`grid h-11 w-11 place-items-center rounded-xl ${feature.tone}`}>
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 font-display text-lg font-bold text-[#21372A]">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-[#617267]">{feature.description}</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section className="bg-[#F2F6F2] py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#4A7658]">
              How it works
            </p>
            <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-[#18241D] sm:text-4xl">
              Three steps to a more mindful kitchen
            </h2>
          </div>
          <div className="mt-11 grid gap-5 md:grid-cols-3">
            {[
              { number: '01', title: 'Add your groceries', text: 'Keep your fridge and pantry inventory up to date.' },
              { number: '02', title: 'Get AI-powered suggestions', text: 'Explore inventory-matched recipes and helpful kitchen guidance.' },
              { number: '03', title: 'Cook smarter and waste less', text: 'Plan meals and shopping around what you already have.' },
            ].map((step) => (
              <article
                key={step.number}
                className="relative rounded-2xl border border-[#E1EAE2] bg-white p-6 sm:p-7"
              >
                <span className="font-mono text-sm font-semibold tracking-widest text-[#75A07F]">
                  {step.number}
                </span>
                <h3 className="mt-4 font-display text-xl font-bold text-[#21372A]">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-[#617267]">{step.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="grid items-center gap-10 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#4A7658]">
                A better kitchen rhythm
              </p>
              <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-[#18241D] sm:text-4xl">
                Small choices add up.
              </h2>
              <p className="mt-4 max-w-lg leading-7 text-[#617267]">
                FreshSense AI brings the practical details together so you can spend less time
                guessing and more time enjoying what you cook.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {BENEFITS.map((benefit) => (
                <div
                  key={benefit.title}
                  className="flex gap-3 rounded-2xl border border-[#E5ECE6] bg-[#FBFCFB] p-4"
                >
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#EAF2EC] text-[#3D6B53]">
                    <span className="h-2 w-2 rounded-full bg-current" />
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-[#274331]">{benefit.title}</h3>
                    <p className="mt-1 text-xs leading-5 text-[#718176]">{benefit.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="px-5 pb-16 sm:px-8 sm:pb-20">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 rounded-[2rem] bg-[#234031] px-6 py-9 text-white sm:px-10 sm:py-11 md:flex-row md:items-center">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#BBD1BF]">
              Your kitchen, with a little more insight
            </p>
            <h2 className="mt-2 font-display text-2xl font-bold sm:text-3xl">
              Ready to make the most of what you have?
            </h2>
          </div>
          <a
            href="/signup"
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-[#234031] transition-all hover:-translate-y-0.5 hover:bg-[#F2F6F2]"
          >
            Get Started <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </section>
    </PublicLayout>
  );
}
