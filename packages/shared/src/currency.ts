/**
 * Integer-only currency utilities in Lakhs INR.
 * 1 Crore = 100 Lakhs. 130 Crore = 13,000 Lakhs.
 */

export function assertIntegerLakhs(value: number, label = 'amount'): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Invalid integer Lakhs for ${label}: ${value}`);
  }
}

export function formatInrLakhs(lakhs: number): string {
  assertIntegerLakhs(lakhs, 'formatInrLakhs');
  if (lakhs >= 100) {
    const crores = Math.floor(lakhs / 100);
    const remainder = lakhs % 100;
    if (remainder === 0) {
      return `₹${crores} Cr`;
    }
    const padded = remainder.toString().padStart(2, '0');
    return `₹${crores}.${padded} Cr`;
  }
  return `₹${lakhs} L`;
}

export function getBidIncrementLakhs(currentAmountLakhs: number): number {
  assertIntegerLakhs(currentAmountLakhs, 'currentAmountLakhs');
  if (currentAmountLakhs < 100) return 5;
  if (currentAmountLakhs < 200) return 10;
  if (currentAmountLakhs < 500) return 20;
  return 25;
}

export function getNextBidAmountLakhs(
  currentHighestBidLakhs: number | null,
  basePriceLakhs: number
): number {
  assertIntegerLakhs(basePriceLakhs, 'basePriceLakhs');
  if (currentHighestBidLakhs === null) {
    return basePriceLakhs;
  }
  assertIntegerLakhs(currentHighestBidLakhs, 'currentHighestBidLakhs');
  return currentHighestBidLakhs + getBidIncrementLakhs(currentHighestBidLakhs);
}

/**
 * Computes maximum legal bid for a franchise while reserving enough Lakhs
 * to reach minSquadSize at minBasePriceLakhs for remaining unfilled slots.
 */
export function calculateMaxAllowedBidLakhs(
  purseRemainingLakhs: number,
  currentSquadCount: number,
  minSquadSize: number,
  minBasePriceLakhs: number
): number {
  assertIntegerLakhs(purseRemainingLakhs, 'purseRemainingLakhs');
  assertIntegerLakhs(minBasePriceLakhs, 'minBasePriceLakhs');
  const slotsNeededAfterThisBuy = Math.max(0, minSquadSize - currentSquadCount - 1);
  const reserveRequired = slotsNeededAfterThisBuy * minBasePriceLakhs;
  return Math.max(0, purseRemainingLakhs - reserveRequired);
}
