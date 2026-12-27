import { useState, type ReactNode } from 'react';
import {
  Activity,
  CalendarDays,
  Camera,
  ChefHat,
  Flame,
  LayoutDashboard,
  Leaf,
  LogOut,
  Menu,
  MessageSquareText,
  PiggyBank,
  Refrigerator,
  ShoppingBasket,
  X,
} from 'lucide-react';
import type { UserProfile } from '../shared/types';

export type NavPageId =
  | 'dashboard'
  | 'fridge'
  | 'recipes'
  | 'waste'
  | 'shopping'
  | 'calories'
  | 'assistant'
  | 'freshness'
  | 'planner'
  | 'savings';

interface NavGroup {
  label: string;
  items: Array<{ id: NavPageId; label: string; icon: typeof LayoutDashboard }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'fridge', label: 'Smart Fridge', icon: Refrigerator },
      { id: 'recipes', label: 'Recipes', icon: ChefHat },
      { id: 'planner', label: 'Meal Planner', icon: CalendarDays },
    ],
  },
  {
    label: 'Intelligence',
    items: [
      { id: 'waste', label: 'Waste Prediction', icon: Activity },
      { id: 'freshness', label: 'Freshness Detection', icon: Camera },
      { id: 'calories', label: 'Calorie Estimator', icon: Flame },
      { id: 'assistant', label: 'Kitchen Assistant', icon: MessageSquareText },
    ],
  },
  {
    label: 'Budget',
    items: [
      { id: 'shopping', label: 'Shopping Planner', icon: ShoppingBasket },
      { id: 'savings', label: 'Savings Dashboard', icon: PiggyBank },
    ],
  },
];

const PAGE_TITLES: Record<NavPageId, string> = {
  dashboard: 'Dashboard',
  fridge: 'Smart Fridge',
  recipes: 'Recipe Recommendations',
  waste: 'Food Waste Prediction',
  shopping: 'Smart Shopping Planner',
  calories: 'Calorie Estimator',
  assistant: 'AI Kitchen Assistant',
  freshness: 'Freshness Detection',
  planner: 'Weekly Meal Planner',
  savings: 'Savings Dashboard',
};

export function SidebarLayout({
  activePage,
  onNavigate,
  expiringCount,
  user,
  onLogout,
  children,
}: {
  activePage: NavPageId;
  onNavigate: (page: NavPageId) => void;
  expiringCount: number;
  user: UserProfile;
  onLogout: () => void;
  children: ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSelect = (page: NavPageId) => {
    onNavigate(page);
    setMobileOpen(false);
  };

  const navContent = (
    <div className="flex h-full flex-col bg-white border-r border-[#E3EAE4]">
      <div className="h-16 px-5 flex items-center justify-between border-b border-[#EDF2EE]">
        <button
          type="button"
          onClick={() => handleSelect('dashboard')}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <span className="w-8 h-8 rounded-xl bg-[#3D6B53] text-white flex items-center justify-center shrink-0">
            <Leaf className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="font-display text-[17px] font-semibold tracking-tight text-[#18241D] whitespace-nowrap">
            FreshSense AI
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-[#54675B] hover:bg-[#F2F6F3]"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Main navigation">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="px-3 mb-2 text-[11px] font-semibold text-[#6F8276] tracking-wide">
              {group.label}
            </div>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activePage === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleSelect(item.id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[13.5px] transition-colors cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-[#EAF2EC] text-[#224130] font-semibold'
                          : 'text-[#4A5D51] hover:bg-[#F4F7F4] hover:text-[#18241D] font-medium'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#3D6B53]' : 'text-[#6A7E71]'}`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.id === 'fridge' && expiringCount > 0 ? (
                        <span className="text-[11px] font-mono tabular-nums text-[#8C5211] font-semibold shrink-0">
                          {expiringCount}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-[#EDF2EE]">
        <button
          type="button"
          onClick={() => handleSelect('assistant')}
          className="w-full py-2.5 px-3 rounded-xl bg-[#F4F7F4] hover:bg-[#EBF2EC] text-left transition-colors cursor-pointer"
        >
          <div className="text-xs font-semibold text-[#224130]">Quick Kitchen Command</div>
          <div className="text-[11px] text-[#5C7063] mt-0.5 truncate">
            Try “add milk” or check expiry
          </div>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F6F8F6] text-[#18241D] flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">{navContent}</aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#18241D]/30 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10">{navContent}</aside>
        </div>
      ) : null}

      {/* Main workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-sm border-b border-[#E3EAE4] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-xl text-[#4A5D51] hover:bg-[#F2F6F3] shrink-0"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#6F8276] hidden sm:inline whitespace-nowrap">FreshSense AI</span>
              <span className="text-[#B8C7BC] hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-[#18241D] truncate">{PAGE_TITLES[activePage]}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="max-w-[88px] truncate text-right sm:max-w-[140px] md:hidden">
              <span className="text-xs font-semibold text-[#304638]">{user.name}</span>
            </div>
            <div className="hidden min-w-0 max-w-[180px] text-right md:block">
              <p className="truncate text-xs font-semibold text-[#304638]">{user.name}</p>
              <p className="truncate text-[10px] text-[#718176]">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('fridge')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#3D6B53] px-2.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#2F5642] sm:px-3.5"
            >
              <Refrigerator className="h-4 w-4 sm:hidden" aria-hidden="true" />
              <span className="hidden sm:inline">Manage Fridge</span>
              <span className="sm:hidden">Fridge</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Log out"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5DD] px-2.5 py-2 text-xs font-semibold text-[#34543F] transition-colors hover:bg-[#F2F6F3] sm:px-3"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Log out</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 lg:py-8 max-w-[1360px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
