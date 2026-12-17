import { useMemo } from 'react';
import {
  REAL_IPL_PLAYERS_BY_ID,
  computeFranchiseSquadBreakdown,
  formatInrLakhs,
  type RoomSnapshot,
} from '@auction-arena/shared';
import { Trophy, X } from 'lucide-react';
import { FranchiseBadge } from './FranchiseBadge';

interface SquadDrawerProps {
  snapshot: RoomSnapshot;
  mySlotIndex: number | null;
  onClose: () => void;
}

export function SquadDrawer({ snapshot, mySlotIndex, onClose }: SquadDrawerProps) {
  const rankedFranchises = useMemo(() => {
    return [...snapshot.franchises]
      .map((f) => {
        const players = f.rosterPlayerIds
          .map((pid) => REAL_IPL_PLAYERS_BY_ID.get(pid) ?? snapshot.playerCatalog[pid])
          .filter((p): p is NonNullable<typeof p> => Boolean(p));
        const avgRating =
          players.length > 0
            ? Math.round(players.reduce((sum, p) => sum + p.rating.overallRating, 0) / players.length)
            : 0;
        const bestXiRating =
          players.length > 0
            ? Math.round(
                [...players]
                  .sort((a, b) => b.rating.overallRating - a.rating.overallRating)
                  .slice(0, 11)
                  .reduce((sum, p) => sum + p.rating.overallRating, 0) / Math.min(11, players.length)
              )
            : 0;
        return { franchise: f, avgRating, bestXiRating };
      })
      .sort((a, b) => {
        if (b.franchise.squadCount !== a.franchise.squadCount && (b.franchise.squadCount === 0 || a.franchise.squadCount === 0)) {
          return b.franchise.squadCount - a.franchise.squadCount;
        }
        if (b.bestXiRating !== a.bestXiRating) return b.bestXiRating - a.bestXiRating;
        return b.franchise.totalSpentLakhs - a.franchise.totalSpentLakhs;
      });
  }, [snapshot.franchises, snapshot.playerCatalog]);

  const franchiseByCode = useMemo(() => {
    const map = new Map<string, (typeof snapshot.franchises)[number]>();
    for (const f of snapshot.franchises) {
      map.set(f.config.code, f);
    }
    return map;
  }, [snapshot.franchises]);

  return (
    <div
      className="glass-panel"
      style={{
        position: 'absolute',
        top: '76px',
        left: '16px',
        bottom: '16px',
        width: 'min(440px, calc(100vw - 32px))',
        borderRadius: '16px',
        zIndex: 40,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        pointerEvents: 'auto',
      }}
    >
      <div
        style={{
          padding: '14px 16px',
          borderBottom: '1px solid rgba(255,255,255,0.1)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div>
          <div style={{ fontWeight: 800, fontSize: '15px' }}>
            {snapshot.status === 'completed' ? 'Final Auction Results & Squads' : 'Franchise Squads & History'}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            {snapshot.completedLotsCount} of {snapshot.totalLotsCount} lots resolved
          </div>
        </div>
        <button type="button" className="btn-secondary" onClick={onClose} style={{ padding: '6px 8px' }}>
          <X size={16} />
        </button>
      </div>

      <div style={{ overflowY: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {snapshot.status === 'completed' && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '12px',
              background: 'rgba(16, 185, 129, 0.1)',
              border: '1px solid rgba(16, 185, 129, 0.3)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 800, color: '#34d399', marginBottom: '8px' }}>
              <Trophy size={14} />
              <span>FINAL FRANCHISE RANKINGS</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              {rankedFranchises.slice(0, 5).map(({ franchise, bestXiRating }, rank) => (
                <div
                  key={franchise.slotIndex}
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px' }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <strong style={{ color: '#fbbf24' }}>#{rank + 1}</strong>
                    <FranchiseBadge config={franchise.config} size={18} rounded={5} />
                    <span>{franchise.config.name}</span>
                  </span>
                  <span style={{ color: '#cbd5e1', fontWeight: 700 }}>
                    XI {bestXiRating}/100 • {franchise.squadCount} Players
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {snapshot.franchises.map((f) => {
          const isMine = f.slotIndex === mySlotIndex;
          const breakdown = computeFranchiseSquadBreakdown(
            f,
            (pid) => snapshot.playerCatalog[pid] ?? REAL_IPL_PLAYERS_BY_ID.get(pid),
            snapshot.settings
          );
          return (
            <div
              key={f.slotIndex}
              style={{
                padding: '10px 12px',
                borderRadius: '12px',
                background: 'rgba(255,255,255,0.04)',
                border: isMine ? '1px solid #fbbf24' : '1px solid rgba(255,255,255,0.08)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FranchiseBadge config={f.config} size={24} rounded={6} />
                  <span style={{ fontWeight: 700, fontSize: '13px' }}>
                    {f.config.name} {isMine ? '(You)' : ''}
                  </span>
                </div>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#fbbf24' }}>
                  {formatInrLakhs(f.purseRemainingLakhs)}
                </span>
              </div>

              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                Manager: {f.managerName} • Squad: {breakdown.squadCount}/{snapshot.settings.maxSquadSize} ({breakdown.remainingSlots} Left) • Spent: {formatInrLakhs(f.totalSpentLakhs)}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '10.5px', color: '#cbd5e1', marginBottom: '6px' }}>
                <span>OS: {breakdown.overseasCount}/{snapshot.settings.maxOverseas} ({breakdown.remainingOverseasSlots} Left)</span>
                <span>• IND: {breakdown.indianCount}</span>
                <span>• Roles: BAT {breakdown.roleCounts.BAT} / BOWL {breakdown.roleCounts.BOWL} / AR {breakdown.roleCounts.AR} / WK {breakdown.roleCounts.WK}</span>
                <span style={{ color: breakdown.minSquadCompleted ? '#34d399' : '#fbbf24', fontWeight: 700 }}>
                  • {breakdown.minSquadCompleted ? 'Min 18 Met ✓' : `Need ${snapshot.settings.minSquadSize - breakdown.squadCount} for Min 18`}
                </span>
              </div>

              {f.rosterPlayerIds.length > 0 ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {f.rosterPlayerIds.map((pid) => {
                    const player = REAL_IPL_PLAYERS_BY_ID.get(pid) ?? snapshot.playerCatalog[pid];
                    return (
                      <span
                        key={pid}
                        style={{
                          fontSize: '11px',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          background: 'rgba(15, 23, 42, 0.9)',
                          border: '1px solid rgba(255,255,255,0.1)',
                        }}
                      >
                        {player?.fullName ?? pid} ({player?.role} • {player?.rating.overallRating})
                      </span>
                    );
                  })}
                </div>
              ) : (
                <div style={{ fontSize: '11px', color: 'rgba(148,163,184,0.6)' }}>No signings yet</div>
              )}
            </div>
          );
        })}

        {snapshot.history.length > 0 && (
          <div style={{ marginTop: '6px' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '8px' }}>
              RECENT HAMMER LOG
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {snapshot.history.map((item) => {
                const winTeam = item.winningFranchiseCode
                  ? franchiseByCode.get(item.winningFranchiseCode)
                  : undefined;
                return (
                  <div
                    key={item.lotId}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: '12px',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      background: 'rgba(255,255,255,0.03)',
                    }}
                  >
                    <span>{item.playerName}</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700, color: item.status === 'sold' ? '#34d399' : '#f87171' }}>
                      {winTeam && <FranchiseBadge config={winTeam.config} size={18} rounded={5} />}
                      {item.status === 'sold' && item.finalPriceLakhs
                        ? `${item.winningFranchiseCode} • ${formatInrLakhs(item.finalPriceLakhs)}`
                        : 'UNSOLD'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
