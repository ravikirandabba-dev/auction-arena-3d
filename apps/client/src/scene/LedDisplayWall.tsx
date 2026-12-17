import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import {
  AUCTION_SET_LABELS,
  FRANCHISES,
  formatInrLakhs,
  type AuctionLotState,
  type AuctionMode,
  type CeremonyState,
  type FinalResultsSummary,
  type FinalizedLineupState,
  type FranchiseState,
  type GraphicsQuality,
  type LastHammerOutcome,
  type RoomPhase,
  type RoomStatus,
} from '@auction-arena/shared';
import {
  drawFranchiseBadgeOrLogo,
  getReadableTextColor,
  loadOptionalFranchiseLogo,
  useFranchiseLogo,
} from '../branding/franchiseLogos';
import { getServerBaseUrl } from '../config/serverUrl';

interface LedDisplayWallProps {
  roomName: string;
  roomStatus: RoomStatus;
  phase: RoomPhase;
  auctionMode: AuctionMode;
  quality?: GraphicsQuality;
  totalLotsCount: number;
  ceremony: CeremonyState | null;
  activeLot: AuctionLotState | null;
  lastOutcome: LastHammerOutcome | null;
  franchises: FranchiseState[];
  remainingSeconds: number;
  lineups?: Record<number, FinalizedLineupState>;
  finalResults?: FinalResultsSummary | null;
}

const SERVER_URL = getServerBaseUrl();
const photoCache = new Map<string, HTMLImageElement | null>();

function drawNeutralSilhouette(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.fillStyle = '#1e3a5f';
  // Shoulders
  ctx.beginPath();
  ctx.arc(x + w / 2, y + h * 0.92, w * 0.42, Math.PI, 0);
  ctx.fill();
  // Head
  ctx.beginPath();
  ctx.arc(x + w / 2, y + h * 0.38, w * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Panoramic 7-Panel Curved LED Video Wall spanning the back of the auction stage.
 * Displays cached player photo (or neutral silhouette), full name, nationality, role,
 * custom rating/100, verified career/season stats, base price, current bid, and clock.
 */
export function LedDisplayWall({
  roomName,
  roomStatus,
  phase,
  auctionMode,
  quality = 'high',
  totalLotsCount,
  ceremony,
  activeLot,
  lastOutcome,
  franchises,
  remainingSeconds,
  lineups,
  finalResults,
}: LedDisplayWallProps) {
  const [loadedPhoto, setLoadedPhoto] = useState<HTMLImageElement | null>(null);
  const [allTeamLogos, setAllTeamLogos] = useState<Record<string, HTMLImageElement | null>>({});
  const isHiResLed = quality === 'ultra' || quality === 'ultra_4k';
  const ledScale = isHiResLed ? 1.5 : 1;
  const maxAniso = quality === 'ultra_4k' ? 16 : quality === 'ultra' ? 12 : 8;

  useEffect(() => {
    let active = true;
    Promise.all(
      FRANCHISES.map(async (f) => ({
        code: f.code,
        img: (await loadOptionalFranchiseLogo(f.code)).image,
      }))
    ).then((items) => {
      if (!active) return;
      const map: Record<string, HTMLImageElement | null> = {};
      for (const item of items) map[item.code] = item.img;
      setAllTeamLogos(map);
    });
    return () => {
      active = false;
    };
  }, []);

  const leadingCode =
    activeLot && activeLot.highestBidderSlot !== null
      ? franchises[activeLot.highestBidderSlot]?.config.code ?? null
      : null;
  const winningCode =
    lastOutcome?.status === 'sold' && lastOutcome.winningSlotIndex !== null
      ? franchises[lastOutcome.winningSlotIndex]?.config.code ?? lastOutcome.winningFranchiseCode
      : null;

  const leadingLogo = useFranchiseLogo(leadingCode);
  const winningLogo = useFranchiseLogo(winningCode);

  const photoUrl = activeLot?.player.photoUrl ?? null;
  useEffect(() => {
    if (!photoUrl) {
      setLoadedPhoto(null);
      return;
    }
    const proxiedUrl = `${SERVER_URL}/api/player-photo?url=${encodeURIComponent(photoUrl)}`;
    if (photoCache.has(proxiedUrl)) {
      setLoadedPhoto(photoCache.get(proxiedUrl) ?? null);
      return;
    }

    let active = true;
    const img = new Image();
    img.crossOrigin = 'use-credentials';
    img.onload = () => {
      photoCache.set(proxiedUrl, img);
      if (active) setLoadedPhoto(img);
    };
    img.onerror = () => {
      photoCache.set(proxiedUrl, null);
      if (active) setLoadedPhoto(null);
    };
    img.src = proxiedUrl;
    return () => {
      active = false;
    };
  }, [photoUrl]);

  const { centerCanvas, centerTexture } = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = isHiResLed ? 2400 : 1600;
    c.height = isHiResLed ? 1020 : 680;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return { centerCanvas: c, centerTexture: tex };
  }, [isHiResLed, maxAniso]);

  const { wingCanvas, wingTexture } = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = isHiResLed ? 1280 : 1024;
    c.height = isHiResLed ? 640 : 512;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, maxAniso);
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return { wingCanvas: c, wingTexture: tex };
  }, [isHiResLed, maxAniso]);

  useEffect(() => {
    const ctx = wingCanvas.getContext('2d');
    if (!ctx) return;
    const wScale = wingCanvas.width / 1024;
    ctx.setTransform(wScale, 0, 0, wScale, 0, 0);

    const grad = ctx.createLinearGradient(0, 0, 1024, 512);
    grad.addColorStop(0, '#09204e');
    grad.addColorStop(0.5, '#174291');
    grad.addColorStop(1, '#081a40');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 512);

    const bars = ['#f8fafc', '#f59e0b', '#06b6d4', '#10b981', '#ec4899', '#ef4444', '#1e3a8a'];
    bars.forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.fillRect(42 + i * 32, 34, 28, 220);
    });

    for (let w = 0; w < 9; w++) {
      ctx.beginPath();
      ctx.moveTo(0, 390 + w * 12);
      ctx.bezierCurveTo(300, 330 + w * 8, 650, 460 - w * 6, 1024, 370 + w * 10);
      ctx.strokeStyle = w % 2 === 0 ? 'rgba(245, 196, 98, 0.55)' : 'rgba(125, 211, 252, 0.45)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    ctx.fillStyle = '#071430';
    ctx.fillRect(0, 310, 1024, 72);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 40px Inter, system-ui, sans-serif';
    ctx.fillText('AUCTION ARENA 3D', 48, 358);

    ctx.fillStyle = '#fbbf24';
    ctx.font = '700 24px Inter, system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('IPL 2016–2026 DATABASE', 976, 356);
    ctx.textAlign = 'left';

    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.arc(680, 148, 92, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 46px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('AA3D', 680, 162);
    ctx.textAlign = 'left';

    wingTexture.needsUpdate = true;
  }, [wingCanvas, wingTexture]);

  useEffect(() => {
    const ctx = centerCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(ledScale, 0, 0, ledScale, 0, 0);

    const grad = ctx.createLinearGradient(0, 0, 1600, 680);
    grad.addColorStop(0, '#071535');
    grad.addColorStop(0.5, '#102a63');
    grad.addColorStop(1, '#071535');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1600, 680);

    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, 0, 1600, 10);
    ctx.fillStyle = 'rgba(7, 15, 36, 0.88)';
    ctx.fillRect(0, 10, 1600, 74);

    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 30px Inter, system-ui, sans-serif';
    ctx.fillText('AUCTION ARENA 3D • LIVE BROADCAST', 46, 56);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 24px Inter, system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(roomName.toUpperCase(), 1554, 56);
    ctx.textAlign = 'left';

    if (phase === 'LOBBY' || roomStatus === 'lobby') {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 54px Inter, system-ui, sans-serif';
      ctx.fillText('WELCOME TO AUCTION ARENA 3D', 800, 260);
      ctx.fillStyle = '#fbbf24';
      ctx.font = '600 28px Inter, system-ui, sans-serif';
      ctx.fillText(`IPL 2016–2026 Historical Database • ${totalLotsCount} Eligible Players • ₹130 Cr Purse`, 800, 325);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 22px Inter, system-ui, sans-serif';
      ctx.fillText('Connected Managers Ready Up in Lobby — Ceremony Will Begin Soon', 800, 385);
      ctx.textAlign = 'left';
      centerTexture.needsUpdate = true;
      return;
    }

    if (phase === 'FRANCHISE_DRAW') {
      const spotSlot = ceremony?.spotlightSlotIndex;
      const spotFranchise =
        spotSlot !== null && spotSlot !== undefined ? franchises[spotSlot] : null;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fbbf24';
      ctx.font = '800 24px Inter, system-ui, sans-serif';
      ctx.fillText('PRE-AUCTION CEREMONY • STAGE DRAW', 800, 145);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 54px Inter, system-ui, sans-serif';
      ctx.fillText('MYSTERY BOX FRANCHISE ALLOCATION', 800, 210);

      if (spotFranchise) {
        drawFranchiseBadgeOrLogo(
          ctx,
          spotFranchise.config,
          allTeamLogos[spotFranchise.config.code] ?? null,
          710,
          255,
          180,
          180
        );
        ctx.fillStyle = '#34d399';
        ctx.font = 'bold 38px Inter, system-ui, sans-serif';
        ctx.fillText(
          `${spotFranchise.managerName.toUpperCase()} DRAWS ${spotFranchise.config.name.toUpperCase()}`,
          800,
          495,
          1440
        );
        ctx.fillStyle = '#fde68a';
        ctx.font = '700 26px Inter, system-ui, sans-serif';
        ctx.fillText('STARTING PURSE ALLOCATED: ₹130 CRORE INR', 800, 545);
      } else {
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '600 30px Inter, system-ui, sans-serif';
        ctx.fillText('Select One of the 10 Sealed Obsidian Mystery Boxes on Stage', 800, 340);
        ctx.fillStyle = '#38bdf8';
        ctx.font = '700 24px Inter, system-ui, sans-serif';
        ctx.fillText('Unbiased Server Shuffle • Unique Franchise Per Owner • ₹130 Cr Starting Purse', 800, 410);
      }
      ctx.textAlign = 'left';
      centerTexture.needsUpdate = true;
      return;
    }

    if (phase === 'TEAM_INTRODUCTION' || phase === 'OPENING_CEREMONY') {
      const modeName =
        auctionMode === 'full_historical'
          ? 'FULL HISTORICAL POOL'
          : auctionMode === 'prime_legends'
            ? 'PRIME LEGENDS MODE'
            : 'QUICK MARQUEE AUCTION';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fbbf24';
      ctx.font = '800 22px Inter, system-ui, sans-serif';
      ctx.fillText(
        phase === 'TEAM_INTRODUCTION'
          ? 'FRANCHISE OWNER ARRIVAL • WELCOME TO YOUR TABLE'
          : `OFFICIAL OPENING CEREMONY • ${modeName}`,
        800,
        130
      );
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 42px Inter, system-ui, sans-serif';
      ctx.fillText('PARTICIPATING FRANCHISES • ₹130 CR PURSE EACH', 800, 178);

      // 2x5 Grid displaying all 10 converted PNG logos + team names
      franchises.forEach((f, idx) => {
        const col = idx % 5;
        const row = Math.floor(idx / 5);
        const cardX = 86 + col * 290;
        const cardY = 205 + row * 185;
        const highlighted = ceremony?.spotlightSlotIndex === f.slotIndex;

        ctx.fillStyle = highlighted ? f.config.primaryColor : 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(cardX, cardY, 266, 165);
        ctx.strokeStyle = highlighted ? '#fbbf24' : f.config.secondaryColor;
        ctx.lineWidth = highlighted ? 5 : 2;
        ctx.strokeRect(cardX, cardY, 266, 165);

        drawFranchiseBadgeOrLogo(
          ctx,
          f.config,
          allTeamLogos[f.config.code] ?? null,
          cardX + 83,
          cardY + 14,
          100,
          100
        );

        const ink = highlighted ? getReadableTextColor(f.config.primaryColor) : '#ffffff';
        ctx.fillStyle = ink;
        ctx.font = '800 18px Inter, system-ui, sans-serif';
        ctx.fillText(f.config.code, cardX + 133, cardY + 132);
        ctx.fillStyle = highlighted && ink === '#090d16' ? '#1e293b' : '#cbd5e1';
        ctx.font = '600 15px Inter, system-ui, sans-serif';
        ctx.fillText(f.managerName, cardX + 133, cardY + 153, 246);
      });

      ctx.fillStyle = 'rgba(8, 15, 34, 0.92)';
      ctx.fillRect(54, 585, 1490, 56);
      ctx.fillStyle = '#34d399';
      ctx.font = 'bold 26px Inter, system-ui, sans-serif';
      ctx.fillText(
        `${totalLotsCount} REAL IPL CRICKETERS ELIGIBLE • PREPARING FIRST MARQUEE LOT`,
        800,
        621
      );
      ctx.textAlign = 'left';
      centerTexture.needsUpdate = true;
      return;
    }

    if (phase === 'FINAL_RESULTS' && finalResults) {
      const champions = finalResults.evaluations.filter((e) => e.isChampion);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fbbf24';
      ctx.font = '800 26px Inter, system-ui, sans-serif';
      ctx.fillText(
        `FINAL CHAMPIONSHIP AWARD • ${finalResults.ratingModeUsed === 'prime' ? 'PRIME RATING' : 'CAREER RATING'}`,
        800,
        136
      );

      if (champions.length > 0) {
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 48px Inter, system-ui, sans-serif';
        ctx.fillText(finalResults.championTitle.toUpperCase(), 800, 198, 1460);

        const badgeSize = 156;
        const gap = 36;
        const startX = 800 - (champions.length * badgeSize + (champions.length - 1) * gap) / 2;
        champions.forEach((champ, idx) => {
          const cf = franchises[champ.slotIndex];
          if (cf) {
            drawFranchiseBadgeOrLogo(
              ctx,
              cf.config,
              allTeamLogos[cf.config.code] ?? null,
              startX + idx * (badgeSize + gap),
              235,
              badgeSize,
              badgeSize
            );
          }
        });

        ctx.fillStyle = '#34d399';
        ctx.font = 'bold 40px Inter, system-ui, sans-serif';
        ctx.fillText(
          `PLAYING XI TEAM RATING: ${champions[0]!.teamRatingRounded} / 100`,
          800,
          468
        );
        ctx.fillStyle = '#fde68a';
        ctx.font = '700 26px Inter, system-ui, sans-serif';
        ctx.fillText(
          `MANAGER: ${champions.map((c) => `${c.managerName} (${c.franchiseCode})`).join(' • ')}`,
          800,
          522,
          1440
        );
      } else {
        ctx.fillStyle = '#f87171';
        ctx.font = 'bold 44px Inter, system-ui, sans-serif';
        ctx.fillText('NO OFFICIAL-RULE CHAMPION (ALL SQUADS INCOMPLETE)', 800, 320, 1460);
      }

      ctx.textAlign = 'left';
      centerTexture.needsUpdate = true;
      return;
    }

    if (phase === 'SQUAD_FINALIZATION') {
      const lockedCount = lineups
        ? Object.values(lineups).filter((l) => l.isLocked).length
        : 0;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#38bdf8';
      ctx.font = '800 26px Inter, system-ui, sans-serif';
      ctx.fillText('POST-AUCTION SQUAD FINALIZATION', 800, 190);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 54px Inter, system-ui, sans-serif';
      ctx.fillText('SELECTING STARTING XI, SUBS & IMPACT PLAYER', 800, 275, 1460);
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 42px Inter, system-ui, sans-serif';
      ctx.fillText(`${lockedCount} / 10 FRANCHISES LOCKED`, 800, 360);
      ctx.textAlign = 'left';
      centerTexture.needsUpdate = true;
      return;
    }

    if (phase === 'AUCTION_COMPLETED' || roomStatus === 'completed') {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#34d399';
      ctx.font = 'bold 62px Inter, system-ui, sans-serif';
      ctx.fillText('AUCTION CONCLUDED', 800, 300);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 28px Inter, system-ui, sans-serif';
      ctx.fillText('Preserving All Squads — Entering Playing XI Selection', 800, 365);
      ctx.textAlign = 'left';
      centerTexture.needsUpdate = true;
      return;
    }

    if (!activeLot) {
      centerTexture.needsUpdate = true;
      return;
    }

    const p = activeLot.player;
    const leadingFranchise =
      activeLot.highestBidderSlot !== null ? franchises[activeLot.highestBidderSlot] : null;

    // Large Player Photo Frame (Left)
    ctx.fillStyle = '#0c1a38';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 4;
    ctx.fillRect(54, 118, 280, 344);
    ctx.strokeRect(54, 118, 280, 344);

    if (loadedPhoto) {
      // Aspect-preserving cover crop
      const targetRatio = 272 / 336;
      const imgRatio = loadedPhoto.width / (loadedPhoto.height || 1);
      let sx = 0,
        sy = 0,
        sw = loadedPhoto.width,
        sh = loadedPhoto.height;
      if (imgRatio > targetRatio) {
        sw = loadedPhoto.height * targetRatio;
        sx = (loadedPhoto.width - sw) / 2;
      } else {
        sh = loadedPhoto.width / targetRatio;
        sy = Math.max(0, (loadedPhoto.height - sh) * 0.2); // bias slightly toward face/top
      }
      ctx.drawImage(loadedPhoto, sx, sy, sw, sh, 58, 122, 272, 336);
    } else {
      drawNeutralSilhouette(ctx, 58, 122, 272, 300);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 18px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('NO LICENSED PHOTO', 194, 444);
      ctx.textAlign = 'left';
    }

    // Role, Country & Set Badges
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(366, 118, 108, 44);
    ctx.fillStyle = '#090d16';
    ctx.font = 'bold 24px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.role, 420, 148);

    const countryText =
      p.nationality === 'Unknown'
        ? 'NATIONALITY UNKNOWN (OVERSEAS-RESTRICTED)'
        : p.isOverseas
          ? `OVERSEAS • ${p.nationality.toUpperCase()}`
          : p.nationality.toUpperCase();
    ctx.font = 'bold 21px Inter, system-ui, sans-serif';
    const countryBoxW = Math.min(470, Math.max(140, Math.ceil(ctx.measureText(countryText).width) + 32));
    ctx.fillStyle = p.nationality === 'Unknown' ? '#64748b' : p.isOverseas ? '#0ea5e9' : '#10b981';
    ctx.fillRect(488, 118, countryBoxW, 44);
    ctx.fillStyle = '#090d16';
    ctx.fillText(countryText, 488 + countryBoxW / 2, 148);

    // Set Badge
    const setLabel = (AUCTION_SET_LABELS[p.auctionSet] ?? p.auctionSet).toUpperCase();
    ctx.font = '700 18px Inter, system-ui, sans-serif';
    const setW = Math.min(300, Math.ceil(ctx.measureText(setLabel).width) + 28);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(488 + countryBoxW + 14, 118, setW, 44);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(setLabel, 488 + countryBoxW + 14 + setW / 2, 147);
    ctx.textAlign = 'left';

    // Custom Rating Card (Top Right)
    const effectiveRating =
      auctionMode === 'prime_legends' ? p.rating.primeRating : p.rating.overallRating;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.fillRect(1316, 118, 228, 128);
    ctx.strokeRect(1316, 118, 228, 128);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 16px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(auctionMode === 'prime_legends' ? 'PRIME RATING' : 'CUSTOM RATING', 1430, 144);
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 48px Inter, system-ui, sans-serif';
    ctx.fillText(`${effectiveRating}/100`, 1430, 198);
    ctx.fillStyle = p.rating.confidence === 'high' ? '#34d399' : p.rating.confidence === 'medium' ? '#fbbf24' : '#f87171';
    ctx.font = '700 15px Inter, system-ui, sans-serif';
    ctx.fillText(
      p.rating.isManualRatingOverride && p.rating.statisticalRatings
        ? `OVERRIDE • STAT ${p.rating.statisticalRatings.overallRating}/100`
        : `${p.rating.confidence.toUpperCase()} CONFIDENCE`,
      1430,
      230,
      210
    );
    ctx.textAlign = 'left';

    // Player Full Name & Styles (clamped font size for long names)
    ctx.fillStyle = '#ffffff';
    ctx.font = p.fullName.length > 22 ? 'bold 44px Inter, system-ui, sans-serif' : 'bold 52px Inter, system-ui, sans-serif';
    ctx.fillText(p.fullName, 366, 222, 920);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 23px Inter, system-ui, sans-serif';
    const bioPieces = [p.battingStyle, p.bowlingStyle];
    if (p.age) bioPieces.push(`Age ${p.age}`);
    if (p.previousFranchises.length > 0) bioPieces.push(`Teams: ${p.previousFranchises.slice(0, 4).join(', ')}`);
    ctx.fillText(bioPieces.join('  •  '), 366, 260, 920);

    // Major Batting or Bowling Statistics Box
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(366, 276, 1178, 60);
    const cs = p.careerStats;
    let statText = '';
    if (cs.matches === 0) {
      const latestAuc = p.historicalAuctions[0];
      statText = latestAuc
        ? `No Recorded Matches in Imported 2016–2026 Dataset • Auction Pool ${latestAuc.year} (${latestAuc.status.toUpperCase()})`
        : 'No Recorded Matches in Imported 2016–2026 Dataset';
    } else if (p.role === 'BOWL') {
      statText = `IPL 16–26: ${cs.matches} M  •  ${cs.wickets} Wkts  •  Econ ${cs.economyRate ?? '-'}  •  Avg ${cs.bowlingAvg ?? '-'}  •  SR ${cs.bowlingStrikeRate ?? '-'}  •  BBI ${cs.bestBowlingDisplay ?? '-'}`;
    } else if (p.role === 'AR') {
      statText = `IPL 16–26: ${cs.matches} M  •  ${cs.runs} Runs (Avg ${cs.battingAvg ?? '-'}, SR ${cs.strikeRate ?? '-'})  •  ${cs.wickets} Wkts (Econ ${cs.economyRate ?? '-'})`;
    } else {
      statText = `IPL 16–26: ${cs.matches} M  •  ${cs.runs} Runs  •  Avg ${cs.battingAvg ?? '-'}  •  SR ${cs.strikeRate ?? '-'}  •  50/100: ${cs.fifties}/${cs.hundreds}  •  HS ${cs.highestScore ?? '-'}${cs.highestScoreNotOut ? '*' : ''}`;
    }
    ctx.fillStyle = '#93c5fd';
    ctx.font = '700 22px Inter, system-ui, sans-serif';
    ctx.fillText(statText, 384, 314, 1142);

    // Base Price & Current Bid Panels
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fillRect(366, 352, 310, 110);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 20px Inter, system-ui, sans-serif';
    ctx.fillText('FANTASY BASE PRICE', 388, 386);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px Inter, system-ui, sans-serif';
    ctx.fillText(formatInrLakhs(activeLot.basePriceLakhs), 388, 438);

    ctx.fillStyle = leadingFranchise ? leadingFranchise.config.primaryColor : 'rgba(15, 23, 42, 0.92)';
    ctx.fillRect(696, 352, 848, 110);
    if (leadingFranchise) {
      drawFranchiseBadgeOrLogo(
        ctx,
        leadingFranchise.config,
        leadingLogo.image,
        712,
        367,
        80,
        80
      );
      const leadInk = getReadableTextColor(leadingFranchise.config.primaryColor);
      ctx.fillStyle = leadInk === '#090d16' ? 'rgba(9, 13, 22, 0.84)' : 'rgba(255,255,255,0.9)';
      ctx.font = '700 20px Inter, system-ui, sans-serif';
      ctx.fillText(
        `LEADING BID • ${leadingFranchise.config.code} (${leadingFranchise.config.name.toUpperCase()})`,
        812,
        388,
        716
      );
      ctx.fillStyle = leadInk;
      ctx.font = 'bold 46px Inter, system-ui, sans-serif';
      ctx.fillText(
        activeLot.currentBidLakhs !== null ? formatInrLakhs(activeLot.currentBidLakhs) : 'AWAITING OPENING BID',
        812,
        440,
        716
      );
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = '700 20px Inter, system-ui, sans-serif';
      ctx.fillText('CURRENT BID', 724, 386);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 48px Inter, system-ui, sans-serif';
      ctx.fillText(
        activeLot.currentBidLakhs !== null ? formatInrLakhs(activeLot.currentBidLakhs) : 'AWAITING OPENING BID',
        724,
        440
      );
    }

    // Bottom Hammer / Sold Franchise Celebration Banner
    if (activeLot.status === 'sold' || activeLot.status === 'unsold') {
      const isSold = activeLot.status === 'sold';
      const winFranchise =
        isSold && activeLot.winningSlotIndex !== null
          ? franchises[activeLot.winningSlotIndex]
          : null;
      const bannerBg = winFranchise ? winFranchise.config.primaryColor : isSold ? '#059669' : '#dc2626';
      const bannerText = winFranchise ? getReadableTextColor(bannerBg) : '#ffffff';

      ctx.fillStyle = bannerBg;
      ctx.fillRect(54, 496, 1490, 128);
      if (winFranchise) {
        ctx.strokeStyle = winFranchise.config.secondaryColor;
        ctx.lineWidth = 4;
        ctx.strokeRect(56, 498, 1486, 124);
        drawFranchiseBadgeOrLogo(ctx, winFranchise.config, winningLogo.image, 76, 514, 92, 92);
      }

      ctx.fillStyle = bannerText;
      ctx.textAlign = winFranchise ? 'left' : 'center';
      ctx.font = 'bold 46px Inter, system-ui, sans-serif';
      const label =
        isSold && lastOutcome?.winningFranchiseName && lastOutcome.finalPriceLakhs
          ? `SOLD TO ${lastOutcome.winningFranchiseName.toUpperCase()} (${lastOutcome.winningFranchiseCode ?? ''}) — ${formatInrLakhs(lastOutcome.finalPriceLakhs)}`
          : 'PLAYER UNSOLD';
      ctx.fillText(label, winFranchise ? 192 : 800, 576, winFranchise ? 1320 : 1440);
      ctx.textAlign = 'left';
    } else {
      ctx.fillStyle = 'rgba(8, 15, 34, 0.95)';
      ctx.fillRect(54, 496, 1490, 128);
      ctx.fillStyle = remainingSeconds <= 4 ? '#f87171' : '#fbbf24';
      ctx.font = 'bold 46px Inter, system-ui, sans-serif';
      ctx.fillText(
        roomStatus === 'paused' ? 'AUCTION PAUSED' : `HAMMER CLOCK: ${remainingSeconds}s`,
        92,
        578
      );
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 20px Inter, system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(p.rating.disclaimer, 1514, 574, 820);
      ctx.textAlign = 'left';
    }

    centerTexture.needsUpdate = true;
  }, [
    centerCanvas,
    centerTexture,
    ledScale,
    loadedPhoto,
    leadingLogo.image,
    winningLogo.image,
    allTeamLogos,
    roomName,
    roomStatus,
    phase,
    auctionMode,
    totalLotsCount,
    ceremony,
    activeLot,
    lastOutcome,
    franchises,
    remainingSeconds,
    lineups,
    finalResults,
  ]);

  const wingAngles = useMemo(() => [-0.75, -0.555, -0.36, 0.36, 0.555, 0.75], []);
  const arcRadius = 21;
  const arcCenterZ = 6.2;

  return (
    <group>
      <group position={[0, 3.65, -14.7]}>
        <mesh>
          <boxGeometry args={[10.8, 4.75, 0.26]} />
          <meshStandardMaterial color="#0f172a" metalness={0.75} roughness={0.28} />
        </mesh>
        <mesh position={[0, 0, 0.145]}>
          <planeGeometry args={[10.45, 4.45]} />
          <meshBasicMaterial map={centerTexture} toneMapped={false} />
        </mesh>
      </group>

      {wingAngles.map((ang, idx) => {
        const px = Math.sin(ang) * arcRadius;
        const pz = arcCenterZ - Math.cos(ang) * arcRadius;
        return (
          <group key={idx} position={[px, 3.65, pz]} rotation={[0, -ang, 0]}>
            <mesh>
              <boxGeometry args={[3.9, 4.75, 0.24]} />
              <meshStandardMaterial color="#0f172a" metalness={0.75} roughness={0.28} />
            </mesh>
            <mesh position={[0, 0, 0.135]}>
              <planeGeometry args={[3.72, 4.45]} />
              <meshBasicMaterial map={wingTexture} toneMapped={false} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
