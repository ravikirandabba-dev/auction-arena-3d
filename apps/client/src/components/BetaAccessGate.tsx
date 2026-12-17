import { useState } from 'react';
import { KeyRound, Lock, ShieldCheck, Trophy } from 'lucide-react';
import { getServerBaseUrl, setStoredBetaToken } from '../config/serverUrl';

interface BetaAccessGateProps {
  onVerified: (token: string | null) => void;
}

export function BetaAccessGate({ onVerified }: BetaAccessGateProps) {
  const [accessCode, setAccessCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = accessCode.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`${getServerBaseUrl()}/api/beta/verify`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessCode: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? 'Invalid private beta invite code.');
        return;
      }
      const token = typeof data.token === 'string' ? data.token : null;
      setStoredBetaToken(token);
      onVerified(token);
    } catch {
      setError('Unable to reach auction server. Check your connection and retry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background:
          'radial-gradient(circle at 50% 20%, rgba(245, 158, 11, 0.16), transparent 50%), radial-gradient(circle at 80% 80%, rgba(14, 165, 233, 0.12), transparent 45%), #060913',
        padding: '20px',
      }}
    >
      <div
        className="glass-panel"
        style={{
          width: '100%',
          maxWidth: '440px',
          borderRadius: '20px',
          padding: '28px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              background: 'linear-gradient(135deg, #f59e0b, #b45309)',
              display: 'grid',
              placeItems: 'center',
              color: '#090d16',
            }}
          >
            <Trophy size={22} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800, letterSpacing: '0.03em' }}>
              AUCTION ARENA 3D
            </h1>
            <div style={{ fontSize: '12px', color: '#fbbf24', fontWeight: 700 }}>
              Private Multiplayer Beta Access
            </div>
          </div>
        </div>

        <p style={{ margin: '0 0 18px', fontSize: '13px', color: '#cbd5e1', lineHeight: 1.5 }}>
          This arena instance is restricted to invited beta testers. Enter your private beta passphrase to unlock the 3D auditorium, assets, and room lobby.
        </p>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <KeyRound size={13} color="#fbbf24" />
              Private Beta Invite Passphrase
            </span>
            <input
              type="password"
              autoFocus
              value={accessCode}
              onChange={(e) => setAccessCode(e.target.value)}
              placeholder="Enter beta passphrase"
              style={{
                width: '100%',
                padding: '11px 13px',
                borderRadius: '10px',
                border: '1px solid rgba(255,255,255,0.16)',
                background: 'rgba(15, 23, 42, 0.85)',
                color: '#f8fafc',
                fontSize: '14px',
                boxSizing: 'border-box',
              }}
            />
          </label>

          {error && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '10px',
                background: 'rgba(239, 68, 68, 0.14)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                color: '#fca5a5',
                fontSize: '12px',
              }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !accessCode.trim()}
            className="btn-primary"
            style={{
              padding: '12px 16px',
              borderRadius: '11px',
              fontWeight: 800,
              fontSize: '14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
            }}
          >
            <Lock size={15} />
            {submitting ? 'Verifying Passphrase...' : 'Unlock Beta Arena'}
          </button>
        </form>

        <div
          style={{
            marginTop: '16px',
            paddingTop: '14px',
            borderTop: '1px solid rgba(255,255,255,0.08)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '11px',
            color: '#94a3b8',
          }}
        >
          <ShieldCheck size={14} color="#34d399" />
          <span>Verified sessions use signed HttpOnly cookies and preserve individual room invite codes.</span>
        </div>
      </div>
    </div>
  );
}
