import { useState, type FormEvent, type ReactNode } from 'react';
import { Eye, EyeOff, Leaf, LockKeyhole, UserRound } from 'lucide-react';
import type { UserProfile } from '../shared/types';
import { PublicLayout } from '../components/PublicLayout';
import { api } from '../lib/api';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function AuthCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <PublicLayout>
      <section className="grid min-h-[68vh] place-items-center bg-[#F5F8F5] px-5 py-12 sm:px-8 sm:py-16">
        <div className="w-full max-w-md rounded-3xl border border-[#E2EAE3] bg-white p-6 shadow-[0_24px_60px_-38px_rgba(35,64,49,0.4)] sm:p-8">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#EAF2EC] text-[#3D6B53]">
            <Leaf className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="mt-5 text-center">
            <h1 className="font-display text-3xl font-bold tracking-tight text-[#18241D]">
              {title}
            </h1>
            <p className="mt-2 text-sm leading-6 text-[#617267]">{subtitle}</p>
          </div>
          <div className="mt-7">{children}</div>
        </div>
      </section>
    </PublicLayout>
  );
}

function FormError({ message }: { message: string }) {
  return message ? (
    <p
      role="alert"
      className="rounded-xl border border-[#E9C9C1] bg-[#FCF1EE] px-4 py-3 text-sm leading-5 text-[#8C4032]"
    >
      {message}
    </p>
  ) : null;
}

const fieldClassName =
  'w-full rounded-xl border border-[#DCE5DD] bg-[#FCFDFC] px-4 py-3 text-sm text-[#18241D] outline-none transition focus:border-[#6D9A78] focus:ring-4 focus:ring-[#EAF2EC]';

function authSwitchHref(path: '/signin' | '/signup'): string {
  const returnTo = new URLSearchParams(window.location.search).get('returnTo');
  return returnTo ? `${path}?returnTo=${encodeURIComponent(returnTo)}` : path;
}

export function SignInPage({
  onAuthenticated,
}: {
  onAuthenticated: (user: UserProfile) => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const signUpHref = authSwitchHref('/signup');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');

    const normalizedEmail = email.trim();
    if (!EMAIL_PATTERN.test(normalizedEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }

    setLoading(true);
    try {
      const result = await api.login({ email: normalizedEmail, password });
      onAuthenticated(result.user);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not sign you in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard
      title="Welcome back"
      subtitle="Sign in to manage your kitchen and groceries."
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label htmlFor="signin-email" className="mb-1.5 block text-sm font-semibold text-[#304638]">
            Email
          </label>
          <input
            id="signin-email"
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className={fieldClassName}
            placeholder="you@example.com"
          />
        </div>
        <div>
          <label htmlFor="signin-password" className="mb-1.5 block text-sm font-semibold text-[#304638]">
            Password
          </label>
          <div className="relative">
            <input
              id="signin-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              maxLength={72}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={`${fieldClassName} pr-12`}
              placeholder="Enter your password"
            />
            <button
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-xl text-[#65796A] transition-colors hover:text-[#34543F]"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
        <FormError message={error} />
        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-xl bg-[#3D6B53] px-5 py-3.5 text-sm font-semibold text-white transition-all hover:bg-[#2F5642] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? 'Signing in…' : 'Sign In'}
        </button>
        <p className="text-center text-sm text-[#65796A]">
          New to FreshSense AI?{' '}
          <a href={signUpHref} className="font-semibold text-[#3D6B53] hover:text-[#234031]">
            Create an account
          </a>
        </p>
      </form>
    </AuthCard>
  );
}

export function SignUpPage({
  onAuthenticated,
}: {
  onAuthenticated: (user: UserProfile) => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const signInHref = authSwitchHref('/signin');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');

    const normalizedName = name.trim();
    const normalizedEmail = email.trim();
    if (normalizedName.length < 2 || normalizedName.length > 100) {
      setError('Enter a name between 2 and 100 characters.');
      return;
    }
    if (!EMAIL_PATTERN.test(normalizedEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 12) {
      setError('Use a password with at least 12 characters.');
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      setError('Password must be no more than 72 UTF-8 bytes.');
      return;
    }
    if (password !== confirmation) {
      setError('The passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const result = await api.register({
        name: normalizedName,
        email: normalizedEmail,
        password,
      });
      onAuthenticated(result.user);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not create your account.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard
      title="Create your account"
      subtitle="Your kitchen workspace is private to your account."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="signup-name" className="mb-1.5 block text-sm font-semibold text-[#304638]">
            Full name
          </label>
          <div className="relative">
            <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#839287]" aria-hidden="true" />
            <input
              id="signup-name"
              name="name"
              type="text"
              autoComplete="name"
              minLength={2}
              maxLength={100}
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={`${fieldClassName} pl-10`}
              placeholder="Your name"
            />
          </div>
        </div>
        <div>
          <label htmlFor="signup-email" className="mb-1.5 block text-sm font-semibold text-[#304638]">
            Email
          </label>
          <input
            id="signup-email"
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className={fieldClassName}
            placeholder="you@example.com"
          />
        </div>
        <div>
          <label htmlFor="signup-password" className="mb-1.5 block text-sm font-semibold text-[#304638]">
            Password
          </label>
          <input
            id="signup-password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={72}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={fieldClassName}
            placeholder="At least 12 characters"
          />
        </div>
        <div>
          <label htmlFor="signup-confirmation" className="mb-1.5 block text-sm font-semibold text-[#304638]">
            Confirm password
          </label>
          <input
            id="signup-confirmation"
            name="confirmation"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={72}
            required
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            className={fieldClassName}
            placeholder="Re-enter your password"
          />
        </div>
        <p className="flex items-start gap-2 text-xs leading-5 text-[#718176]">
          <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#66866D]" aria-hidden="true" />
          Passwords are securely hashed. Your personal kitchen data is stored separately from other accounts.
        </p>
        <FormError message={error} />
        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-xl bg-[#3D6B53] px-5 py-3.5 text-sm font-semibold text-white transition-all hover:bg-[#2F5642] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? 'Creating account…' : 'Create Account'}
        </button>
        <p className="text-center text-sm text-[#65796A]">
          Already have an account?{' '}
          <a href={signInHref} className="font-semibold text-[#3D6B53] hover:text-[#234031]">
            Sign in
          </a>
        </p>
      </form>
    </AuthCard>
  );
}
