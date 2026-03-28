// lib/portfolio/metrics.ts
// Portfolio math — expected return, variance, Sharpe ratio
// PRD Section 7.6 — NO AI, pure mathematical formulas

import { PrismaClient } from "@prisma/client";

const RISK_FREE_RATE = 0.045; // 4.5% US T-bill rate — hardcoded per PRD

export type HoldingInput = {
  ticker: string;
  weight: number; // fraction of portfolio (0–1), must sum to 1
  historicalAnnualReturn: number;
  historicalVolatility: number;
};

export type CorrelationMatrix = Map<string, Map<string, number>>;

export type MetricsResult = {
  expectedReturn: number;    // annualized expected return (fraction)
  portfolioVolatility: number; // annualized standard deviation (fraction)
  portfolioVariance: number;
  sharpeRatio: number;
  sharpeLabel: "Below average" | "Good" | "Excellent";
  expectedReturnPct: string;  // formatted: "8.12%"
  volatilityPct: string;      // formatted: "±12.34%"
  sharpeDisplay: string;      // formatted: "1.23"
};

/**
 * Rounds a number to at most 4 decimal places.
 */
function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Computes portfolio expected return.
 * expectedReturn = Σ (weight_i × historicalAnnualReturn_i)
 */
export function computeExpectedReturn(holdings: HoldingInput[]): number {
  const result = holdings.reduce((sum, h) => sum + h.weight * h.historicalAnnualReturn, 0);
  return round4(result);
}

/**
 * Fetches the correlation between two ETF tickers.
 * Checks both (A, B) and (B, A) ordering.
 * Falls back to 1.0 if same ticker, 0.3 if not found (per PRD default).
 */
function getCorrelation(
  matrix: CorrelationMatrix,
  tickerA: string,
  tickerB: string
): number {
  if (tickerA === tickerB) return 1.0;
  return (
    matrix.get(tickerA)?.get(tickerB) ??
    matrix.get(tickerB)?.get(tickerA) ??
    0.3 // PRD default for unknown pairs
  );
}

/**
 * Computes portfolio variance using the full covariance formula.
 * portfolioVariance = Σ_i Σ_j (weight_i × weight_j × vol_i × vol_j × corr_ij)
 */
export function computePortfolioVariance(
  holdings: HoldingInput[],
  correlationMatrix: CorrelationMatrix
): number {
  let variance = 0;
  for (const hi of holdings) {
    for (const hj of holdings) {
      const corr = getCorrelation(correlationMatrix, hi.ticker, hj.ticker);
      variance += hi.weight * hj.weight * hi.historicalVolatility * hj.historicalVolatility * corr;
    }
  }
  return round4(variance);
}

/**
 * Computes portfolio volatility (standard deviation).
 */
export function computePortfolioVolatility(variance: number): number {
  return round4(Math.sqrt(variance));
}

/**
 * Computes Sharpe ratio.
 * sharpeRatio = (expectedReturn - riskFreeRate) / portfolioVolatility
 */
export function computeSharpeRatio(
  expectedReturn: number,
  portfolioVolatility: number
): number {
  if (portfolioVolatility === 0) return 0;
  return round4((expectedReturn - RISK_FREE_RATE) / portfolioVolatility);
}

function getSharpeLabel(sharpe: number): "Below average" | "Good" | "Excellent" {
  if (sharpe < 1) return "Below average";
  if (sharpe <= 2) return "Good";
  return "Excellent";
}

/**
 * Loads the ETF correlation matrix from the database into a fast lookup Map.
 */
export async function loadCorrelationMatrix(prisma: PrismaClient): Promise<CorrelationMatrix> {
  const rows = await prisma.eTFCorrelation.findMany();
  const matrix = new Map<string, Map<string, number>>();

  for (const row of rows) {
    if (!matrix.has(row.etfTickerA)) matrix.set(row.etfTickerA, new Map());
    if (!matrix.has(row.etfTickerB)) matrix.set(row.etfTickerB, new Map());

    const corr = Number(row.correlation);
    matrix.get(row.etfTickerA)!.set(row.etfTickerB, corr);
    matrix.get(row.etfTickerB)!.set(row.etfTickerA, corr);
  }

  return matrix;
}

/**
 * Computes all portfolio metrics in one call.
 * Holdings weights must sum to approximately 1.0.
 */
export function computePortfolioMetrics(
  holdings: HoldingInput[],
  correlationMatrix: CorrelationMatrix
): MetricsResult {
  const expectedReturn = computeExpectedReturn(holdings);
  const portfolioVariance = computePortfolioVariance(holdings, correlationMatrix);
  const portfolioVolatility = computePortfolioVolatility(portfolioVariance);
  const sharpeRatio = computeSharpeRatio(expectedReturn, portfolioVolatility);

  return {
    expectedReturn,
    portfolioVolatility,
    portfolioVariance,
    sharpeRatio,
    sharpeLabel: getSharpeLabel(sharpeRatio),
    expectedReturnPct: `${(expectedReturn * 100).toFixed(2)}%`,
    volatilityPct: `±${(portfolioVolatility * 100).toFixed(2)}%`,
    sharpeDisplay: sharpeRatio.toFixed(2),
  };
}

/**
 * Recalculates per-holding metrics after a price update.
 */
export type HoldingMetrics = {
  currentValue: number;
  gainLoss: number;
  returnPct: number;
  currentWeight: number;
};

export function computeHoldingMetrics(
  units: number,
  currentPrice: number,
  averagePurchasePrice: number,
  totalPortfolioValue: number
): HoldingMetrics {
  const currentValue = round4(units * currentPrice);
  const costBasis = units * averagePurchasePrice;
  const gainLoss = round4(currentValue - costBasis);
  const returnPct = costBasis === 0 ? 0 : round4(gainLoss / costBasis);
  const currentWeight = totalPortfolioValue === 0 ? 0 : round4(currentValue / totalPortfolioValue);

  return { currentValue, gainLoss, returnPct, currentWeight };
}

/**
 * Computes total portfolio value and return metrics.
 */
export type PortfolioTotals = {
  totalValue: number;
  totalGainLoss: number;
  totalReturnPct: number;
};

export function computePortfolioTotals(
  holdingValues: number[],
  virtualCash: number,
  initialCapital: number
): PortfolioTotals {
  const holdingsTotal = holdingValues.reduce((sum, v) => sum + v, 0);
  const totalValue = round4(holdingsTotal + virtualCash);
  const totalGainLoss = round4(totalValue - initialCapital);
  const totalReturnPct = initialCapital === 0 ? 0 : round4(totalGainLoss / initialCapital);

  return { totalValue, totalGainLoss, totalReturnPct };
}
