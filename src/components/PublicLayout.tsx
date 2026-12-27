import { useState, type ReactNode } from 'react';
import { Leaf, Menu, X } from 'lucide-react';

const PUBLIC_LINKS = [
  { href: '/', label: 'Home' },
  { href: '/about', label: 'About Us' },
  { href: '/contact', label: 'Contact Us' },
];

function NavigationLinks({ onSelect }: { onSelect?: () => void }) {
  return (
    <>
      {PUBLIC_LINKS.map((link) => (
        <a
          key={link.href}
          href={link.href}
          onClick={onSelect}
          className="text-sm font-medium text-[#53675B] transition-colors hover:text-[#234031]"
        >
          {link.label}
        </a>
      ))}
    </>
  );
}

export function PublicLayout({ children }: { children: ReactNode }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[#F8FAF8] text-[#18241D]">
      <header className="sticky top-0 z-40 border-b border-[#E5ECE6] bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-5 px-5 sm:px-8">
          <a href="/" className="flex shrink-0 items-center gap-2.5" aria-label="FreshSense AI home">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#3D6B53] text-white shadow-sm">
              <Leaf className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-[#18241D]">
              FreshSense <span className="text-[#3D6B53]">AI</span>
            </span>
          </a>

          <nav className="hidden items-center gap-8 md:flex" aria-label="Public navigation">
            <NavigationLinks />
          </nav>

          <div className="hidden shrink-0 items-center gap-3 md:flex">
            <a
              href="/signin"
              className="rounded-xl px-4 py-2.5 text-sm font-semibold text-[#34543F] transition-colors hover:bg-[#F1F6F2]"
            >
              Sign In
            </a>
            <a
              href="/signup"
              className="rounded-xl bg-[#3D6B53] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:-translate-y-0.5 hover:bg-[#2F5642] hover:shadow-md"
            >
              Get Started
            </a>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((open) => !open)}
            className="grid h-10 w-10 place-items-center rounded-xl text-[#34543F] transition-colors hover:bg-[#F1F6F2] md:hidden"
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-public-navigation"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileMenuOpen ? (
          <nav
            id="mobile-public-navigation"
            className="space-y-4 border-t border-[#E5ECE6] bg-white px-5 py-5 md:hidden"
            aria-label="Mobile public navigation"
          >
            <div className="flex flex-col gap-4">
              <NavigationLinks onSelect={() => setMobileMenuOpen(false)} />
            </div>
            <div className="flex gap-3 border-t border-[#EDF2EE] pt-4">
              <a
                href="/signin"
                onClick={() => setMobileMenuOpen(false)}
                className="flex-1 rounded-xl border border-[#DCE7DE] px-4 py-2.5 text-center text-sm font-semibold text-[#34543F]"
              >
                Sign In
              </a>
              <a
                href="/signup"
                onClick={() => setMobileMenuOpen(false)}
                className="flex-1 rounded-xl bg-[#3D6B53] px-4 py-2.5 text-center text-sm font-semibold text-white"
              >
                Get Started
              </a>
            </div>
          </nav>
        ) : null}
      </header>

      <main>{children}</main>

      <footer className="border-t border-[#E3EAE4] bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-8 sm:px-8 md:flex-row md:items-center md:justify-between">
          <a href="/" className="flex items-center gap-2.5" aria-label="FreshSense AI home">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#EAF2EC] text-[#3D6B53]">
              <Leaf className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="font-display font-bold tracking-tight text-[#18241D]">
              FreshSense AI
            </span>
          </a>
          <nav className="flex flex-wrap gap-x-6 gap-y-2" aria-label="Footer navigation">
            <NavigationLinks />
          </nav>
          <p className="text-xs text-[#718176]">
            © {new Date().getFullYear()} FreshSense AI. Smarter kitchens, less waste.
          </p>
        </div>
      </footer>
    </div>
  );
}
