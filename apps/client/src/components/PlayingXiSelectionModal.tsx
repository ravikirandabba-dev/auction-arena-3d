import { useEffect, useMemo, useState } from 'react';
import {
  REAL_IPL_PLAYERS_BY_ID,
  formatInrLakhs,
  getLineupScoringRating,
  getScoringRatingMode,
  isPlayerConsideredOverseas,
  selectOptimalPlayingXi,
  validateFinalLineup,
  type FranchiseState,
  type LineupSelectionInput,
  type PlayerProfile,
  type RoomSnapshot,
} from '@auction-arena/shared';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Lock,
  Sparkles,
  TriangleAlert,
  Users,
  Zap,
} from 'lucide-react';
import { FranchiseBadge } from './FranchiseBadge';

interface PlayingXiSelectionModalProps {
  snapshot: RoomSnapshot;
  myFranchise: FranchiseState | null;
  isHost: boolean;
  serverOffsetMs: number;
  onUpdateLineup: (slotIndex: number, lineup: LineupSelectionInput) => void;
  onLockLineup: (slotIndex: number, lineup: LineupSelectionInput) => Promise<boolean>;
  onFinalizeAll: () => void;
}

export function PlayingXiSelectionModal({
  snapshot,
  myFranchise,
  isHost,
  serverOffsetMs,
  onUpdateLineup,
  onLockLineup,
  onFinalizeAll,
}: PlayingXiSelectionModalProps) {
  const [minimized, setMinimized] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [locking, setLocking] = useState(false);

  const ratingMode = getScoringRatingMode(snapshot.settings.auctionMode);
  const mySlot = myFranchise?.slotIndex ?? null;
  const serverLineup = mySlot !== null ? snapshot.lineups[mySlot] : undefined;

  const resolvePlayer = useMemo(() => {
    return (pid: string): PlayerProfile | undefined =>
      snapshot.playerCatalog[pid] ?? REAL_IPL_PLAYERS_BY_ID.get(pid);
  }, [snapshot.playerCatalog]);

  const myRoster = useMemo(() => {
    if (!myFranchise) return [];
    return myFranchise.rosterPlayerIds
      .map((pid) => resolvePlayer(pid))
      .filter((p): p is PlayerProfile => Boolean(p))
      .sort(
        (a, b) =>
          getLineupScoringRating(b, snapshot.settings.auctionMode) -
          getLineupScoringRating(a, snapshot.settings.auctionMode)
      );
  }, [myFranchise, resolvePlayer, snapshot.settings.auctionMode]);

  const [draft, setDraft] = useState<LineupSelectionInput>(() => {
    if (serverLineup) {
      return {
        startingXiIds: [...serverLineup.startingXiIds],
        substituteIds: [...serverLineup.substituteIds],
        impactPlayerId: serverLineup.impactPlayerId,
        captainId: serverLineup.captainId,
        wicketkeeperId: serverLineup.wicketkeeperId,
      };
    }
    return selectOptimalPlayingXi(myRoster, snapshot.settings.auctionMode);
  });

  // Sync draft cleanly on initial mount or server lock changes
  useEffect(() => {
    if (!serverLineup) return;
    if (serverLineup.isLocked) {
      setDraft({
        startingXiIds: [...serverLineup.startingXiIds],
        substituteIds: [...serverLineup.substituteIds],
        impactPlayerId: serverLineup.impactPlayerId,
        captainId: serverLineup.captainId,
        wicketkeeperId: serverLineup.wicketkeeperId,
      });
    }
  }, [serverLineup]);

  // Countdown timer
  useEffect(() => {
    const endsAt = snapshot.finalizationEndsAtMs;
    if (!endsAt) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const serverNow = Date.now() + serverOffsetMs;
      setSecondsLeft(Math.max(0, Math.ceil((endsAt - serverNow) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [snapshot.finalizationEndsAtMs, serverOffsetMs]);

  const isLocked = Boolean(serverLineup?.isLocked);

  const validation = useMemo(() => {
    if (!myFranchise) return null;
    return validateFinalLineup(myFranchise, resolvePlayer, draft, snapshot.settings);
  }, [myFranchise, resolvePlayer, draft, snapshot.settings]);

  const xiMeanPreview = useMemo(() => {
    const xi = draft.startingXiIds
      .map((id) => resolvePlayer(id))
      .filter((p): p is PlayerProfile => Boolean(p));
    if (xi.length === 0) return 0;
    const sum = xi.reduce((acc, p) => acc + getLineupScoringRating(p, snapshot.settings.auctionMode), 0);
    return Number((sum / xi.length).toFixed(2));
  }, [draft.startingXiIds, resolvePlayer, snapshot.settings.auctionMode]);

  const commitDraft = (next: LineupSelectionInput) => {
    if (isLocked || mySlot === null) return;
    setDraft(next);
    onUpdateLineup(mySlot, next);
  };

  const toggleXiPlayer = (pid: string) => {
    if (isLocked) return;
    const inXi = draft.startingXiIds.includes(pid);
    if (inXi) {
      const nextXi = draft.startingXiIds.filter((id) => id !== pid);
      commitDraft({
        ...draft,
        startingXiIds: nextXi,
        captainId: draft.captainId === pid ? (nextXi[0] ?? null) : draft.captainId,
        wicketkeeperId: draft.wicketkeeperId === pid ? null : draft.wicketkeeperId,
      });
      return;
    }
    if (draft.startingXiIds.length >= 11) return;
    const p = resolvePlayer(pid);
    if (p && isPlayerConsideredOverseas(p)) {
      const curOs = draft.startingXiIds
        .map((id) => resolvePlayer(id))
        .filter((x): x is PlayerProfile => Boolean(x))
        .filter((x) => isPlayerConsideredOverseas(x)).length;
      if (curOs >= 4) return;
    }
    const nextXi = [...draft.startingXiIds, pid];
    commitDraft({
      ...draft,
      startingXiIds: nextXi,
      substituteIds: draft.substituteIds.filter((id) => id !== pid),
      impactPlayerId: draft.impactPlayerId === pid ? null : draft.impactPlayerId,
      captainId: draft.captainId ?? pid,
      wicketkeeperId:
        draft.wicketkeeperId ?? (p?.role === 'WK' ? pid : null),
    });
  };

  const toggleSubstitute = (pid: string) => {
    if (isLocked || draft.startingXiIds.includes(pid)) return;
    const inSubs = draft.substituteIds.includes(pid);
    if (inSubs) {
      commitDraft({
        ...draft,
        substituteIds: draft.substituteIds.filter((id) => id !== pid),
        impactPlayerId: draft.impactPlayerId === pid ? null : draft.impactPlayerId,
      });
      return;
    }
    if (draft.substituteIds.length >= 5) return;
    commitDraft({
      ...draft,
      substituteIds: [...draft.substituteIds, pid],
    });
  };

  const selectImpactPlayer = (pid: string) => {
    if (isLocked || draft.startingXiIds.includes(pid)) return;
    const nextSubs = draft.substituteIds.includes(pid)
      ? draft.substituteIds
      : draft.substituteIds.length < 5
        ? [...draft.substituteIds, pid]
        : draft.substituteIds;
    commitDraft({
      ...draft,
      substituteIds: nextSubs,
      impactPlayerId: draft.impactPlayerId === pid ? null : pid,
    });
  };

  const moveXiOrder = (fromIdx: number, toIdx: number) => {
    if (isLocked || toIdx < 0 || toIdx >= draft.startingXiIds.length || fromIdx === toIdx) return;
    const nextXi = [...draft.startingXiIds];
    const [moved] = nextXi.splice(fromIdx, 1);
    if (!moved) return;
    nextXi.splice(toIdx, 0, moved);
    commitDraft({ ...draft, startingXiIds: nextXi });
  };

  const handleAutoBestXi = () => {
    if (isLocked) return;
    const optimal = selectOptimalPlayingXi(myRoster, snapshot.settings.auctionMode);
    commitDraft(optimal);
  };

  const handleLock = async () => {
    if (mySlot === null || isLocked || locking) return;
    setLocking(true);
    try {
      await onLockLineup(mySlot, draft);
    } finally {
      setLocking(false);
    }
  };

  if (minimized) {
    return (
      <div
        style={{
          position: 'fixed',
          top: '114px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 55,
          pointerEvents: 'auto',
        }}
      >
        <button
          type="button"
          className="btn-primary"
          onClick={() => setMinimized(false)}
          style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '9px 16px' }}
        >
          <Users size={15} />
          <span>Open Playing XI Selection ({secondsLeft}s)</span>
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 55,
        background: 'rgba(4, 8, 17, 0.82)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        pointerEvents: 'auto',
      }}
    >
      <div
        className="glass-panel"
        style={{
          width: '100%',
          maxWidth: '1260px',
          height: 'min(91vh, 840px)',
          borderRadius: '18px',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Top Header */}
        <div
          style={{
            padding: '12px 18px',
            borderBottom: '1px solid rgba(255,255,255,0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={{ fontSize: '16px', fontWeight: 900, color: '#fbbf24' }}>
              SQUAD FINALIZATION &amp; PLAYING XI SELECTION ({ratingMode === 'prime' ? 'PRIME RATING MODE' : 'CAREER RATING MODE'})
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              2026 IPL XI Rules: Exact 11 Starters • Max 4 Overseas • Min 7 Indian • 1 Captain • 1 Wicketkeeper • Up to 5 Subs &amp; Legal Impact Player
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 11px',
                borderRadius: '999px',
                background: secondsLeft <= 15 ? 'rgba(239, 68, 68, 0.2)' : 'rgba(56, 189, 248, 0.16)',
                color: secondsLeft <= 15 ? '#fca5a5' : '#38bdf8',
                fontWeight: 800,
                fontSize: '12px',
              }}
            >
              <Clock size={14} />
              <span>Auto-Lock in {secondsLeft}s</span>
            </div>

            {isHost && (
              <button
                type="button"
                className="btn-primary"
                onClick={onFinalizeAll}
                style={{ padding: '7px 12px', fontSize: '12px' }}
              >
                Finalize All &amp; Crown Champion
              </button>
            )}

            <button
              type="button"
              className="btn-secondary"
              onClick={() => setMinimized(true)}
              style={{ padding: '7px 10px', fontSize: '11px' }}
            >
              View 3D Hall
            </button>
          </div>
        </div>

        {/* 10-Franchise Lock Waiting Status Strip */}
        <div
          style={{
            padding: '8px 18px',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            display: 'flex',
            gap: '8px',
            overflowX: 'auto',
            background: 'rgba(15, 23, 42, 0.55)',
          }}
        >
          {snapshot.franchises.map((f) => {
            const st = snapshot.lineups[f.slotIndex];
            const locked = Boolean(st?.isLocked);
            const isMine = f.slotIndex === mySlot;
            return (
              <div
                key={f.slotIndex}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 9px',
                  borderRadius: '9px',
                  border: isMine
                    ? '1.5px solid #fbbf24'
                    : `1px solid ${locked ? 'rgba(16,185,129,0.4)' : 'rgba(255,255,255,0.1)'}`,
                  background: locked ? 'rgba(16, 185, 129, 0.12)' : 'rgba(255,255,255,0.03)',
                  fontSize: '11px',
                  flexShrink: 0,
                }}
              >
                <FranchiseBadge config={f.config} size={18} rounded={4} />
                <span style={{ fontWeight: 800 }}>{f.config.code}</span>
                <span style={{ color: locked ? '#34d399' : '#fcd34d', fontSize: '10px', fontWeight: 700 }}>
                  {locked ? (st?.autoSelected ? 'Auto-Locked' : 'Locked ✓') : 'Selecting…'}
                </span>
              </div>
            );
          })}
        </div>

        {/* Main Workspace */}
        {myFranchise ? (
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: 'grid',
              gridTemplateColumns: 'minmax(320px, 1.05fr) minmax(360px, 1.15fr)',
              overflow: 'hidden',
            }}
          >
            {/* Left: Purchased Squad Pool */}
            <div
              style={{
                borderRight: '1px solid rgba(255,255,255,0.09)',
                display: 'flex',
                flexDirection: 'column',
                minHeight: 0,
              }}
            >
              <div
                style={{
                  padding: '10px 14px',
                  borderBottom: '1px solid rgba(255,255,255,0.08)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FranchiseBadge config={myFranchise.config} size={24} rounded={6} />
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 800 }}>
                      {myFranchise.config.name} Squad ({myRoster.length}/{snapshot.settings.maxSquadSize})
                    </div>
                    <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                      Overseas: {myFranchise.overseasCount}/{snapshot.settings.maxOverseas} • Min Squad Rule:{' '}
                      {myRoster.length >= snapshot.settings.minSquadSize ? (
                        <span style={{ color: '#34d399' }}>Eligible (18+)</span>
                      ) : (
                        <span style={{ color: '#f87171' }}>
                          Incomplete ({myRoster.length}/{snapshot.settings.minSquadSize} — Ineligible for Official Ranking)
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: '7px' }}>
                {myRoster.length === 0 && (
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '20px', textAlign: 'center' }}>
                    No players purchased by this franchise.
                  </div>
                )}
                {myRoster.map((p) => {
                  const inXi = draft.startingXiIds.includes(p.id);
                  const inSub = draft.substituteIds.includes(p.id);
                  const isImpact = draft.impactPlayerId === p.id;
                  const overseas = isPlayerConsideredOverseas(p);
                  const priceLakhs = myFranchise.purchasePricesByPlayerId[p.id] ?? p.basePriceLakhs;
                  const score = getLineupScoringRating(p, snapshot.settings.auctionMode);
                  const impactDisabled =
                    isLocked ||
                    inXi ||
                    (overseas && validation !== null && !validation.overseasImpactAllowed);

                  return (
                    <div
                      key={p.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '8px 10px',
                        borderRadius: '10px',
                        background: inXi
                          ? 'rgba(16, 185, 129, 0.12)'
                          : inSub
                            ? 'rgba(56, 189, 248, 0.1)'
                            : 'rgba(255,255,255,0.03)',
                        border: inXi
                          ? '1px solid rgba(16, 185, 129, 0.45)'
                          : '1px solid rgba(255,255,255,0.08)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 800, fontSize: '12px' }}>{p.fullName}</span>
                          <span
                            style={{
                              fontSize: '9px',
                              fontWeight: 800,
                              padding: '1px 5px',
                              borderRadius: '4px',
                              background: '#f59e0b',
                              color: '#090d16',
                            }}
                          >
                            {p.role}
                          </span>
                          <span
                            style={{
                              fontSize: '9px',
                              fontWeight: 700,
                              color: overseas ? '#fb7185' : '#34d399',
                            }}
                          >
                            {p.nationality === 'Unknown' ? 'Unknown (OS Rule)' : p.nationality}
                          </span>
                          {p.rating.isManualRatingOverride && (
                            <span style={{ fontSize: '9px', color: '#38bdf8', fontWeight: 700 }}>
                              Override
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                          {ratingMode === 'prime' ? 'Prime' : 'Career'} Rating:{' '}
                          <strong style={{ color: '#fbbf24' }}>{score}</strong> (OVR {p.rating.overallRating}) • Bought:{' '}
                          {formatInrLakhs(priceLakhs)}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => toggleXiPlayer(p.id)}
                          style={{
                            border: 'none',
                            borderRadius: '6px',
                            padding: '4px 8px',
                            fontSize: '10px',
                            fontWeight: 800,
                            cursor: isLocked ? 'default' : 'pointer',
                            background: inXi ? '#10b981' : 'rgba(255,255,255,0.1)',
                            color: inXi ? '#04120c' : '#e2e8f0',
                          }}
                        >
                          {inXi ? 'In XI ✓' : '+ XI'}
                        </button>
                        <button
                          type="button"
                          disabled={isLocked || inXi}
                          onClick={() => toggleSubstitute(p.id)}
                          style={{
                            border: 'none',
                            borderRadius: '6px',
                            padding: '4px 7px',
                            fontSize: '10px',
                            fontWeight: 700,
                            cursor: isLocked || inXi ? 'default' : 'pointer',
                            opacity: inXi ? 0.35 : 1,
                            background: inSub ? '#38bdf8' : 'rgba(255,255,255,0.08)',
                            color: inSub ? '#08121e' : '#cbd5e1',
                          }}
                        >
                          Sub
                        </button>
                        <button
                          type="button"
                          disabled={impactDisabled}
                          onClick={() => selectImpactPlayer(p.id)}
                          title={
                            overseas && validation && !validation.overseasImpactAllowed
                              ? 'Overseas Impact disabled: 4 overseas already in Starting XI'
                              : 'Designate Impact Player candidate'
                          }
                          style={{
                            border: 'none',
                            borderRadius: '6px',
                            padding: '4px 7px',
                            fontSize: '10px',
                            fontWeight: 800,
                            cursor: impactDisabled ? 'not-allowed' : 'pointer',
                            opacity: impactDisabled && !isImpact ? 0.38 : 1,
                            background: isImpact ? '#a855f7' : 'rgba(255,255,255,0.08)',
                            color: isImpact ? '#fff' : '#cbd5e1',
                          }}
                        >
                          IMP
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right: Starting XI Batting Order, Substitutes, Impact & Lock Controls */}
            <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, padding: '12px 16px', gap: '10px', overflowY: 'auto' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 800, color: '#e2e8f0' }}>
                    Playing XI Order ({draft.startingXiIds.length}/11) • Projected XI Rating:{' '}
                    <span style={{ color: '#fbbf24' }}>{xiMeanPreview}/100</span>
                  </div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                    Drag rows (or use arrows) to set batting order • Overseas XI: {validation?.overseasXiCount ?? 0}/4 • Indian XI: {validation?.indianXiCount ?? 0}/7+
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isLocked}
                  onClick={handleAutoBestXi}
                  className="btn-secondary"
                  style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', padding: '6px 10px', color: '#fbbf24', borderColor: 'rgba(251, 191, 36, 0.4)' }}
                >
                  <Sparkles size={13} />
                  <span>Auto Select Best XI</span>
                </button>
              </div>

              {/* Batting Order XI List */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                {draft.startingXiIds.map((pid, idx) => {
                  const p = resolvePlayer(pid);
                  if (!p) return null;
                  const score = getLineupScoringRating(p, snapshot.settings.auctionMode);
                  const isCap = draft.captainId === pid;
                  const isWk = draft.wicketkeeperId === pid;
                  return (
                    <div
                      key={pid}
                      draggable={!isLocked}
                      onDragStart={() => setDragIndex(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIndex !== null) {
                          moveXiOrder(dragIndex, idx);
                          setDragIndex(null);
                        }
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '6px 9px',
                        borderRadius: '8px',
                        background: 'rgba(15, 23, 42, 0.72)',
                        border: '1px solid rgba(255,255,255,0.1)',
                        cursor: isLocked ? 'default' : 'grab',
                        fontSize: '11.5px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                        <span style={{ color: '#94a3b8', fontWeight: 800, width: '18px' }}>#{idx + 1}</span>
                        <span style={{ fontWeight: 700 }}>{p.fullName}</span>
                        <span style={{ fontSize: '10px', color: '#fbbf24', fontWeight: 800 }}>
                          {p.role} • {score}
                        </span>
                        {isPlayerConsideredOverseas(p) && (
                          <span style={{ fontSize: '9px', color: '#fb7185', fontWeight: 800 }}>OS</span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => commitDraft({ ...draft, captainId: pid })}
                          style={{
                            border: 'none',
                            borderRadius: '5px',
                            padding: '2px 6px',
                            fontSize: '10px',
                            fontWeight: 800,
                            cursor: isLocked ? 'default' : 'pointer',
                            background: isCap ? '#fbbf24' : 'rgba(255,255,255,0.08)',
                            color: isCap ? '#090d16' : '#cbd5e1',
                          }}
                          title="Set Captain"
                        >
                          C
                        </button>
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => commitDraft({ ...draft, wicketkeeperId: pid })}
                          style={{
                            border: 'none',
                            borderRadius: '5px',
                            padding: '2px 6px',
                            fontSize: '10px',
                            fontWeight: 800,
                            cursor: isLocked ? 'default' : 'pointer',
                            background: isWk ? '#38bdf8' : 'rgba(255,255,255,0.08)',
                            color: isWk ? '#08121e' : '#cbd5e1',
                          }}
                          title="Set Designated Wicketkeeper"
                        >
                          WK
                        </button>
                        <button
                          type="button"
                          disabled={isLocked || idx === 0}
                          onClick={() => moveXiOrder(idx, idx - 1)}
                          style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '2px' }}
                          title="Move up batting order"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          disabled={isLocked || idx === draft.startingXiIds.length - 1}
                          onClick={() => moveXiOrder(idx, idx + 1)}
                          style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '2px' }}
                          title="Move down batting order"
                        >
                          <ArrowDown size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Bench Substitutes & Impact Player Summary */}
              <div
                style={{
                  padding: '9px 11px',
                  borderRadius: '10px',
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid rgba(255,255,255,0.09)',
                  fontSize: '11px',
                }}
              >
                <div style={{ fontWeight: 800, color: '#38bdf8', marginBottom: '4px' }}>
                  BENCH SUBSTITUTES ({draft.substituteIds.length}/5) &amp; IMPACT PLAYER (EXCLUDED FROM XI RATING)
                </div>
                <div style={{ color: '#cbd5e1', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {draft.substituteIds.length === 0 ? (
                    <span style={{ color: 'var(--text-muted)' }}>No substitutes selected (optional up to 5)</span>
                  ) : (
                    draft.substituteIds.map((pid) => {
                      const p = resolvePlayer(pid);
                      if (!p) return null;
                      const isImp = draft.impactPlayerId === pid;
                      return (
                        <span
                          key={pid}
                          style={{
                            padding: '2px 8px',
                            borderRadius: '999px',
                            background: isImp ? 'rgba(168, 85, 247, 0.28)' : 'rgba(255,255,255,0.07)',
                            border: isImp ? '1px solid #c084fc' : '1px solid transparent',
                          }}
                        >
                          {p.fullName} ({p.role}){isImp ? ' • IMPACT' : ''}
                        </span>
                      );
                    })
                  )}
                </div>
                {validation && !validation.overseasImpactAllowed && (
                  <div style={{ marginTop: '5px', fontSize: '10px', color: '#fca5a5', display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <Zap size={12} />
                    <span>Overseas Impact Player restricted because 4 overseas players are in your Starting XI.</span>
                  </div>
                )}
              </div>

              {/* Validation & Tactical Guidance */}
              {validation && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {validation.errors.length > 0 ? (
                    <div
                      style={{
                        padding: '8px 10px',
                        borderRadius: '9px',
                        background: 'rgba(239, 68, 68, 0.14)',
                        border: '1px solid rgba(239, 68, 68, 0.4)',
                        color: '#fca5a5',
                        fontSize: '11px',
                      }}
                    >
                      {validation.errors.map((err, i) => (
                        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <TriangleAlert size={12} />
                          <span>{err}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div
                      style={{
                        padding: '8px 10px',
                        borderRadius: '9px',
                        background: 'rgba(16, 185, 129, 0.12)',
                        border: '1px solid rgba(16, 185, 129, 0.35)',
                        color: '#6ee7b7',
                        fontSize: '11px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <CheckCircle2 size={14} />
                      <span>All official Playing XI restrictions satisfied!</span>
                    </div>
                  )}

                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', padding: '6px 8px', borderRadius: '8px', background: 'rgba(255,255,255,0.02)' }}>
                    {validation.tacticalAdvice.map((tip) => (
                      <div key={tip.id} style={{ color: tip.satisfied ? '#86efac' : '#94a3b8' }}>
                        {tip.satisfied ? '✓ ' : '• '}
                        {tip.message}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Lock Action */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'auto', paddingTop: '6px' }}>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={
                    isLocked ||
                    locking ||
                    (myRoster.length >= 11 && Boolean(validation && !validation.isValid))
                  }
                  onClick={() => void handleLock()}
                  style={{ display: 'flex', alignItems: 'center', gap: '7px', padding: '10px 18px', fontSize: '13px' }}
                >
                  <Lock size={14} />
                  <span>{isLocked ? 'Playing XI Locked ✓' : locking ? 'Locking...' : 'Lock Playing XI'}</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: '24px', color: 'var(--text-muted)', fontSize: '13px' }}>
            Spectator Mode: Waiting for franchise managers to finalize their Playing XIs...
          </div>
        )}
      </div>
    </div>
  );
}
