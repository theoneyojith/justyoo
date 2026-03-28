// app/api/kuberaa/onboarding/complete/route.ts
// POST /api/kuberaa/onboarding/complete
// Saves investor profile and runs risk scoring algorithm

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { computeRiskScore, QuestionAnswer, TimeHorizon, InvestmentGoal } from "@/lib/risk/scorer";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    const {
      userId,
      name,
      email,
      location,
      age,
      experienceLevel,
      goal,
      goalDescription,
      targetDate,
      timeHorizon,
      capitalUSD,
      questionAnswers,
      esgOnly,
      excludedSectors,
      excludedAssets,
      profileOverride,
      overrideProfile,
    } = body;

    // Validate required fields
    if (
      !userId ||
      !location ||
      !age ||
      !experienceLevel ||
      !goal ||
      !timeHorizon ||
      !capitalUSD ||
      !questionAnswers
    ) {
      return NextResponse.json(
        { error: "Missing required fields." },
        { status: 400 }
      );
    }

    if (!Array.isArray(questionAnswers) || questionAnswers.length !== 4) {
      return NextResponse.json(
        { error: "Exactly 4 risk question answers are required." },
        { status: 400 }
      );
    }

    if (Number(capitalUSD) < 100) {
      return NextResponse.json(
        { error: "Minimum capital is $100." },
        { status: 400 }
      );
    }

    // Compute risk score
    const riskResult = computeRiskScore({
      questionAnswers: questionAnswers as QuestionAnswer[],
      timeHorizon: timeHorizon as TimeHorizon,
      goal: goal as InvestmentGoal,
      capitalUSD: Number(capitalUSD),
    });

    // Allow manual override of profile
    const finalProfile = profileOverride && overrideProfile
      ? overrideProfile
      : riskResult.riskProfile;

    // Upsert user
    await prisma.user.upsert({
      where: { id: userId },
      update: { name: name ?? "Investor", email: email ?? `${userId}@kuberaa.app` },
      create: {
        id: userId,
        name: name ?? "Investor",
        email: email ?? `${userId}@kuberaa.app`,
      },
    });

    // Upsert investor profile (idempotent re-onboarding)
    const profile = await prisma.investorProfile.upsert({
      where: { userId },
      update: {
        location,
        age: Number(age),
        experienceLevel,
        goal,
        goalDescription: goalDescription ?? null,
        targetDate: targetDate ? new Date(targetDate) : null,
        timeHorizon,
        capitalUSD: Number(capitalUSD),
        riskScore: riskResult.totalScore,
        riskProfile: finalProfile,
        profileOverride: Boolean(profileOverride),
        esgOnly: Boolean(esgOnly),
        excludedSectors: excludedSectors ?? [],
        excludedAssets: excludedAssets ?? [],
      },
      create: {
        userId,
        location,
        age: Number(age),
        experienceLevel,
        goal,
        goalDescription: goalDescription ?? null,
        targetDate: targetDate ? new Date(targetDate) : null,
        timeHorizon,
        capitalUSD: Number(capitalUSD),
        riskScore: riskResult.totalScore,
        riskProfile: finalProfile,
        profileOverride: Boolean(profileOverride),
        esgOnly: Boolean(esgOnly),
        excludedSectors: excludedSectors ?? [],
        excludedAssets: excludedAssets ?? [],
      },
    });

    return NextResponse.json({
      success: true,
      profile,
      riskScoring: riskResult,
    });
  } catch (err) {
    console.error("[onboarding/complete]", err);
    return NextResponse.json(
      { error: "Failed to complete onboarding." },
      { status: 500 }
    );
  }
}
