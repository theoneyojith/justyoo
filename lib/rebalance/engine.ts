// lib/rebalance/engine.ts
// Rebalancing logic — drift detection, plan generation, validation
// PRD Section 7.9 — NO AI, rule-based

const DEFAULT_THRESHOLD = 0.05; // 5% per PRD

export type HoldingSnapshot = {
  ticker: string;
  targetWeight: number;  // fraction (0–1)
  currentWeight: number; // fraction (0–1)
  currentValue: number;  // USD
  units: number;
  currentPrice: number;
};

export type DriftResult = {
  ticker: string;
  targetWeight: number;
  currentWeight: number;
  drift: number; // currentWeight - targetWeight (positive = overweight)
  driftPct: string; // e.g. "+2.3%"
  requiresRebalance: boolean;
};

export type TradePlan = {
  ticker: string;
  action: "BUY" | "SELL";
  dollarAmount: number;
  estimatedUnits: number;
  currentPrice: number;
  currentWeight: number;
  targetWeight: number;
};

export type RebalancePlan = {
  trades: TradePlan[];
  sellsFirst: TradePlan[]; // sells sorted first (must execute before buys)
  buysSecond: TradePlan[];
  totalSellValue: number;
  totalBuyValue: number;
  hasImbalance: boolean;
  imbalanceNote?: string;
};

export type ValidationResult = {
  valid: boolean;
  errors: string[];
  cashAfterSells: number;
  cashNeededForBuys: number;
};

/**
 * Computes drift for each holding.
 */
export function computeDrift(
  holdings: HoldingSnapshot[],
  threshold: number = DEFAULT_THRESHOLD
): DriftResult[] {
  return holdings.map((h) => {
    const drift = h.currentWeight - h.targetWeight;
    const sign = drift >= 0 ? "+" : "";
    return {
      ticker: h.ticker,
      targetWeight: h.targetWeight,
      currentWeight: h.currentWeight,
      drift,
      driftPct: `${sign}${(drift * 100).toFixed(2)}%`,
      requiresRebalance: Math.abs(drift) > threshold,
    };
  });
}

/**
 * Generates a buy/sell rebalancing plan from drift results.
 * Only includes holdings that exceed the drift threshold.
 * Sorts SELLs before BUYs per PRD ("run SELLs before BUYs").
 */
export function generateRebalancePlan(
  driftResults: DriftResult[],
  totalPortfolioValue: number
): RebalancePlan {
  const trades: TradePlan[] = [];

  // We need prices per ticker — passed as part of DriftResult via holdings
  // But we need currentPrice, which isn't in DriftResult. We need the snapshot.
  // This is intentional: caller should pass as extended type via the overloaded version.
  // For this function, we calculate dollar amounts from weights.

  for (const result of driftResults) {
    if (!result.requiresRebalance) continue;

    // drift_i > 0 → overweight → SELL
    // drift_i < 0 → underweight → BUY
    const dollarAmount = Math.abs(result.drift) * totalPortfolioValue;
    const action: "BUY" | "SELL" = result.drift > 0 ? "SELL" : "BUY";

    trades.push({
      ticker: result.ticker,
      action,
      dollarAmount: Math.round(dollarAmount * 100) / 100,
      estimatedUnits: 0, // filled in by generateRebalancePlanWithPrices
      currentPrice: 0,
      currentWeight: result.currentWeight,
      targetWeight: result.targetWeight,
    });
  }

  const sells = trades.filter((t) => t.action === "SELL");
  const buys = trades.filter((t) => t.action === "BUY");

  const totalSellValue = sells.reduce((sum, t) => sum + t.dollarAmount, 0);
  const totalBuyValue = buys.reduce((sum, t) => sum + t.dollarAmount, 0);
  const imbalance = Math.abs(totalSellValue - totalBuyValue) > 1;

  return {
    trades: [...sells, ...buys],
    sellsFirst: sells,
    buysSecond: buys,
    totalSellValue: Math.round(totalSellValue * 100) / 100,
    totalBuyValue: Math.round(totalBuyValue * 100) / 100,
    hasImbalance: imbalance,
    imbalanceNote: imbalance
      ? `Sell proceeds ($${totalSellValue.toFixed(2)}) and buy requirements ($${totalBuyValue.toFixed(2)}) differ — remaining cash stays as virtual cash.`
      : undefined,
  };
}

/**
 * Generates a plan with unit estimates, given current prices.
 */
export function generateRebalancePlanWithPrices(
  driftResults: DriftResult[],
  holdings: HoldingSnapshot[],
  totalPortfolioValue: number
): RebalancePlan {
  const priceMap = new Map<string, number>(
    holdings.map((h) => [h.ticker, h.currentPrice])
  );

  const trades: TradePlan[] = [];

  for (const result of driftResults) {
    if (!result.requiresRebalance) continue;

    const dollarAmount = Math.abs(result.drift) * totalPortfolioValue;
    const action: "BUY" | "SELL" = result.drift > 0 ? "SELL" : "BUY";
    const currentPrice = priceMap.get(result.ticker) ?? 1;
    const estimatedUnits = dollarAmount / currentPrice;

    trades.push({
      ticker: result.ticker,
      action,
      dollarAmount: Math.round(dollarAmount * 100) / 100,
      estimatedUnits: Math.round(estimatedUnits * 10000) / 10000,
      currentPrice,
      currentWeight: result.currentWeight,
      targetWeight: result.targetWeight,
    });
  }

  const sells = trades.filter((t) => t.action === "SELL");
  const buys = trades.filter((t) => t.action === "BUY");

  const totalSellValue = sells.reduce((sum, t) => sum + t.dollarAmount, 0);
  const totalBuyValue = buys.reduce((sum, t) => sum + t.dollarAmount, 0);
  const imbalance = Math.abs(totalSellValue - totalBuyValue) > 1;

  return {
    trades: [...sells, ...buys],
    sellsFirst: sells,
    buysSecond: buys,
    totalSellValue: Math.round(totalSellValue * 100) / 100,
    totalBuyValue: Math.round(totalBuyValue * 100) / 100,
    hasImbalance: imbalance,
    imbalanceNote: imbalance
      ? `Sell proceeds ($${totalSellValue.toFixed(2)}) and buy requirements ($${totalBuyValue.toFixed(2)}) differ.`
      : undefined,
  };
}

/**
 * Validates a rebalancing plan against current virtual cash.
 * SELLs are executed first, generating cash for BUYs.
 */
export function validatePlan(plan: RebalancePlan, virtualCash: number): ValidationResult {
  const errors: string[] = [];

  // Cash after all sells
  const cashAfterSells = virtualCash + plan.totalSellValue;
  const cashNeededForBuys = plan.totalBuyValue;

  if (cashNeededForBuys > cashAfterSells + 0.01) {
    errors.push(
      `Insufficient cash: Need $${cashNeededForBuys.toFixed(2)} for buys but only $${cashAfterSells.toFixed(2)} available after sells.`
    );
  }

  if (plan.trades.length === 0) {
    errors.push("No trades in rebalancing plan — portfolio may already be balanced within threshold.");
  }

  return {
    valid: errors.length === 0,
    errors,
    cashAfterSells: Math.round(cashAfterSells * 100) / 100,
    cashNeededForBuys: Math.round(cashNeededForBuys * 100) / 100,
  };
}

/**
 * Checks if a portfolio needs rebalancing at all.
 */
export function needsRebalancing(
  holdings: HoldingSnapshot[],
  threshold: number = DEFAULT_THRESHOLD
): boolean {
  return holdings.some((h) => Math.abs(h.currentWeight - h.targetWeight) > threshold);
}
