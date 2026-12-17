import { useMemo, useState } from 'react';
import {
  CUSTOM_FANTASY_RULES_DISCLAIMER,
  REAL_IPL_PLAYERS_BY_ID,
  formatInrLakhs,
  getLineupScoringRating,
  type FinalResultsSummary,
  type FranchiseEvaluation,
  type PlayerProfile,
  type RoomSnapshot,
} from '@auction-arena/shared';
import { Award, Crown, Download, Eye, ShieldAlert, Trophy } from 'lucide-react';
import { FranchiseBadge } from './FranchiseBadge';

interface FinalResultsCeremonyModalProps {
  snapshot: RoomSnapshot;
  results: FinalResultsSummary;
  mySlotIndex: number | null;
}

export function FinalResultsCeremonyModal({
  snapshot,
  results,
  mySlotIndex,
}: FinalResultsCeremonyModalProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [inspectedSlot, setInspectedSlot] = useState<number | null>(
    results.championSlotIndices[0] ?? results.evaluations[0]?.slotIndex ?? null
  );

  const resolvePlayer = useMemo(() => {
    return (pid: string): PlayerProfile | undefined =>
      snapshot.playerCatalog[pid] ?? REAL_IPL_PLAYERS_BY_ID.get(pid);
  }, [snapshot.playerCatalog]);

  const champions = useMemo(
    () => results.evaluations.filter((e) => e.isChampion),
    [results.evaluations]
  );

  const inspectedEval: FranchiseEvaluation | null = useMemo(
    () => results.evaluations.find((e) => e.slotIndex === inspectedSlot) ?? null,
    [results.evaluations, inspectedSlot]
  );

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(results, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auction-results-${snapshot.inviteCode}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const header = [
      'Rank',
      'Eligible',
      'Code',
      'Franchise',
      'Manager',
      'XI_Rating_Exact',
      'XI_Rating_Display',
      'Squad_Count',
      'Overseas_Count',
      'Indian_Count',
      'Overall_Squad_Rating',
      'Batting_Strength',
      'Bowling_Strength',
      'AR_Strength',
      'WK_Strength',
      'Bench_Strength',
      'Spent_Lakhs',
      'Purse_Remaining_Lakhs',
    ].join(',');
    const rows = results.evaluations.map((e) =>
      [
        e.rank ?? 'INELIGIBLE',
        e.isEligible ? 'YES' : 'NO',
        e.franchiseCode,
        `"${e.franchiseName}"`,
        `"${e.managerName}"`,
        e.teamRatingRaw.toFixed(6),
        e.teamRatingRounded.toFixed(2),
        e.squadCount,
        e.overseasCount,
        e.indianCount,
        e.overallSquadRating,
        e.battingStrength,
        e.bowlingStrength,
        e.allRounderStrength,
        e.wicketkeepingStrength,
        e.benchStrength,
        e.totalSpentLakhs,
        e.purseRemainingLakhs,
      ].join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auction-results-${snapshot.inviteCode}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (collapsed) {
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
          onClick={() => setCollapsed(false)}
          style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '9px 18px' }}
        >
          <Trophy size={16} />
          <span>Show Final Championship Standings &amp; Lineups</span>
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
        background: 'rgba(4, 8, 17, 0.8)',
        backdropFilter: 'blur(7px)',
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
          borderRadius: '20px',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Champion Banner */}
        <div
          style={{
            padding: '14px 20px',
            borderBottom: '1px solid rgba(255,255,255,0.12)',
            background: results.isOfficialRuleEligible
              ? 'linear-gradient(135deg, rgba(245, 158, 11, 0.22), rgba(15, 23, 42, 0.92))'
              : 'linear-gradient(135deg, rgba(239, 68, 68, 0.16), rgba(15, 23, 42, 0.92))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '14px',
                background: 'linear-gradient(135deg, #fbbf24, #b45309)',
                display: 'grid',
                placeItems: 'center',
                color: '#090d16',
                flexShrink: 0,
              }}
            >
              {results.isOfficialRuleEligible ? <Crown size={26} /> : <ShieldAlert size={24} />}
            </div>

            <div>
              <div style={{ fontSize: '11px', fontWeight: 800, letterSpacing: '0.08em', color: '#fbbf24' }}>
                FINAL CHAMPIONSHIP CEREMONY • {results.ratingModeUsed === 'prime' ? 'PRIME RATING' : 'CAREER RATING'} (MEAN OF 11 STARTERS)
              </div>
              <div style={{ fontSize: '19px', fontWeight: 900, color: '#fff', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                {champions.map((c) => {
                  const f = snapshot.franchises[c.slotIndex];
                  return f ? <FranchiseBadge key={c.slotIndex} config={f.config} size={28} rounded={6} /> : null;
                })}
                <span>{results.championTitle}</span>
                {champions[0] && (
                  <span style={{ fontSize: '14px', color: '#34d399', fontWeight: 800 }}>
                    ({champions[0].teamRatingRounded}/100)
                  </span>
                )}
              </div>
              <div style={{ fontSize: '10.5px', color: '#cbd5e1', marginTop: '2px' }}>
                {CUSTOM_FANTASY_RULES_DISCLAIMER}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <button type="button" onClick={handleExportCsv} className="btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', padding: '7px 10px' }}>
              <Download size={13} />
              <span>Export CSV</span>
            </button>
            <button type="button" onClick={handleExportJson} className="btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', padding: '7px 10px' }}>
              <Download size={13} />
              <span>Export JSON</span>
            </button>
            <button type="button" onClick={() => setCollapsed(true)} className="btn-primary" style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', padding: '7px 12px' }}>
              <Eye size={13} />
              <span>Watch 3D Celebration</span>
            </button>
          </div>
        </div>

        {/* Standings + Lineup Inspector */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'grid',
            gridTemplateColumns: 'minmax(440px, 1.35fr) minmax(320px, 0.95fr)',
            overflow: 'hidden',
          }}
        >
          {/* Left: Full 10-Franchise Rankings */}
          <div style={{ overflowY: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '8px', borderRight: '1px solid rgba(255,255,255,0.09)' }}>
            {results.evaluations.map((ev) => {
              const f = snapshot.franchises[ev.slotIndex];
              const isSelected = inspectedSlot === ev.slotIndex;
              const isMine = ev.slotIndex === mySlotIndex;
              return (
                <div
                  key={ev.slotIndex}
                  onClick={() => setInspectedSlot(ev.slotIndex)}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '12px',
                    cursor: 'pointer',
                    background: ev.isChampion
                      ? 'rgba(245, 158, 11, 0.14)'
                      : isSelected
                        ? 'rgba(56, 189, 248, 0.1)'
                        : 'rgba(255,255,255,0.03)',
                    border: ev.isChampion
                      ? '1.5px solid #fbbf24'
                      : isSelected
                        ? '1px solid #38bdf8'
                        : isMine
                          ? '1px solid rgba(251, 191, 36, 0.45)'
                          : '1px solid rgba(255,255,255,0.08)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                      <div
                        style={{
                          minWidth: '30px',
                          textAlign: 'center',
                          fontWeight: 900,
                          fontSize: '13px',
                          color: ev.isChampion ? '#fbbf24' : ev.isEligible ? '#38bdf8' : '#f87171',
                        }}
                      >
                        {ev.rank ? `#${ev.rank}` : 'N/E'}
                      </div>
                      {f && <FranchiseBadge config={f.config} size={26} rounded={6} />}
                      <div>
                        <div style={{ fontWeight: 800, fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span>{ev.franchiseName}</span>
                          {ev.isChampion && (
                            <span style={{ fontSize: '9px', background: '#fbbf24', color: '#090d16', padding: '1px 6px', borderRadius: '999px', fontWeight: 900 }}>
                              {ev.isJointWinner ? 'JOINT CHAMPION' : 'CHAMPION'}
                            </span>
                          )}
                          {!ev.isEligible && (
                            <span style={{ fontSize: '9px', background: 'rgba(239,68,68,0.22)', color: '#fca5a5', padding: '1px 6px', borderRadius: '999px', fontWeight: 800 }}>
                              INELIGIBLE
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                          Manager: {ev.managerName} • Squad {ev.squadCount}/{snapshot.settings.maxSquadSize} • OS {ev.overseasCount}/{snapshot.settings.maxOverseas} • Spent {formatInrLakhs(ev.totalSpentLakhs)} • Left {formatInrLakhs(ev.purseRemainingLakhs)}
                        </div>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '17px', fontWeight: 900, color: ev.isEligible ? '#fbbf24' : '#94a3b8' }}>
                        {ev.teamRatingRounded}/100
                      </div>
                      <div style={{ fontSize: '9.5px', color: 'var(--text-muted)' }}>
                        XI Mean ({ev.teamRatingRaw.toFixed(3)})
                      </div>
                    </div>
                  </div>

                  {/* Secondary Metrics */}
                  <div style={{ marginTop: '7px', display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '10px', color: '#cbd5e1' }}>
                    <span>Squad Avg: {ev.overallSquadRating}</span>
                    <span>• BAT: {ev.battingStrength}</span>
                    <span>• BOWL: {ev.bowlingStrength}</span>
                    <span>• AR: {ev.allRounderStrength}</span>
                    <span>• WK: {ev.wicketkeepingStrength}</span>
                    <span>• Bench: {ev.benchStrength}</span>
                    {ev.mostExpensivePurchase && (
                      <span>• Top Buy: {ev.mostExpensivePurchase.playerName} ({formatInrLakhs(ev.mostExpensivePurchase.priceLakhs)})</span>
                    )}
                    {ev.bestValuePurchase && (
                      <span>• Best Value: {ev.bestValuePurchase.playerName}</span>
                    )}
                  </div>

                  {!ev.isEligible && ev.ineligibilityReasons.length > 0 && (
                    <div style={{ marginTop: '5px', fontSize: '10px', color: '#fca5a5' }}>
                      Ineligibility: {ev.ineligibilityReasons.join(' • ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Right: Inspected Franchise Finalized XI */}
          <div style={{ overflowY: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {inspectedEval ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Award size={18} color="#fbbf24" />
                    <span style={{ fontWeight: 800, fontSize: '14px' }}>
                      {inspectedEval.franchiseName} — Finalized Playing XI
                    </span>
                  </div>
                  <span style={{ fontSize: '12px', fontWeight: 800, color: '#fbbf24' }}>
                    {inspectedEval.teamRatingRounded}/100
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  {inspectedEval.startingXiIds.map((pid, idx) => {
                    const p = resolvePlayer(pid);
                    if (!p) return null;
                    const r = getLineupScoringRating(p, snapshot.settings.auctionMode);
                    const tags: string[] = [];
                    if (inspectedEval.captainId === pid) tags.push('C');
                    if (inspectedEval.wicketkeeperId === pid) tags.push('WK');
                    return (
                      <div
                        key={pid}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '6px 9px',
                          borderRadius: '8px',
                          background: 'rgba(15, 23, 42, 0.72)',
                          border: '1px solid rgba(255,255,255,0.08)',
                          fontSize: '11.5px',
                        }}
                      >
                        <span>
                          <strong style={{ color: '#94a3b8', marginRight: '6px' }}>#{idx + 1}</strong>
                          <span style={{ fontWeight: 700 }}>{p.fullName}</span>
                          {tags.length > 0 && (
                            <span style={{ marginLeft: '6px', color: '#fbbf24', fontWeight: 800 }}>
                              ({tags.join('/')})
                            </span>
                          )}
                        </span>
                        <span style={{ color: '#cbd5e1', fontSize: '10.5px', fontWeight: 700 }}>
                          {p.role} • {p.nationality} • <strong style={{ color: '#fbbf24' }}>{r}</strong>
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div style={{ padding: '8px 10px', borderRadius: '9px', background: 'rgba(255,255,255,0.03)', fontSize: '11px' }}>
                  <div style={{ fontWeight: 800, color: '#38bdf8', marginBottom: '4px' }}>
                    SUBSTITUTES &amp; IMPACT PLAYER
                  </div>
                  {inspectedEval.substituteIds.length === 0 ? (
                    <span style={{ color: 'var(--text-muted)' }}>None named</span>
                  ) : (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                      {inspectedEval.substituteIds.map((pid) => {
                        const p = resolvePlayer(pid);
                        if (!p) return null;
                        const isImp = inspectedEval.impactPlayerId === pid;
                        return (
                          <span
                            key={pid}
                            style={{
                              padding: '2px 7px',
                              borderRadius: '999px',
                              background: isImp ? 'rgba(168, 85, 247, 0.25)' : 'rgba(255,255,255,0.07)',
                              border: isImp ? '1px solid #c084fc' : '1px solid transparent',
                            }}
                          >
                            {p.fullName}
                            {isImp ? ' • IMPACT' : ''}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
