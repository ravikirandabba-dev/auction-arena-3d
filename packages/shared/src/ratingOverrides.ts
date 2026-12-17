import type { PlayerProfile, PlayerRole } from './types.js';

export interface SharedManualRatingOverride {
  playerId: string;
  playerName: string;
  overallRating: number;
  careerRating: number;
  primeRating: number;
  preserveBasePriceLakhs?: number;
  disclaimer: string;
}

/**
 * Persistent manual game-rating overrides mirrored cleanly at runtime.
 * Only custom game rating fields are overridden; verified historical stats,
 * role, nationality, photo, and base price are strictly preserved.
 */
export const MANUAL_RATING_OVERRIDES: Readonly<Record<string, SharedManualRatingOverride>> = {
  '4a8a2e3b': {
    playerId: '4a8a2e3b',
    playerName: 'MS Dhoni',
    overallRating: 91,
    careerRating: 91,
    primeRating: 91,
    preserveBasePriceLakhs: 125,
    disclaimer:
      'Custom Manual Game Rating Override (91/100; Statistical Rating: 79/100 — Not an Official IPL Rating)',
  },
};

export const MANUAL_ROLE_OVERRIDES: Readonly<Record<string, PlayerRole>> = {
  '4a8a2e3b': 'WK', // MS Dhoni
  b17e2f24: 'WK', // KL Rahul
  '1c17e270': 'WK', // Robin Uthappa
  '989889ff': 'WK', // Josh Inglis
  '9d430b40': 'AR', // Sunil Narine
};

export function applyManualRatingOverride(player: PlayerProfile): PlayerProfile {
  const roleOverride = MANUAL_ROLE_OVERRIDES[player.id];
  const override = MANUAL_RATING_OVERRIDES[player.id];
  if (!override && !roleOverride) return player;

  const alreadyRatingApplied =
    !override ||
    (player.rating.isManualRatingOverride &&
      player.rating.overallRating === override.overallRating &&
      player.rating.careerRating === override.careerRating &&
      player.rating.primeRating === override.primeRating);
  const alreadyRoleApplied = !roleOverride || player.role === roleOverride;

  if (alreadyRatingApplied && alreadyRoleApplied) return player;

  return {
    ...player,
    role: roleOverride ?? player.role,
    basePriceLakhs: override?.preserveBasePriceLakhs ?? player.basePriceLakhs,
    rating: override
      ? {
          ...player.rating,
          statisticalRatings: player.rating.statisticalRatings ?? {
            careerRating: player.rating.careerRating,
            primeRating: player.rating.primeRating,
            overallRating: player.rating.overallRating,
          },
          careerRating: override.careerRating,
          primeRating: override.primeRating,
          overallRating: override.overallRating,
          isManualRatingOverride: true,
          disclaimer: override.disclaimer,
        }
      : player.rating,
  };
}
