// lib/currency/converter.ts
// USD ↔ INR conversion with 60-minute caching in DB
// PRD Section 7.8

import { PrismaClient } from "@prisma/client";

const CACHE_TTL_MINUTES = 60;
const EXCHANGE_RATE_URL = "https://open.er-api.com/v6/latest/USD";

const prisma = new PrismaClient();

export type CachedRate = {
  rate: number;
  takenAt: Date;
  ageMinutes: number;
  displayLabel: string; // e.g. "1 USD = ₹83.42 (updated 23 min ago)"
};

/**
 * Returns the current USD → INR rate.
 * Uses DB cache (TTL: 60 mins). Only calls the API if cache is stale.
 */
export async function getUSDtoINRRate(): Promise<CachedRate> {
  const now = new Date();
  const cutoff = new Date(now.getTime() - CACHE_TTL_MINUTES * 60 * 1000);

  // Check cache
  const cached = await prisma.currencySnapshot.findFirst({
    where: {
      fromCcy: "USD",
      toCcy: "INR",
      takenAt: { gte: cutoff },
    },
    orderBy: { takenAt: "desc" },
  });

  if (cached) {
    const ageMs = now.getTime() - cached.takenAt.getTime();
    const ageMinutes = Math.floor(ageMs / 60000);
    const rate = Number(cached.rate);

    return {
      rate,
      takenAt: cached.takenAt,
      ageMinutes,
      displayLabel: `1 USD = ₹${rate.toFixed(2)} (updated ${ageMinutes} min ago)`,
    };
  }

  // Cache miss — fetch from API
  const fetchedRate = await fetchLiveRate();

  // Store in DB
  const snapshot = await prisma.currencySnapshot.create({
    data: {
      fromCcy: "USD",
      toCcy: "INR",
      rate: fetchedRate,
      takenAt: now,
    },
  });

  return {
    rate: fetchedRate,
    takenAt: snapshot.takenAt,
    ageMinutes: 0,
    displayLabel: `1 USD = ₹${fetchedRate.toFixed(2)} (just updated)`,
  };
}

/**
 * Fetches live USD → INR rate from open.er-api.com.
 * Falls back to 83.0 if the API is unavailable.
 */
async function fetchLiveRate(): Promise<number> {
  try {
    const response = await fetch(EXCHANGE_RATE_URL, {
      next: { revalidate: 0 }, // no Next.js cache — we manage our own
    });

    if (!response.ok) {
      console.error(`ExchangeRate API error: ${response.status}`);
      return 83.0; // fallback
    }

    const data = (await response.json()) as {
      result: string;
      rates: Record<string, number>;
    };

    if (data.result !== "success" || !data.rates?.INR) {
      console.error("ExchangeRate API returned unexpected data:", data);
      return 83.0;
    }

    return data.rates.INR;
  } catch (err) {
    console.error("Failed to fetch exchange rate:", err);
    return 83.0; // fallback
  }
}

/**
 * Converts a USD amount to INR using the given rate.
 */
export function convertUSDtoINR(usdAmount: number, rate: number): number {
  return usdAmount * rate;
}

/**
 * Converts an INR amount to USD using the given rate.
 */
export function convertINRtoUSD(inrAmount: number, rate: number): number {
  if (rate === 0) return 0;
  return inrAmount / rate;
}

/**
 * Formats a USD amount as a string: '$1,234.56'
 */
export function formatUSD(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Formats an INR amount using Indian numbering system: '₹1,02,456.78'
 */
export function formatINR(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Format either USD or INR based on a preference string.
 */
export function formatAmount(
  usdAmount: number,
  preference: "USD" | "INR",
  rate: number
): string {
  if (preference === "INR") {
    return formatINR(convertUSDtoINR(usdAmount, rate));
  }
  return formatUSD(usdAmount);
}
