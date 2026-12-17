import { useMemo, useState } from 'react';
import {
  ALL_AUCTION_SETS,
  AUCTION_SET_LABELS,
  BASE_PRICE_SLABS_LAKHS,
  REAL_IPL_PLAYERS,
  formatInrLakhs,
  type AuctionSetCategory,
  type PlayerProfile,
  type PlayerRole,
} from '@auction-arena/shared';
import { Search, Star, User, X } from 'lucide-react';

interface PlayerDirectoryDrawerProps {
  watchlist: Set<string>;
  onToggleWatchlist?: (playerId: string) => void;
  onClose: () => void;
}

const SEASONS = [2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016];
const PAGE_SIZE = 36;

export function PlayerDirectoryDrawer({
  watchlist,
  onToggleWatchlist,
  onClose,
}: PlayerDirectoryDrawerProps) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | PlayerRole>('ALL');
  const [nationalityFilter, setNationalityFilter] = useState<'ALL' | 'INDIA' | 'OVERSEAS'>('ALL');
  const [setFilter, setSetFilter] = useState<'ALL' | AuctionSetCategory>('ALL');
  const [seasonFilter, setSeasonFilter] = useState<string>('ALL');
  const [franchiseFilter, setFranchiseFilter] = useState<string>('ALL');
  const [baseFilter, setBaseFilter] = useState<string>('ALL');
  const [minRating, setMinRating] = useState<number>(0);
  const [onlyWatchlist, setOnlyWatchlist] = useState(false);
  const [page, setPage] = useState(0);
  const [selectedPlayer, setSelectedPlayer] = useState<PlayerProfile | null>(
    REAL_IPL_PLAYERS[0] ?? null
  );

  const allFranchises = useMemo(() => {
    const s = new Set<string>();
    for (const p of REAL_IPL_PLAYERS) {
      for (const f of p.previousFranchises) s.add(f);
    }
    return Array.from(s).sort();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const yr = seasonFilter === 'ALL' ? null : Number(seasonFilter);
    const base = baseFilter === 'ALL' ? null : Number(baseFilter);

    return REAL_IPL_PLAYERS.filter((p) => {
      if (q && !p.fullName.toLowerCase().includes(q) && !p.nationality.toLowerCase().includes(q)) {
        return false;
      }
      if (roleFilter !== 'ALL' && p.role !== roleFilter) return false;
      if (nationalityFilter === 'INDIA' && p.nationality !== 'India') return false;
      if (nationalityFilter === 'OVERSEAS' && !p.isOverseas) return false;
      if (setFilter !== 'ALL' && p.auctionSet !== setFilter) return false;
      if (yr !== null && !p.seasonsPlayed.includes(yr)) return false;
      if (franchiseFilter !== 'ALL' && !p.previousFranchises.includes(franchiseFilter)) return false;
      if (base !== null && p.basePriceLakhs !== base) return false;
      if (p.rating.overallRating < minRating) return false;
      if (onlyWatchlist && !watchlist.has(p.id)) return false;
      return true;
    });
  }, [
    search,
    roleFilter,
    nationalityFilter,
    setFilter,
    seasonFilter,
    franchiseFilter,
    baseFilter,
    minRating,
    onlyWatchlist,
    watchlist,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: 'rgba(4, 7, 15, 0.72)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '18px',
        pointerEvents: 'auto',
      }}
    >
      <div
        className="glass-panel"
        style={{
          width: '100%',
          maxWidth: '1160px',
          height: 'min(88vh, 780px)',
          borderRadius: '18px',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '14px 18px',
            borderBottom: '1px solid rgba(255,255,255,0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#fbbf24' }}>
              IPL 2016–2026 Player Directory & Scouting ({REAL_IPL_PLAYERS.length} Players)
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              Showing {filtered.length} matching players • Custom ratings (0–100) are game estimates, not official IPL ratings
            </div>
          </div>
          <button type="button" className="btn-secondary" onClick={onClose} style={{ padding: '6px 9px' }}>
            <X size={16} />
          </button>
        </div>

        {/* Filter Bar */}
        <div
          style={{
            padding: '10px 18px',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '8px',
            alignItems: 'center',
            background: 'rgba(15, 23, 42, 0.55)',
          }}
        >
          <div style={{ position: 'relative', flex: '1 1 200px' }}>
            <Search size={14} style={{ position: 'absolute', left: '10px', top: '10px', color: '#94a3b8' }} />
            <input
              type="text"
              placeholder="Search player or country..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              style={{
                width: '100%',
                padding: '7px 10px 7px 30px',
                borderRadius: '8px',
                border: '1px solid rgba(255,255,255,0.14)',
                background: 'rgba(10, 15, 28, 0.9)',
                color: '#fff',
                fontSize: '12px',
              }}
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value as 'ALL' | PlayerRole);
              setPage(0);
            }}
            style={selectStyle}
          >
            <option value="ALL">All Roles</option>
            <option value="BAT">Batters (BAT)</option>
            <option value="WK">Wicketkeepers (WK)</option>
            <option value="AR">All-Rounders (AR)</option>
            <option value="BOWL">Bowlers (BOWL)</option>
          </select>

          <select
            value={nationalityFilter}
            onChange={(e) => {
              setNationalityFilter(e.target.value as 'ALL' | 'INDIA' | 'OVERSEAS');
              setPage(0);
            }}
            style={selectStyle}
          >
            <option value="ALL">All Nationalities</option>
            <option value="INDIA">Indian</option>
            <option value="OVERSEAS">Overseas</option>
          </select>

          <select
            value={setFilter}
            onChange={(e) => {
              setSetFilter(e.target.value as 'ALL' | AuctionSetCategory);
              setPage(0);
            }}
            style={selectStyle}
          >
            <option value="ALL">All Auction Sets</option>
            {ALL_AUCTION_SETS.map((s) => (
              <option key={s} value={s}>
                {AUCTION_SET_LABELS[s]}
              </option>
            ))}
          </select>

          <select
            value={seasonFilter}
            onChange={(e) => {
              setSeasonFilter(e.target.value);
              setPage(0);
            }}
            style={selectStyle}
          >
            <option value="ALL">All Seasons (16–26)</option>
            {SEASONS.map((y) => (
              <option key={y} value={String(y)}>
                IPL {y}
              </option>
            ))}
          </select>

          <select
            value={franchiseFilter}
            onChange={(e) => {
              setFranchiseFilter(e.target.value);
              setPage(0);
            }}
            style={selectStyle}
          >
            <option value="ALL">All Franchises</option>
            {allFranchises.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <select
            value={baseFilter}
            onChange={(e) => {
              setBaseFilter(e.target.value);
              setPage(0);
            }}
            style={selectStyle}
          >
            <option value="ALL">All Base Prices</option>
            {BASE_PRICE_SLABS_LAKHS.map((b) => (
              <option key={b} value={String(b)}>
                {formatInrLakhs(b)}
              </option>
            ))}
          </select>

          <select
            value={String(minRating)}
            onChange={(e) => {
              setMinRating(Number(e.target.value));
              setPage(0);
            }}
            style={selectStyle}
          >
            <option value="0">Any Rating</option>
            <option value="70">Rating 70+</option>
            <option value="78">Rating 78+</option>
            <option value="83">Rating 83+</option>
          </select>

          {onToggleWatchlist && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setOnlyWatchlist((v) => !v);
                setPage(0);
              }}
              style={{
                padding: '6px 10px',
                fontSize: '12px',
                borderColor: onlyWatchlist ? '#fbbf24' : undefined,
                color: onlyWatchlist ? '#fbbf24' : undefined,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <Star size={13} />
              <span>Watchlist ({watchlist.size})</span>
            </button>
          )}
        </div>

        {/* Main Split Body */}
        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1.15fr 1fr' }}>
          {/* Left Player List */}
          <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, borderRight: '1px solid rgba(255,255,255,0.08)' }}>
            <div style={{ flex: 1, overflowY: 'auto', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {pageItems.map((p) => {
                const isSelected = selectedPlayer?.id === p.id;
                const isWatched = watchlist.has(p.id);
                return (
                  <div
                    key={p.id}
                    onClick={() => setSelectedPlayer(p)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      borderRadius: '10px',
                      cursor: 'pointer',
                      background: isSelected ? 'rgba(245, 158, 11, 0.16)' : 'rgba(255,255,255,0.03)',
                      border: isSelected ? '1px solid #fbbf24' : '1px solid rgba(255,255,255,0.06)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      <div
                        style={{
                          width: '36px',
                          height: '36px',
                          borderRadius: '8px',
                          overflow: 'hidden',
                          background: '#0f172a',
                          display: 'grid',
                          placeItems: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {p.photoUrl ? (
                          <img
                            src={p.photoUrl}
                            alt={p.fullName}
                            loading="lazy"
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        ) : (
                          <User size={18} color="#64748b" />
                        )}
                      </div>

                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {p.fullName}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          {p.role} • {p.nationality === 'Unknown' ? 'Unknown (OS-Restricted)' : p.nationality} •{' '}
                          {p.careerStats.matches > 0 ? `${p.careerStats.matches} M` : 'No Rec. M'} • Base{' '}
                          {formatInrLakhs(p.basePriceLakhs)}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                      <span
                        style={{
                          background: '#0f172a',
                          border: '1px solid #38bdf8',
                          color: '#fbbf24',
                          fontWeight: 800,
                          fontSize: '12px',
                          padding: '3px 7px',
                          borderRadius: '6px',
                        }}
                      >
                        {p.rating.overallRating}
                      </span>
                      {onToggleWatchlist && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleWatchlist(p.id);
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            color: isWatched ? '#fbbf24' : '#64748b',
                            padding: '2px',
                          }}
                          title="Toggle watchlist"
                        >
                          <Star size={16} fill={isWatched ? '#fbbf24' : 'none'} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination Footer */}
            <div
              style={{
                padding: '8px 14px',
                borderTop: '1px solid rgba(255,255,255,0.08)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '12px',
              }}
            >
              <button
                type="button"
                className="btn-secondary"
                disabled={safePage === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                style={{ padding: '4px 10px', fontSize: '11px' }}
              >
                Prev
              </button>
              <span style={{ color: 'var(--text-muted)' }}>
                Page {safePage + 1} / {totalPages}
              </span>
              <button
                type="button"
                className="btn-secondary"
                disabled={safePage >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                style={{ padding: '4px 10px', fontSize: '11px' }}
              >
                Next
              </button>
            </div>
          </div>

          {/* Right Player Scouting Card */}
          <div style={{ overflowY: 'auto', padding: '16px' }}>
            {selectedPlayer ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
                  <div
                    style={{
                      width: '86px',
                      height: '104px',
                      borderRadius: '12px',
                      overflow: 'hidden',
                      background: '#0f172a',
                      border: '2px solid #fbbf24',
                      display: 'grid',
                      placeItems: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {selectedPlayer.photoUrl ? (
                      <img
                        src={selectedPlayer.photoUrl}
                        alt={selectedPlayer.fullName}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <User size={38} color="#64748b" />
                    )}
                  </div>

                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>{selectedPlayer.fullName}</h3>
                      {onToggleWatchlist && (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => onToggleWatchlist(selectedPlayer.id)}
                          style={{ padding: '5px 10px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '5px' }}
                        >
                          <Star
                            size={13}
                            color="#fbbf24"
                            fill={watchlist.has(selectedPlayer.id) ? '#fbbf24' : 'none'}
                          />
                          <span>{watchlist.has(selectedPlayer.id) ? 'Watchlisted' : 'Watchlist'}</span>
                        </button>
                      )}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                      {selectedPlayer.nationality} • {selectedPlayer.role} • {AUCTION_SET_LABELS[selectedPlayer.auctionSet]}
                    </div>
                    <div style={{ fontSize: '11px', color: '#cbd5e1', marginTop: '3px' }}>
                      {selectedPlayer.battingStyle} • {selectedPlayer.bowlingStyle}
                      {selectedPlayer.dateOfBirth ? ` • DOB: ${selectedPlayer.dateOfBirth} (Age ${selectedPlayer.age})` : ''}
                    </div>
                    <div style={{ fontSize: '11px', color: '#fbbf24', marginTop: '4px', fontWeight: 700 }}>
                      Fantasy Base Price: {formatInrLakhs(selectedPlayer.basePriceLakhs)} • Teams:{' '}
                      {selectedPlayer.previousFranchises.join(', ') || 'None'}
                    </div>
                  </div>
                </div>

                {/* Custom FIFA-Style Ratings */}
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '12px',
                    background: 'rgba(15, 23, 42, 0.78)',
                    border: '1px solid rgba(56, 189, 248, 0.25)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '6px' }}>
                    <span style={{ fontWeight: 700, color: '#38bdf8' }}>
                      {selectedPlayer.rating.isManualRatingOverride
                        ? 'CUSTOM GAME RATING OVERRIDE (0–100)'
                        : 'CUSTOM RATINGS (0–100)'}
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      Confidence: {selectedPlayer.rating.confidence.toUpperCase()}
                      {selectedPlayer.rating.statisticalRatings
                        ? ` • Statistical: ${selectedPlayer.rating.statisticalRatings.overallRating}/100`
                        : ''}
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '6px', textAlign: 'center' }}>
                    {[
                      ['OVR', selectedPlayer.rating.overallRating],
                      ['CAR', selectedPlayer.rating.careerRating],
                      ['PRIME', selectedPlayer.rating.primeRating],
                      ['BAT', selectedPlayer.rating.battingRating],
                      ['BOWL', selectedPlayer.rating.bowlingRating],
                    ].map(([lbl, val]) => (
                      <div key={String(lbl)} style={{ padding: '6px', borderRadius: '8px', background: 'rgba(255,255,255,0.04)' }}>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{lbl}</div>
                        <div style={{ fontSize: '16px', fontWeight: 900, color: '#fbbf24' }}>{val}</div>
                      </div>
                    ))}
                  </div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '6px' }}>
                    {selectedPlayer.rating.disclaimer}
                  </div>
                </div>

                {/* Career Totals (2016-2026) */}
                {selectedPlayer.careerStats.matches === 0 && (
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: '8px',
                      background: 'rgba(148, 163, 184, 0.1)',
                      border: '1px solid rgba(148, 163, 184, 0.25)',
                      fontSize: '11px',
                      color: '#cbd5e1',
                    }}
                  >
                    No recorded matches in the imported 2016–2026 match dataset (sourced from auction/squad records).
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', fontSize: '11px' }}>
                  {[
                    ['Matches (16–26)', selectedPlayer.careerStats.matches > 0 ? selectedPlayer.careerStats.matches : 'No Rec.'],
                    ['Runs', selectedPlayer.careerStats.runs],
                    ['Bat Avg / SR', `${selectedPlayer.careerStats.battingAvg ?? '-'} / ${selectedPlayer.careerStats.strikeRate ?? '-'}`],
                    ['HS / 50s / 100s', `${selectedPlayer.careerStats.highestScore ?? '-'}${selectedPlayer.careerStats.highestScoreNotOut ? '*' : ''} / ${selectedPlayer.careerStats.fifties} / ${selectedPlayer.careerStats.hundreds}`],
                    ['Wickets', selectedPlayer.careerStats.wickets],
                    ['Econ / Bowl Avg', `${selectedPlayer.careerStats.economyRate ?? '-'} / ${selectedPlayer.careerStats.bowlingAvg ?? '-'}`],
                    ['BBI / Bowl SR', `${selectedPlayer.careerStats.bestBowlingDisplay ?? '-'} / ${selectedPlayer.careerStats.bowlingStrikeRate ?? '-'}`],
                    ['Ct / St', `${selectedPlayer.careerStats.catches} / ${selectedPlayer.careerStats.stumpings}`],
                  ].map(([k, v]) => (
                    <div key={String(k)} style={{ padding: '7px', borderRadius: '8px', background: 'rgba(255,255,255,0.04)' }}>
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{k}</div>
                      <div style={{ fontWeight: 700, marginTop: '2px' }}>{v}</div>
                    </div>
                  ))}
                </div>

                {/* Season-Wise Table */}
                {selectedPlayer.seasonStats.length > 0 && (
                  <div>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px' }}>
                      SEASON-WISE PERFORMANCE (2016–2026)
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {selectedPlayer.seasonStats.map((st) => (
                        <div
                          key={st.seasonYear}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '52px 46px 40px 1fr 1fr',
                            fontSize: '11px',
                            padding: '5px 8px',
                            borderRadius: '6px',
                            background: 'rgba(255,255,255,0.03)',
                          }}
                        >
                          <span style={{ fontWeight: 700 }}>{st.seasonYear}</span>
                          <span style={{ color: '#fbbf24' }}>{st.teamCode ?? '-'}</span>
                          <span>{st.matches ?? 0}M</span>
                          <span>{st.runs ?? 0}R (SR {st.strikeRate ?? '-'})</span>
                          <span>{st.wickets ?? 0}W (Ec {st.economyRate ?? '-'})</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Historical Auction Prices (Separate from Fantasy Base Price) */}
                {selectedPlayer.historicalAuctions.length > 0 && (
                  <div>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px' }}>
                      VERIFIED HISTORICAL AUCTION RECORDS
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {selectedPlayer.historicalAuctions.map((h, i) => (
                        <div
                          key={i}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: '11px',
                            padding: '5px 8px',
                            borderRadius: '6px',
                            background: 'rgba(255,255,255,0.03)',
                          }}
                        >
                          <span>
                            {h.year} • {h.status.toUpperCase()} {h.team ? `(${h.team})` : ''}
                          </span>
                          <span style={{ fontWeight: 700, color: h.priceLakhs ? '#34d399' : '#94a3b8' }}>
                            {h.priceLakhs ? formatInrLakhs(h.priceLakhs) : 'Price N/A'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                  Sources: {selectedPlayer.statsProvenance} • Status: {selectedPlayer.dataStatus}
                </div>
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>Select a player to view scouting report.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const selectStyle: React.CSSProperties = {
  background: 'rgba(10, 15, 28, 0.92)',
  color: '#e2e8f0',
  border: '1px solid rgba(255,255,255,0.14)',
  borderRadius: '8px',
  padding: '6px 8px',
  fontSize: '11px',
  fontWeight: 600,
};
