// lib/risk/scorer.ts
// Rule-based risk scoring algorithm — NO AI, purely mathematical
// PRD Section 7.2

export type TimeHorizon = "LT2" | "2TO5" | "5TO10" | "GT10";
export type InvestmentGoal = "GROW" | "INCOME" | "SPECIFIC" | "PRESERVE";
export type RiskProfile = "CONSERVATIVE" | "BALANCED" | "AGGRESSIVE";
export type QuestionAnswer = "CONSERVATIVE" | "BALANCED" | "AGGRESSIVE";

export type RiskScoringInput = {
  /** 4 answers from the risk tolerance questions — values: CONSERVATIVE(2pts), BALANCED(6pts), AGGRESSIVE(10pts) */
  questionAnswers: QuestionAnswer[];
  timeHorizon: TimeHorizon;
  goal: InvestmentGoal;
  capitalUSD: number;
};

export type RiskScoringResult = {
  totalScore: number;
  riskProfile: RiskProfile;
  breakdown: {
    questionScore: number; // max 40
    timeHorizonScore: number; // max 25
    goalScore: number; // max 20
    capitalScore: number; // max 15
  };
};

// --- Sub-scorers ---

function scoreQuestions(answers: QuestionAnswer[]): number {
  const pointsMap: Record<QuestionAnswer, number> = {
    CONSERVATIVE: 2,
    BALANCED: 6,
    AGGRESSIVE: 10,
  };
  return answers.reduce((sum, answer) => sum + pointsMap[answer], 0);
}

function scoreTimeHorizon(horizon: TimeHorizon): number {
  const map: Record<TimeHorizon, number> = {
    LT2: 5,
    "2TO5": 10,
    "5TO10": 18,
    GT10: 25,
  };
  return map[horizon];
}

function scoreGoal(goal: InvestmentGoal): number {
  const map: Record<InvestmentGoal, number> = {
    PRESERVE: 5,
    INCOME: 10,
    SPECIFIC: 10,
    GROW: 20,
  };
  return map[goal];
}

function scoreCapital(capitalUSD: number): number {
  if (capitalUSD < 5000) return 5;
  if (capitalUSD < 25000) return 8;
  if (capitalUSD < 100000) return 11;
  return 15;
}

function mapScoreToProfile(score: number): RiskProfile {
  if (score <= 35) return "CONSERVATIVE";
  if (score <= 65) return "BALANCED";
  return "AGGRESSIVE";
}

// --- Main export ---

export function computeRiskScore(input: RiskScoringInput): RiskScoringResult {
  if (input.questionAnswers.length !== 4) {
    throw new Error("Exactly 4 question answers are required");
  }
  if (input.capitalUSD < 100) {
    throw new Error("Minimum capital is $100");
  }

  const questionScore = scoreQuestions(input.questionAnswers);
  const timeHorizonScore = scoreTimeHorizon(input.timeHorizon);
  const goalScore = scoreGoal(input.goal);
  const capitalScore = scoreCapital(input.capitalUSD);

  const totalScore = questionScore + timeHorizonScore + goalScore + capitalScore;

  // Clamp to 0–100 (should naturally be in range, but defensive)
  const clampedScore = Math.min(100, Math.max(0, totalScore));

  return {
    totalScore: clampedScore,
    riskProfile: mapScoreToProfile(clampedScore),
    breakdown: {
      questionScore,
      timeHorizonScore,
      goalScore,
      capitalScore,
    },
  };
}

/** Returns a human-readable explanation of the risk profile */
export function explainRiskProfile(profile: RiskProfile): string {
  const explanations: Record<RiskProfile, string> = {
    CONSERVATIVE:
      "You prefer stability over growth. Your portfolio will be weighted heavily toward bonds and stable assets, with limited equity exposure. This protects capital but limits long-term returns.",
    BALANCED:
      "You seek a balance between growth and stability. Your portfolio will hold a meaningful mix of equities and bonds, aiming for moderate returns with moderate risk.",
    AGGRESSIVE:
      "You prioritize growth and can tolerate significant short-term losses. Your portfolio will be heavily equity-weighted, maximizing long-term return potential at the cost of higher volatility.",
  };
  return explanations[profile];
}
