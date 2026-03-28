// lib/risk/questions.ts
// The 4 risk tolerance questions used in onboarding (Step 6)
// Each answer maps to a point value: Conservative=2, Balanced=6, Aggressive=10

export type AnswerOption = {
  label: string;
  value: "CONSERVATIVE" | "BALANCED" | "AGGRESSIVE";
  points: number;
};

export type RiskQuestion = {
  id: string;
  question: string;
  description?: string;
  options: [AnswerOption, AnswerOption, AnswerOption]; // exactly 3 options
};

export const RISK_QUESTIONS: RiskQuestion[] = [
  {
    id: "q1_portfolio_drop",
    question: "Your portfolio drops 20% in a month. What do you do?",
    description:
      "Markets go up and down — your reaction here reveals a lot about your true comfort with risk.",
    options: [
      {
        label: "Sell everything — I can't stomach more losses",
        value: "CONSERVATIVE",
        points: 2,
      },
      {
        label: "Hold and wait — I'll ride it out",
        value: "BALANCED",
        points: 6,
      },
      {
        label: "Buy more — this is a discount",
        value: "AGGRESSIVE",
        points: 10,
      },
    ],
  },
  {
    id: "q2_primary_concern",
    question: "When you think about investing, your primary concern is:",
    description: "There's no right answer — this is purely about what matters most to you.",
    options: [
      {
        label: "Not losing the money I put in",
        value: "CONSERVATIVE",
        points: 2,
      },
      {
        label: "A balance between protecting and growing my money",
        value: "BALANCED",
        points: 6,
      },
      {
        label: "Maximum possible growth, even if that means volatility",
        value: "AGGRESSIVE",
        points: 10,
      },
    ],
  },
  {
    id: "q3_experience",
    question: "Have you invested in stocks, ETFs, or funds before?",
    description: "Your past experience shapes how you're likely to react to market movements.",
    options: [
      { label: "Never — this is new to me", value: "CONSERVATIVE", points: 2 },
      {
        label: "A little — I've dabbled but nothing serious",
        value: "BALANCED",
        points: 6,
      },
      {
        label: "Yes, actively — I follow markets regularly",
        value: "AGGRESSIVE",
        points: 10,
      },
    ],
  },
  {
    id: "q4_high_risk_opportunity",
    question:
      "A high-risk investment could triple your money in 2 years — but could also lose 50%. What do you do?",
    description:
      "This tests whether you can separate emotional excitement from rational risk management.",
    options: [
      {
        label: "Skip it — I'd rather not risk losing half",
        value: "CONSERVATIVE",
        points: 2,
      },
      {
        label: "Invest a small amount I can afford to lose",
        value: "BALANCED",
        points: 6,
      },
      {
        label: "Go all in — the upside is worth it",
        value: "AGGRESSIVE",
        points: 10,
      },
    ],
  },
];

export const MAX_QUESTION_POINTS = 10;
export const QUESTION_COUNT = RISK_QUESTIONS.length; // 4
export const MAX_RISK_QUESTION_SCORE = MAX_QUESTION_POINTS * QUESTION_COUNT; // 40
