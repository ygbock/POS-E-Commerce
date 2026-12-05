import { CashDenominations } from '../types';

export interface CashBillDefinition {
  key: Exclude<keyof CashDenominations, 'coins'>;
  value: number;
}

const SLE_BILL_DEFINITIONS: CashBillDefinition[] = [
  { key: 'twenties', value: 20 },
  { key: 'tens', value: 10 },
  { key: 'fives', value: 5 },
  { key: 'twos', value: 2 },
  { key: 'ones', value: 1 },
];

const STANDARD_BILL_DEFINITIONS: CashBillDefinition[] = [
  { key: 'hundreds', value: 100 },
  { key: 'fifties', value: 50 },
  { key: 'twenties', value: 20 },
  { key: 'tens', value: 10 },
  { key: 'fives', value: 5 },
  { key: 'ones', value: 1 },
];

export function getBillDefinitionsForCurrency(currencyCode?: string): CashBillDefinition[] {
  if (currencyCode?.toUpperCase() === 'SLE') {
    return SLE_BILL_DEFINITIONS;
  }
  return STANDARD_BILL_DEFINITIONS;
}

export function createEmptyDenominations(): CashDenominations {
  return {
    hundreds: 0,
    fifties: 0,
    twenties: 0,
    tens: 0,
    fives: 0,
    twos: 0,
    ones: 0,
    coins: 0,
  };
}

export function computeDenominationSum(denominations: Partial<CashDenominations> | undefined): number {
  if (!denominations) return 0;
  return (
    (Number(denominations.hundreds) || 0) * 100 +
    (Number(denominations.fifties) || 0) * 50 +
    (Number(denominations.twenties) || 0) * 20 +
    (Number(denominations.tens) || 0) * 10 +
    (Number(denominations.fives) || 0) * 5 +
    (Number(denominations.twos) || 0) * 2 +
    (Number(denominations.ones) || 0) * 1 +
    (parseFloat(String(denominations.coins ?? 0)) || 0)
  );
}
