// app/api/kuberaa/etfs/suggest/route.ts
// GET /api/kuberaa/etfs/suggest — Get suggested ETFs for user's profile

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  selectETFs,
  bucketsToWeightEntries,
  validateWeights,
} from "@/lib/etf/selector";
import { computeAllocation } from "@/lib/allocation/engine";
import type { TimeHorizon } from "@/lib/allocation/engine";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get("userId");

    if (!userId) {
      return NextResponse.json({ error: "userId query param required." }, { status: 400 });
    }

    const profile = await prisma.investorProfile.findUnique({ where: { userId } });
    if (!profile) {
      return NextResponse.json({ error: "Investor profile not found." }, { status: 404 });
    }

    // Compute allocation
    const allocation = computeAllocation(profile.riskScore, {
      capitalUSD: Number(profile.capitalUSD),
      timeHorizon: profile.timeHorizon as TimeHorizon,
      excludedAssets: profile.excludedAssets,
      esgOnly: profile.esgOnly,
    });

    const weights = {
      equityPct: allocation.equityPct,
      bondPct: allocation.bondPct,
      realEstatePct: allocation.realEstatePct,
      commoditiesPct: allocation.commoditiesPct,
      cashPct: allocation.cashPct,
    };

    // Select ETFs per bucket
    const buckets = await selectETFs(prisma, weights, {
      esgOnly: profile.esgOnly,
      excludedAssets: profile.excludedAssets,
      excludedSectors: profile.excludedSectors,
    });

    const weightEntries = bucketsToWeightEntries(buckets);
    const validationErrors = validateWeights(weightEntries, weights);

    // Convert validation errors map to plain object
    const errors: Record<string, string | null> = {};
    for (const [key, val] of Array.from(validationErrors.entries())) {
      errors[key] = val;
    }

    return NextResponse.json({
      allocation,
      buckets,
      weightEntries,
      validationErrors: errors,
    });
  } catch (err) {
    console.error("[etfs/suggest GET]", err);
    return NextResponse.json({ error: "Failed to generate ETF suggestions." }, { status: 500 });
  }
}
