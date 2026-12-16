import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, LogOut, X } from 'lucide-react';
import type { ApiAuthUser } from '../../api/client.ts';

interface AuthModalProps {
  open: boolean;
  authUser: ApiAuthUser | null;
  onLogin: (email: string, password: string) => Promise<ApiAuthUser>;
  onLogout: () => Promise<void>;
  onClose: () => void;
}

export function AuthModal({
  open,
  authUser,
  onLogin,
  onLogout,
  onClose,
}: AuthModalProps) {
  const [email, setEmail] = useState('ananya.sharma@example.in');
  const [password, setPassword] = useState('varam-dev-pass');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onLogin(email, password);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setSubmitting(true);
    try {
      await onLogout();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-testid="auth-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Varam D1 Account Sign In"
        className="w-full max-w-md rounded-2xl border p-6 space-y-4"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-charcoal)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5" style={{ color: 'var(--brand-primary)' }} aria-hidden="true" />
            <h2 className="font-display text-xl font-bold">Live D1 Account Session</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {authUser ? (
          <div className="space-y-4">
            <div
              className="rounded-xl border p-4 text-xs space-y-1"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-soft)' }}
            >
              <div className="font-semibold text-sm">{authUser.fullName}</div>
              <div style={{ color: 'var(--text-muted)' }}>{authUser.email}</div>
              <div className="font-mono text-[11px] uppercase" style={{ color: 'var(--brand-primary)' }}>
                Role: {authUser.role}
              </div>
            </div>
            <button
              type="button"
              data-testid="auth-logout-btn"
              disabled={submitting}
              onClick={handleLogout}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Sign in to mutate Couple or Admin records in Live D1 mode. Quick-fill dev accounts:
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="auth-quickfill-couple"
                onClick={() => {
                  setEmail('ananya.sharma@example.in');
                  setPassword('varam-dev-pass');
                }}
                className="rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-soft)' }}
              >
                Couple (Ananya &amp; Rohan)
              </button>
              <button
                type="button"
                data-testid="auth-quickfill-admin"
                onClick={() => {
                  setEmail('ops@shagunsetu.example.in');
                  setPassword('varam-dev-pass');
                }}
                className="rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-soft)' }}
              >
                Admin Ops
              </button>
            </div>

            <div className="space-y-1">
              <label htmlFor="auth-email-input" className="block text-xs font-semibold">
                Email
              </label>
              <input
                id="auth-email-input"
                data-testid="auth-email-input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--bg-ivory)', borderColor: 'var(--border-strong)' }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="auth-password-input" className="block text-xs font-semibold">
                Password
              </label>
              <input
                id="auth-password-input"
                data-testid="auth-password-input"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--bg-ivory)', borderColor: 'var(--border-strong)' }}
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border p-2.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--status-danger-bg)',
                  borderColor: 'var(--status-danger)',
                  color: 'var(--status-danger)',
                }}
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              data-testid="auth-submit-btn"
              disabled={submitting}
              className="w-full min-h-[44px] rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--brand-primary)', color: 'var(--text-on-primary)' }}
            >
              {submitting ? 'Signing in...' : 'Sign In to Live D1'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
