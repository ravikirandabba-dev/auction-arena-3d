import { describe, expect, it } from 'vitest';
import {
  calculateMaxAllowedBidLakhs,
  formatInrLakhs,
  getBidIncrementLakhs,
  getNextBidAmountLakhs,
} from '../currency.js';
import { INITIAL_PURSE_LAKHS } from '../constants.js';

describe('integer currency math', () => {
  it('formats lakhs and crores accurately without floats', () => {
    expect(formatInrLakhs(20)).toBe('₹20 L');
    expect(formatInrLakhs(100)).toBe('₹1 Cr');
    expect(formatInrLakhs(155)).toBe('₹1.55 Cr');
    expect(formatInrLakhs(13000)).toBe('₹130 Cr');
  });

  it('computes tiered bid increments correctly', () => {
    expect(getBidIncrementLakhs(50)).toBe(5);
    expect(getBidIncrementLakhs(95)).toBe(5);
    expect(getBidIncrementLakhs(100)).toBe(10);
    expect(getBidIncrementLakhs(190)).toBe(10);
    expect(getBidIncrementLakhs(200)).toBe(20);
    expect(getBidIncrementLakhs(480)).toBe(20);
    expect(getBidIncrementLakhs(500)).toBe(25);
    expect(getNextBidAmountLakhs(null, 150)).toBe(150);
    expect(getNextBidAmountLakhs(150, 150)).toBe(160);
  });

  it('reserves minimum squad purse so franchise cannot overspend', () => {
    // 13,000L purse, 0 players, min squad 18, min base 20L -> reserve 17 * 20 = 340L
    expect(calculateMaxAllowedBidLakhs(INITIAL_PURSE_LAKHS, 0, 18, 20)).toBe(12660);
    // 17 players already bought, 1 slot left -> 0 reserve needed
    expect(calculateMaxAllowedBidLakhs(500, 17, 18, 20)).toBe(500);
  });
});
