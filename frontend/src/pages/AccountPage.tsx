import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, Database, LogOut } from 'lucide-react';
import { PasswordInput } from '../components/PasswordInput';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../hooks/useTheme';

const MIN_PASSWORD_LENGTH = 8;

export function AccountPage() {
  const { user, changePassword, logoutEverywhere } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  useTheme();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);

  async function handleChange(e: FormEvent) {
    e.preventDefault();
    if (next.length < MIN_PASSWORD_LENGTH) {
      setError(`The new password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      toast.success('Password changed. Your other devices are logged out.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleLogoutEverywhere() {
    if (!confirm('Log out on every device, including this one?')) return;
    setLeaving(true);
    try {
      await logoutEverywhere();
      navigate('/login', { replace: true });
    } catch (err) {
      toast.error((err as Error).message);
      setLeaving(false);
    }
  }

  return (
    <div className="flex h-full flex-col bg-bg">
      <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border px-5">
        <Link
          to="/dashboard"
          className="flex items-center gap-1 rounded-md px-1.5 py-1 text-text-subtle transition-colors hover:bg-overlay-3 hover:text-text"
          title="Back to projects"
          aria-label="Back to projects"
        >
          <ChevronLeft size={14} />
          <Database size={16} className="text-accent" />
        </Link>
        <h1 className="text-sm font-medium tracking-tight text-text">Account</h1>
      </header>

      <div className="mx-auto w-full max-w-xl flex-1 overflow-y-auto px-4 py-8 sm:px-6">
        <p className="mb-6 truncate text-sm text-text-dim">Logged in as {user?.email}</p>

        <form onSubmit={handleChange} className="rounded-lg border border-border bg-surface p-5">
          <h2 className="text-sm font-medium text-text">Change password</h2>
          <p className="mb-4 mt-1 text-xs text-text-dim">
            You stay logged in here. Your other devices are logged out.
          </p>
          {/* Tells password managers which account the new password belongs to. */}
          <input type="email" autoComplete="username" value={user?.email ?? ''} readOnly hidden />
          <label htmlFor="current-password" className="mb-1 block text-xs text-text-dim">
            Current password
          </label>
          <PasswordInput id="current-password" value={current} onChange={setCurrent} autoComplete="current-password" />
          <label htmlFor="new-password" className="mb-1 mt-4 block text-xs text-text-dim">
            New password
          </label>
          <PasswordInput
            id="new-password"
            value={next}
            onChange={setNext}
            placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
            autoComplete="new-password"
          />
          {error && (
            <p role="alert" className="mt-3 text-xs text-danger">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={saving}
            className="mt-4 rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-fg transition hover:brightness-110 disabled:opacity-50"
          >
            {saving ? 'Changing password…' : 'Change password'}
          </button>
        </form>

        <section className="mt-4 rounded-lg border border-border bg-surface p-5">
          <h2 className="text-sm font-medium text-text">Log out everywhere</h2>
          <p className="mb-4 mt-1 text-xs text-text-dim">
            Ends every login to this account, including this one. AI tools connected to your projects keep their access;
            remove that in each project's settings.
          </p>
          <button
            onClick={() => void handleLogoutEverywhere()}
            disabled={leaving}
            className="flex items-center gap-1.5 rounded-md border border-danger/40 px-3 py-2 text-xs text-danger transition hover:bg-danger/10 disabled:opacity-50"
          >
            <LogOut size={14} /> {leaving ? 'Logging out…' : 'Log out everywhere'}
          </button>
        </section>
      </div>
    </div>
  );
}
