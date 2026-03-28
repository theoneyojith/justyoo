// lib/etf/selector.ts
// ETF selection engine — rule-based scoring, no AI
// PRD Section 7.4

import { PrismaClient, ETF } from "@prisma/client";

export type ETFWithScore = ETF & { selectionScore: number };

export type BucketSelection = {
  assetClass: string;
  etfs: ETFWithScore[];
  targetPct: number;
};

export type ETFWeightEntry = {
  ticker: string;
  name: string;
  assetClass: string;
  subCategory: string;
  weight: number; // 0–100, within its bucket
  absoluteWeight: number; // fraction of total portfolio (0–1)
};

export type AllocationWeights = {
  equityPct: number;
  bondPct: number;
  realEstatePct: number;
  commoditiesPct: number;
  cashPct: number;
};

/**
 * Compute ETF selection score per PRD formula:
 * selectionScore = (historicalReturn * 0.5) - (volatility * 0.3) - (expenseRatio * 0.2)
 */
export function computeETFSelectionScore(etf: ETF): number {
  const ret = Number(etf.historicalAnnualReturn);
  const vol = Number(etf.historicalVolatility);
  const exp = Number(etf.expenseRatio);
  return ret * 0.5 - vol * 0.3 - exp * 0.2;
}

/**
 * Maps asset class names to allocation percentages.
 */
function getAllocForClass(assetClass: string, weights: AllocationWeights): number {
  switch (assetClass) {
    case "Equities":
      return weights.equityPct;
    case "Bonds":
      return weights.bondPct;
    case "Real Estate":
      return weights.realEstatePct;
    case "Commodities":
      return weights.commoditiesPct;
    case "Cash":
      return weights.cashPct;
    default:
      return 0;
  }
}

/**
 * Selects the top 2–3 ETFs per asset class bucket based on selectionScore.
 * Applies ESG filter and sector/asset exclusions before ranking.
 */
export async function selectETFs(
  prisma: PrismaClient,
  weights: AllocationWeights,
  filters: {
    esgOnly: boolean;
    excludedAssets: string[];
    excludedSectors: string[];
  }
): Promise<BucketSelection[]> {
  const allETFs = await prisma.eTF.findMany();

  const assetClasses = ["Equities", "Bonds", "Real Estate", "Commodities", "Cash"];
  const excludedNormalized = filters.excludedAssets.map((a) => a.toLowerCase());

  const buckets: BucketSelection[] = [];

  for (const assetClass of assetClasses) {
    const targetPct = getAllocForClass(assetClass, weights);
    if (targetPct <= 0) continue;
    if (excludedNormalized.includes(assetClass.toLowerCase())) continue;

    let eligible = allETFs.filter((etf) => etf.assetClass === assetClass);

    // ESG filter
    if (filters.esgOnly) {
      eligible = eligible.filter((etf) => etf.esgEligible);
    }

    // Sector exclusions (match against subCategory)
    if (filters.excludedSectors.length > 0) {
      const excludedSectorsLower = filters.excludedSectors.map((s) => s.toLowerCase());
      eligible = eligible.filter(
        (etf) => !excludedSectorsLower.some((s) => etf.subCategory.toLowerCase().includes(s))
      );
    }

    // Score and sort
    const scored: ETFWithScore[] = eligible
      .map((etf) => ({ ...etf, selectionScore: computeETFSelectionScore(etf) }))
      .sort((a, b) => b.selectionScore - a.selectionScore);

    // Top 2–3 per bucket
    const topCount = assetClass === "Cash" ? 1 : scored.length >= 3 ? 3 : Math.min(2, scored.length);
    const topETFs = scored.slice(0, topCount);

    if (topETFs.length > 0) {
      buckets.push({ assetClass, etfs: topETFs, targetPct });
    }
  }

  return buckets;
}

/**
 * Converts bucket selections into flat ETF weight entries.
 * Within each bucket, weight is split equally by default.
 */
export function bucketsToWeightEntries(buckets: BucketSelection[]): ETFWeightEntry[] {
  const entries: ETFWeightEntry[] = [];

  for (const bucket of buckets) {
    const countInBucket = bucket.etfs.length;
    const equalShare = bucket.targetPct / countInBucket;

    for (const etf of bucket.etfs) {
      entries.push({
        ticker: etf.ticker,
        name: etf.name,
        assetClass: etf.assetClass,
        subCategory: etf.subCategory,
        weight: equalShare, // % of total portfolio
        absoluteWeight: equalShare / 100,
      });
    }
  }

  return entries;
}

/**
 * Validates that ETF weights within each asset class bucket sum to the bucket's target %.
 * Returns a map of { assetClass → error message | null }.
 */
export function validateWeights(
  entries: ETFWeightEntry[],
  weights: AllocationWeights
): Map<string, string | null> {
  const errors = new Map<string, string | null>();
  const assetClasses = ["Equities", "Bonds", "Real Estate", "Commodities", "Cash"];

  for (const assetClass of assetClasses) {
    const target = getAllocForClass(assetClass, weights);
    if (target <= 0) continue;

    const bucketEntries = entries.filter((e) => e.assetClass === assetClass);
    const sum = bucketEntries.reduce((acc, e) => acc + e.weight, 0);

    if (Math.abs(sum - target) > 0.1) {
      errors.set(
        assetClass,
        `${assetClass} weights sum to ${sum.toFixed(2)}% but should be ${target.toFixed(2)}%`
      );
    } else {
      errors.set(assetClass, null);
    }
  }

  return errors;
}

/**
 * Recalculates weights after user modifies a single ETF weight within a bucket.
 * Adjusts other ETFs in the same bucket proportionally to maintain the bucket total.
 */
export function recalculateWeights(
  entries: ETFWeightEntry[],
  changedTicker: string,
  newWeight: number,
  weights: AllocationWeights
): ETFWeightEntry[] {
  const changed = entries.find((e) => e.ticker === changedTicker);
  if (!changed) return entries;

  const assetClass = changed.assetClass;
  const target = getAllocForClass(assetClass, weights);
  const remaining = target - newWeight;

  const bucketOthers = entries.filter(
    (e) => e.assetClass === assetClass && e.ticker !== changedTicker
  );
  const otherTotal = bucketOthers.reduce((sum, e) => sum + e.weight, 0);

  return entries.map((entry) => {
    if (entry.ticker === changedTicker) {
      return { ...entry, weight: newWeight, absoluteWeight: newWeight / 100 };
    }
    if (entry.assetClass === assetClass) {
      const adjusted =
        otherTotal > 0 ? (entry.weight / otherTotal) * remaining : remaining / bucketOthers.length;
      return { ...entry, weight: adjusted, absoluteWeight: adjusted / 100 };
    }
    return entry;
  });
}
