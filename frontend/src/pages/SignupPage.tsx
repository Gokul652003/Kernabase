import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Database, Loader2 } from 'lucide-react';
import { PasswordInput } from '../components/PasswordInput';
import { useAuth } from '../context/AuthContext';
import { useSignupEnabled } from '../hooks/useSignupEnabled';
import { ApiError } from '../lib/api';

export function SignupPage() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const signupEnabled = useSignupEnabled();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await signup(email, password);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex h-full items-center justify-center bg-bg px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center justify-center gap-2">
          <Database size={20} className="text-accent" />
          <span className="text-lg font-medium tracking-tight text-text">Kernabase</span>
        </div>

        <div className="rounded-lg border border-border bg-surface p-6 shadow-sm">
          <h1 className="mb-1 text-base font-medium text-text">Create an account</h1>
          <p className={`text-xs text-text-subtle ${signupEnabled ? 'mb-5' : ''}`}>
            {signupEnabled
              ? 'Start managing your Postgres projects.'
              : 'New accounts are turned off on this server. Ask whoever runs it for access.'}
          </p>

          {signupEnabled && (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div>
                <label htmlFor="email" className="mb-1 block text-xs text-text-dim">Email</label>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-md border border-border-strong bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent"
                />
              </div>
              <div>
                <label htmlFor="password" className="mb-1 block text-xs text-text-dim">Password</label>
                <PasswordInput
                  id="password"
                  value={password}
                  onChange={setPassword}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                />
              </div>

              {error && <p role="alert" className="text-xs text-danger">{error}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="mt-1 flex items-center justify-center gap-1.5 rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-fg shadow-sm transition hover:brightness-110 disabled:opacity-50"
              >
                {submitting && <Loader2 size={14} className="animate-spin" />}
                {submitting ? 'Creating account…' : 'Create account'}
              </button>
            </form>
          )}
        </div>

        <p className="mt-4 text-center text-xs text-text-subtle">
          Already have an account?{' '}
          <Link to="/login" className="text-accent hover:brightness-110">
            Log in
          </Link>
        </p>
      </div>
    </div>
  );
}
