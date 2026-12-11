/** Odds conversions. Probabilities are 0-1; decimal odds include the stake. */

export function americanToDecimal(american: number): number {
  if (!Number.isFinite(american) || american === 0) return NaN;
  return american > 0 ? 1 + american / 100 : 1 + 100 / Math.abs(american);
}

export function decimalToAmerican(decimal: number): number {
  if (!Number.isFinite(decimal) || decimal <= 1) return NaN;
  return decimal >= 2
    ? Math.round((decimal - 1) * 100)
    : Math.round(-100 / (decimal - 1));
}

export function probToDecimal(p: number): number {
  return p > 0 ? 1 / p : NaN;
}

export function decimalToProb(decimal: number): number {
  return decimal > 0 ? 1 / decimal : NaN;
}

export function americanToProb(american: number): number {
  return decimalToProb(americanToDecimal(american));
}

export function probToAmerican(p: number): number {
  return decimalToAmerican(probToDecimal(p));
}

export function logit(p: number): number {
  const q = Math.min(Math.max(p, 1e-6), 1 - 1e-6);
  return Math.log(q / (1 - q));
}

export function invLogit(x: number): number {
  return 1 / (1 + Math.exp(-x));
}
