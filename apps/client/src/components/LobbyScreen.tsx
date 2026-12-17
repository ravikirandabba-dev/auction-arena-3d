import { useMemo, useState } from 'react';
import {
  ALL_AUCTION_SETS,
  AUCTION_SET_LABELS,
  CUSTOM_FANTASY_RULES_DISCLAIMER,
  FRANCHISES,
  REAL_IPL_PLAYERS,
  assessAuctionPoolSufficiency,
  getPlayersForAuctionMode,
  type AllocationMode,
  type AuctionMode,
  type AuctionSetCategory,
  type CreateRoomPayload,
  type JoinRoomPayload,
} from '@auction-arena/shared';
import { BookOpen, Eye, Gift, ShieldCheck, Trophy, Users } from 'lucide-react';
import { PlayerDirectoryDrawer } from './PlayerDirectoryDrawer';
import { FranchiseBadge } from './FranchiseBadge';
import { soundController } from '../audio/soundEffects';

interface LobbyScreenProps {
  connected: boolean;
  errorToast: string | null;
  onCreateRoom: (payload: CreateRoomPayload) => Promise<boolean>;
  onJoinRoom: (payload: JoinRoomPayload) => Promise<boolean>;
}

export function LobbyScreen({
  connected,
  errorToast,
  onCreateRoom,
  onJoinRoom,
}: LobbyScreenProps) {
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [displayName, setDisplayName] = useState('');
  const [roomName, setRoomName] = useState('Premier Mega Auction');
  const [inviteCode, setInviteCode] = useState('');
  const [preferredSlot, setPreferredSlot] = useState<number>(0);
  const [allocationMode, setAllocationMode] = useState<AllocationMode>('random_draw');
  const [enableAiFill, setEnableAiFill] = useState(true);
  const [auctionMode, setAuctionMode] = useState<AuctionMode>('quick');
  const [selectedSets, setSelectedSets] = useState<AuctionSetCategory[]>([...ALL_AUCTION_SETS]);
  const [finalizationTimerMs, setFinalizationTimerMs] = useState<number>(120000);
  const [asSpectator, setAsSpectator] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showDirectory, setShowDirectory] = useState(false);

  const poolAssessment = useMemo(() => {
    const pool = getPlayersForAuctionMode(auctionMode, selectedSets);
    return assessAuctionPoolSufficiency(pool);
  }, [auctionMode, selectedSets]);

  const toggleSet = (s: AuctionSetCategory) => {
    setSelectedSets((prev) =>
      prev.includes(s) ? (prev.length > 1 ? prev.filter((x) => x !== s) : prev) : [...prev, s]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || submitting) return;
    setSubmitting(true);
    soundController.unlockAudio();
    try {
      if (mode === 'create') {
        await onCreateRoom({
          roomName: roomName.trim() || 'Premier Mega Auction',
          displayName: displayName.trim(),
          allocationMode,
          preferredSlot: allocationMode === 'manual_select' ? preferredSlot : undefined,
          enableBasicAiFill: enableAiFill,
          auctionMode,
          selectedSets,
          finalizationTimerMs,
        });
      } else {
        await onJoinRoom({
          inviteCode: inviteCode.trim().toUpperCase(),
          displayName: displayName.trim(),
          asSpectator,
        });
      }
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
          'radial-gradient(circle at 50% 15%, rgba(245, 158, 11, 0.16), transparent 48%), radial-gradient(circle at 80% 80%, rgba(14, 165, 233, 0.14), transparent 45%), #060913',
        padding: '20px',
        overflowY: 'auto',
      }}
    >
      <div
        className="glass-panel"
        style={{
          width: '100%',
          maxWidth: '580px',
          borderRadius: '20px',
          padding: '26px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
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
              <Trophy size={24} />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: '21px', fontWeight: 800, letterSpacing: '0.03em' }}>
                AUCTION ARENA 3D
              </h1>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                {REAL_IPL_PLAYERS.length} Real IPL Players (2016–2026) • ₹130 Cr Purse
              </div>
            </div>
          </div>

          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              padding: '4px 10px',
              borderRadius: '999px',
              background: connected ? 'rgba(16, 185, 129, 0.16)' : 'rgba(239, 68, 68, 0.16)',
              color: connected ? '#34d399' : '#f87171',
              border: `1px solid ${connected ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
            }}
          >
            {connected ? 'SERVER ONLINE' : 'CONNECTING...'}
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '8px',
            background: 'rgba(255, 255, 255, 0.04)',
            padding: '5px',
            borderRadius: '12px',
            marginBottom: '16px',
          }}
        >
          <button
            type="button"
            onClick={() => setMode('create')}
            style={{
              padding: '9px',
              borderRadius: '9px',
              border: 'none',
              cursor: 'pointer',
              fontWeight: 700,
              background: mode === 'create' ? 'var(--gold)' : 'transparent',
              color: mode === 'create' ? '#090d16' : 'var(--text-muted)',
            }}
          >
            Create Private Room
          </button>
          <button
            type="button"
            onClick={() => setMode('join')}
            style={{
              padding: '9px',
              borderRadius: '9px',
              border: 'none',
              cursor: 'pointer',
              fontWeight: 700,
              background: mode === 'join' ? 'var(--gold)' : 'transparent',
              color: mode === 'join' ? '#090d16' : 'var(--text-muted)',
            }}
          >
            Join With Code
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: mode === 'create' ? '1fr 1fr' : '1fr', gap: '10px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)', marginBottom: '5px' }}>
                Your Manager Name
              </label>
              <input
                type="text"
                required
                maxLength={40}
                placeholder="e.g. Vikram"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                style={inputStyle}
              />
            </div>

            {mode === 'create' && (
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)', marginBottom: '5px' }}>
                  Auction Room Name
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  style={inputStyle}
                />
              </div>
            )}
          </div>

          {mode === 'create' ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)', marginBottom: '5px' }}>
                    Franchise Allocation Mode
                  </label>
                  <select
                    aria-label="Franchise Allocation Mode"
                    value={allocationMode}
                    onChange={(e) => setAllocationMode(e.target.value as AllocationMode)}
                    style={inputStyle}
                  >
                    <option value="random_draw">Random Franchise Draw (Mystery Box)</option>
                    <option value="manual_select">Manual Franchise Selection</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)', marginBottom: '5px' }}>
                    Auction Mode
                  </label>
                  <select
                    value={auctionMode}
                    onChange={(e) => setAuctionMode(e.target.value as AuctionMode)}
                    style={inputStyle}
                  >
                    <option value="quick">Quick Official (224 Curated Players • 18–25 Squads)</option>
                    <option value="full_historical">Full Historical (All {REAL_IPL_PLAYERS.length} Players)</option>
                    <option value="prime_legends">Prime Legends (230 Veterans • Peak Rating)</option>
                  </select>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr auto',
                  gap: '10px',
                  alignItems: 'center',
                  padding: '8px 11px',
                  borderRadius: '10px',
                  background: poolAssessment.isOfficialRulePool
                    ? 'rgba(16, 185, 129, 0.08)'
                    : 'rgba(245, 158, 11, 0.12)',
                  border: poolAssessment.isOfficialRulePool
                    ? '1px solid rgba(16, 185, 129, 0.28)'
                    : '1px solid rgba(245, 158, 11, 0.45)',
                  fontSize: '11px',
                  color: poolAssessment.isOfficialRulePool ? '#6ee7b7' : '#fcd34d',
                }}
              >
                <div>
                  {poolAssessment.isOfficialRulePool
                    ? `Official-Rule Pool Verified: ${poolAssessment.totalPlayers} players (${poolAssessment.domesticPlayers} domestic Indian) support 10×18 legal squads.`
                    : poolAssessment.warningMessage}
                </div>
                <select
                  aria-label="Playing XI Selection Timer"
                  value={finalizationTimerMs}
                  onChange={(e) => setFinalizationTimerMs(Number(e.target.value))}
                  style={{
                    background: 'rgba(15, 23, 42, 0.92)',
                    color: '#e2e8f0',
                    border: '1px solid rgba(255,255,255,0.16)',
                    borderRadius: '7px',
                    padding: '4px 7px',
                    fontSize: '11px',
                    fontWeight: 700,
                  }}
                  title="Squad Finalization / Playing XI Timer"
                >
                  <option value={60000}>XI Timer: 60s</option>
                  <option value={120000}>XI Timer: 120s</option>
                  <option value={180000}>XI Timer: 180s</option>
                </select>
              </div>

              {allocationMode === 'random_draw' ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '9px 12px',
                    borderRadius: '10px',
                    background: 'rgba(245, 158, 11, 0.09)',
                    border: '1px solid rgba(245, 158, 11, 0.3)',
                    fontSize: '12px',
                    color: '#fde68a',
                  }}
                >
                  <Gift size={16} color="#fbbf24" />
                  <span>
                    10 Sealed Mystery Boxes • Every manager draws a unique IPL franchise on stage with ₹130 Cr purse before bidding begins.
                  </span>
                </div>
              ) : (
                <>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)', marginBottom: '5px' }}>
                      Franchise Seat ({FRANCHISES[preferredSlot]?.code})
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {FRANCHISES[preferredSlot] && (
                        <FranchiseBadge config={FRANCHISES[preferredSlot]!} size={34} rounded={9} />
                      )}
                      <select
                        aria-label="Franchise Seat"
                        value={preferredSlot}
                        onChange={(e) => setPreferredSlot(Number(e.target.value))}
                        style={inputStyle}
                      >
                        {FRANCHISES.map((f) => (
                          <option key={f.slotIndex} value={f.slotIndex}>
                            [{f.code}] {f.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {FRANCHISES.map((f) => {
                      const selected = preferredSlot === f.slotIndex;
                      return (
                        <button
                          key={f.slotIndex}
                          type="button"
                          onClick={() => setPreferredSlot(f.slotIndex)}
                          title={f.name}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '4px 8px',
                            borderRadius: '8px',
                            border: selected ? '1.5px solid #fbbf24' : '1px solid rgba(255,255,255,0.12)',
                            background: selected ? 'rgba(245, 158, 11, 0.16)' : 'rgba(255,255,255,0.03)',
                            color: '#e2e8f0',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          <FranchiseBadge config={f} size={18} rounded={5} />
                          <span>{f.code}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              <div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '6px' }}>
                  Auction Player Sets ({selectedSets.length} active)
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {ALL_AUCTION_SETS.map((s) => {
                    const active = selectedSets.includes(s);
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => toggleSet(s)}
                        style={{
                          border: active ? '1px solid #fbbf24' : '1px solid rgba(255,255,255,0.12)',
                          borderRadius: '999px',
                          padding: '4px 10px',
                          fontSize: '11px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          background: active ? 'rgba(245, 158, 11, 0.2)' : 'rgba(255,255,255,0.03)',
                          color: active ? '#fbbf24' : '#94a3b8',
                        }}
                      >
                        {AUCTION_SET_LABELS[s]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  fontSize: '12px',
                  color: '#cbd5e1',
                  cursor: 'pointer',
                  padding: '7px 10px',
                  borderRadius: '10px',
                  background: 'rgba(255,255,255,0.03)',
                }}
              >
                <input
                  type="checkbox"
                  checked={enableAiFill}
                  onChange={(e) => setEnableAiFill(e.target.checked)}
                />
                <Users size={15} color="#fbbf24" />
                <span>Fill unoccupied franchises with Intelligent AI bidders</span>
              </label>
            </>
          ) : (
            <>
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)', marginBottom: '5px' }}>
                  Room Invitation Code
                </label>
                <input
                  type="text"
                  required
                  maxLength={12}
                  placeholder="e.g. X7K9M2"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  style={{
                    ...inputStyle,
                    color: '#fbbf24',
                    fontSize: '16px',
                    fontWeight: 800,
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase',
                  }}
                />
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  fontSize: '12px',
                  color: '#cbd5e1',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={asSpectator}
                  onChange={(e) => setAsSpectator(e.target.checked)}
                />
                <Eye size={15} color="#38bdf8" />
                <span>Join as Spectator (view-only broadcast mode)</span>
              </label>
            </>
          )}

          {errorToast && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: '10px',
                background: 'rgba(239, 68, 68, 0.16)',
                border: '1px solid rgba(239, 68, 68, 0.45)',
                color: '#fca5a5',
                fontSize: '12px',
              }}
            >
              {errorToast}
            </div>
          )}

          <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setShowDirectory(true)}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}
            >
              <BookOpen size={15} />
              <span>Scouting Directory</span>
            </button>

            <button
              type="submit"
              className="btn-primary"
              disabled={!connected || submitting}
              style={{ flex: 1, fontSize: '14px', padding: '12px' }}
            >
              {submitting ? 'Entering Arena...' : mode === 'create' ? 'Enter Arena as Host' : 'Join Arena'}
            </button>
          </div>
        </form>

        <div
          style={{
            marginTop: '14px',
            paddingTop: '12px',
            borderTop: '1px solid rgba(255,255,255,0.08)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '11px',
            color: 'var(--text-muted)',
          }}
        >
          <ShieldCheck size={14} color="#10b981" />
          <span>
            {CUSTOM_FANTASY_RULES_DISCLAIMER}
          </span>
        </div>
      </div>

      {showDirectory && (
        <PlayerDirectoryDrawer watchlist={new Set()} onClose={() => setShowDirectory(false)} />
      )}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: '10px',
  border: '1px solid rgba(255,255,255,0.14)',
  background: 'rgba(15, 23, 42, 0.92)',
  color: '#fff',
  fontSize: '13px',
};
