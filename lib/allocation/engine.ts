// lib/allocation/engine.ts
// Asset allocation engine — pure rule-based math, NO AI
// PRD Section 7.3

export type TimeHorizon = "LT2" | "2TO5" | "5TO10" | "GT10";

export type AllocationConstraints = {
  capitalUSD: number;
  timeHorizon: TimeHorizon;
  excludedAssets: string[]; // e.g. ["Commodities", "Real Estate"]
  esgOnly: boolean;
};

export type AllocationResult = {
  equityPct: number; // 0–100
  bondPct: number;   // 0–100
  altPct: number;    // 0–100 (Real Estate + Commodities split)
  realEstatePct: number;
  commoditiesPct: number;
  cashPct: number;
};

export type AllocationEdit = {
  equityPct: number;
  bondPct: number;
  realEstatePct: number;
  commoditiesPct: number;
  cashPct: number;
};

const EQUITY_BASE = 20;
const EQUITY_MULTIPLIER = 0.7;
const BOND_BASE = 70;
const BOND_MULTIPLIER = 0.55;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Compute raw allocation from risk score (0–100) before constraint adjustments.
 */
function computeRawAllocation(riskScore: number): {
  equityPct: number;
  bondPct: number;
  altPct: number;
} {
  const equityPct = EQUITY_BASE + riskScore * EQUITY_MULTIPLIER;
  const bondPct = BOND_BASE - riskScore * BOND_MULTIPLIER;
  const altPct = 100 - equityPct - bondPct;
  return { equityPct, bondPct, altPct };
}

/**
 * Splits altPct into Real Estate, Commodities, Cash allocations.
 * By default: Real Estate 40%, Commodities 40%, Cash 20% of altPct.
 */
function splitAlternatives(
  altPct: number,
  excludeRealEstate: boolean,
  excludeCommodities: boolean
): { realEstatePct: number; commoditiesPct: number; cashPct: number } {
  if (altPct <= 0) {
    return { realEstatePct: 0, commoditiesPct: 0, cashPct: 0 };
  }

  let realEstate = 0.4;
  let commodities = 0.4;
  let cash = 0.2;

  if (excludeRealEstate && excludeCommodities) {
    cash = 1.0;
    realEstate = 0;
    commodities = 0;
  } else if (excludeRealEstate) {
    commodities = 0.7;
    cash = 0.3;
    realEstate = 0;
  } else if (excludeCommodities) {
    realEstate = 0.7;
    cash = 0.3;
    commodities = 0;
  }

  return {
    realEstatePct: round2(altPct * realEstate),
    commoditiesPct: round2(altPct * commodities),
    cashPct: round2(altPct * cash),
  };
}

/**
 * Compute base allocation from risk score and apply all PRD constraints.
 */
export function computeAllocation(
  riskScore: number,
  constraints: AllocationConstraints
): AllocationResult {
  let { equityPct, bondPct, altPct } = computeRawAllocation(riskScore);

  // Constraint: if altPct < 0 → clamp to 0, add remainder to bonds
  if (altPct < 0) {
    bondPct += altPct; // altPct is negative, so this reduces bonds slightly
    altPct = 0;
  }

  // Constraint: capital < $5,000 → no alternatives (not meaningful to diversify)
  if (constraints.capitalUSD < 5000) {
    bondPct += altPct;
    altPct = 0;
  }

  // Constraint: time horizon < 2 years → cap equity at 40%
  if (constraints.timeHorizon === "LT2") {
    if (equityPct > 40) {
      const excess = equityPct - 40;
      equityPct = 40;
      bondPct += excess;
    }
  }

  // Normalize to ensure sum = 100
  const total = equityPct + bondPct + altPct;
  if (Math.abs(total - 100) > 0.01) {
    bondPct += 100 - total;
  }

  // Clamp all to [0, 100]
  equityPct = clamp(round2(equityPct), 0, 100);
  bondPct = clamp(round2(bondPct), 0, 100);
  altPct = clamp(round2(altPct), 0, 100);

  // Handle asset exclusions
  const excludeRealEstate = constraints.excludedAssets
    .map((a) => a.toLowerCase())
    .includes("real estate");
  const excludeCommodities = constraints.excludedAssets
    .map((a) => a.toLowerCase())
    .includes("commodities");

  const { realEstatePct, commoditiesPct, cashPct } = splitAlternatives(
    altPct,
    excludeRealEstate,
    excludeCommodities
  );

  return {
    equityPct,
    bondPct,
    altPct,
    realEstatePct,
    commoditiesPct,
    cashPct,
  };
}

/**
 * Adjusts a user-edited allocation to maintain 100% total.
 * When one slider changes, the remainder is redistributed proportionally to others.
 * @param edited - the new values the user set
 * @param changed - which key the user just changed
 */
export function adjustAllocation(
  edited: AllocationEdit,
  changed: keyof AllocationEdit
): AllocationEdit {
  const changedValue = clamp(edited[changed], 0, 100);
  const remaining = 100 - changedValue;

  const otherKeys = (
    ["equityPct", "bondPct", "realEstatePct", "commoditiesPct", "cashPct"] as const
  ).filter((k) => k !== changed);

  const otherTotal = otherKeys.reduce((sum, k) => sum + edited[k], 0);

  const result: AllocationEdit = { ...edited, [changed]: changedValue };

  if (otherTotal === 0) {
    // Distribute evenly
    const share = round2(remaining / otherKeys.length);
    for (const key of otherKeys) {
      result[key] = share;
    }
  } else {
    // Distribute proportionally
    for (const key of otherKeys) {
      result[key] = round2((edited[key] / otherTotal) * remaining);
    }
  }

  // Fix any floating point drift
  const newTotal = Object.values(result).reduce((a, b) => a + b, 0);
  if (Math.abs(newTotal - 100) > 0.01) {
    const lastKey = otherKeys[otherKeys.length - 1];
    result[lastKey] = round2(result[lastKey] + (100 - newTotal));
  }

  return result;
}

/**
 * Validates that allocation percentages sum to 100 within a small tolerance.
 */
export function validateAllocationTotal(allocation: AllocationEdit): boolean {
  const total = Object.values(allocation).reduce((a, b) => a + b, 0);
  return Math.abs(total - 100) < 0.1;
}

/**
 * Maps AllocationResult to AllocationEdit for user display.
 */
export function allocationToEdit(result: AllocationResult): AllocationEdit {
  return {
    equityPct: result.equityPct,
    bondPct: result.bondPct,
    realEstatePct: result.realEstatePct,
    commoditiesPct: result.commoditiesPct,
    cashPct: result.cashPct,
  };
}
