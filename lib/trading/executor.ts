// lib/trading/executor.ts
// Paper trading execution — buy/sell orders, portfolio bootstrapping
// PRD Section 7.10 — ALL DB operations use prisma.$transaction for atomicity

import { PrismaClient, Prisma } from "@prisma/client";

export type BuyOrderInput = {
  portfolioId: string;
  etfTicker: string;
  units: number;
  currentPrice: number;
  reason: "MANUAL" | "REBALANCE" | "INITIAL";
};

export type SellOrderInput = {
  portfolioId: string;
  etfTicker: string;
  units: number;
  currentPrice: number;
  reason: "MANUAL" | "REBALANCE";
};

export type TradeResult = {
  success: boolean;
  error?: string;
  transactionId?: string;
  newVirtualCash?: number;
  newUnits?: number;
};

export type InitialHolding = {
  etfTicker: string;
  targetWeight: number; // fraction (0–1)
  currentPrice: number;
};

const prisma = new PrismaClient();

/**
 * Executes a paper BUY order atomically.
 * Checks virtual cash, deducts it, adds units, updates averagePurchasePrice.
 */
export async function executeBuy(input: BuyOrderInput): Promise<TradeResult> {
  const totalCost = input.units * input.currentPrice;

  try {
    const result = await prisma.$transaction(async (tx) => {
      // 1. Check virtual cash
      const portfolio = await tx.portfolio.findUnique({
        where: { id: input.portfolioId },
      });
      if (!portfolio) throw new Error("Portfolio not found");

      const cash = Number(portfolio.virtualCash);
      if (cash < totalCost) {
        throw new Error(
          `Insufficient virtual cash. Available: $${cash.toFixed(2)}, Required: $${totalCost.toFixed(2)}`
        );
      }

      // 2. Get or create holding
      const existingHolding = await tx.portfolioHolding.findUnique({
        where: {
          portfolioId_etfTicker: {
            portfolioId: input.portfolioId,
            etfTicker: input.etfTicker,
          },
        },
      });

      const etf = await tx.eTF.findUnique({ where: { ticker: input.etfTicker } });
      if (!etf) throw new Error(`ETF ${input.etfTicker} not found`);

      let newUnits: number;
      let newAvgPrice: number;

      if (existingHolding) {
        const prevUnits = Number(existingHolding.units);
        const prevAvg = Number(existingHolding.averagePurchasePrice);
        newUnits = prevUnits + input.units;
        // Weighted average purchase price
        newAvgPrice = (prevUnits * prevAvg + input.units * input.currentPrice) / newUnits;
      } else {
        newUnits = input.units;
        newAvgPrice = input.currentPrice;
      }

      const newValue = newUnits * input.currentPrice;

      // 3. Upsert holding
      await tx.portfolioHolding.upsert({
        where: {
          portfolioId_etfTicker: {
            portfolioId: input.portfolioId,
            etfTicker: input.etfTicker,
          },
        },
        update: {
          units: newUnits,
          averagePurchasePrice: newAvgPrice,
          currentPrice: input.currentPrice,
          currentValue: newValue,
          gainLoss: newValue - newUnits * newAvgPrice,
          returnPct: 0, // will be recalculated on dashboard load
        },
        create: {
          portfolioId: input.portfolioId,
          etfTicker: input.etfTicker,
          targetWeight: 0, // will be set by portfolio creation
          currentWeight: 0,
          units: newUnits,
          averagePurchasePrice: newAvgPrice,
          currentPrice: input.currentPrice,
          currentValue: newValue,
          gainLoss: 0,
          returnPct: 0,
        },
      });

      // 4. Deduct virtual cash
      const newCash = cash - totalCost;
      await tx.portfolio.update({
        where: { id: input.portfolioId },
        data: { virtualCash: newCash },
      });

      // 5. Log transaction
      const transaction = await tx.transaction.create({
        data: {
          portfolioId: input.portfolioId,
          etfTicker: input.etfTicker,
          type: "BUY",
          units: input.units,
          price: input.currentPrice,
          totalValue: totalCost,
          reason: input.reason,
        },
      });

      return { transactionId: transaction.id, newVirtualCash: newCash, newUnits };
    });

    return { success: true, ...result };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error during buy";
    return { success: false, error: message };
  }
}

/**
 * Executes a paper SELL order atomically.
 * Checks available units, credits virtual cash, deducts units.
 */
export async function executeSell(input: SellOrderInput): Promise<TradeResult> {
  const totalProceeds = input.units * input.currentPrice;

  try {
    const result = await prisma.$transaction(async (tx) => {
      // 1. Check holdings
      const holding = await tx.portfolioHolding.findUnique({
        where: {
          portfolioId_etfTicker: {
            portfolioId: input.portfolioId,
            etfTicker: input.etfTicker,
          },
        },
      });
      if (!holding) throw new Error(`No holding found for ${input.etfTicker}`);

      const currentUnits = Number(holding.units);
      if (currentUnits < input.units) {
        throw new Error(
          `Insufficient units. Available: ${currentUnits.toFixed(4)}, Requested: ${input.units.toFixed(4)}`
        );
      }

      const newUnits = currentUnits - input.units;
      const newValue = newUnits * input.currentPrice;
      const avgPrice = Number(holding.averagePurchasePrice);

      // 2. Update holding (or delete if fully sold)
      if (newUnits < 0.0001) {
        await tx.portfolioHolding.delete({
          where: {
            portfolioId_etfTicker: {
              portfolioId: input.portfolioId,
              etfTicker: input.etfTicker,
            },
          },
        });
      } else {
        await tx.portfolioHolding.update({
          where: {
            portfolioId_etfTicker: {
              portfolioId: input.portfolioId,
              etfTicker: input.etfTicker,
            },
          },
          data: {
            units: newUnits,
            currentPrice: input.currentPrice,
            currentValue: newValue,
            gainLoss: newValue - newUnits * avgPrice,
            returnPct: avgPrice === 0 ? 0 : (input.currentPrice - avgPrice) / avgPrice,
          },
        });
      }

      // 3. Credit virtual cash
      const portfolio = await tx.portfolio.findUnique({
        where: { id: input.portfolioId },
      });
      if (!portfolio) throw new Error("Portfolio not found");

      const newCash = Number(portfolio.virtualCash) + totalProceeds;
      await tx.portfolio.update({
        where: { id: input.portfolioId },
        data: { virtualCash: newCash },
      });

      // 4. Log transaction
      const transaction = await tx.transaction.create({
        data: {
          portfolioId: input.portfolioId,
          etfTicker: input.etfTicker,
          type: "SELL",
          units: input.units,
          price: input.currentPrice,
          totalValue: totalProceeds,
          reason: input.reason,
        },
      });

      return { transactionId: transaction.id, newVirtualCash: newCash, newUnits };
    });

    return { success: true, ...result };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error during sell";
    return { success: false, error: message };
  }
}

/**
 * Bootstraps a portfolio with initial buy orders for all selected ETFs.
 * Uses a single prisma.$transaction for all initial buys — all or nothing.
 */
export async function executeInitialPortfolio(
  portfolioId: string,
  capitalUSD: number,
  holdings: InitialHolding[]
): Promise<{ success: boolean; errors: string[] }> {
  const errors: string[] = [];

  try {
    await prisma.$transaction(async (tx) => {
      let remainingCash = capitalUSD;

      for (const holding of holdings) {
        const allocationAmount = holding.targetWeight * capitalUSD;
        if (allocationAmount < 0.01) continue;

        if (holding.currentPrice <= 0) {
          throw new Error(`Invalid price for ${holding.etfTicker}`);
        }

        const units = allocationAmount / holding.currentPrice;
        const totalCost = units * holding.currentPrice;

        if (remainingCash < totalCost) {
          throw new Error(
            `Insufficient capital for initial allocation of ${holding.etfTicker}`
          );
        }

        remainingCash -= totalCost;

        // Create holding
        await tx.portfolioHolding.upsert({
          where: {
            portfolioId_etfTicker: {
              portfolioId,
              etfTicker: holding.etfTicker,
            },
          },
          update: {
            units,
            averagePurchasePrice: holding.currentPrice,
            currentPrice: holding.currentPrice,
            currentValue: totalCost,
            gainLoss: 0,
            returnPct: 0,
            targetWeight: holding.targetWeight,
            currentWeight: holding.targetWeight,
          },
          create: {
            portfolioId,
            etfTicker: holding.etfTicker,
            targetWeight: holding.targetWeight,
            currentWeight: holding.targetWeight,
            units,
            averagePurchasePrice: holding.currentPrice,
            currentPrice: holding.currentPrice,
            currentValue: totalCost,
            gainLoss: 0,
            returnPct: 0,
          },
        });

        // Log initial buy transaction
        await tx.transaction.create({
          data: {
            portfolioId,
            etfTicker: holding.etfTicker,
            type: "BUY",
            units,
            price: holding.currentPrice,
            totalValue: totalCost,
            reason: "INITIAL",
          },
        });
      }

      // Update portfolio with remaining cash
      await tx.portfolio.update({
        where: { id: portfolioId },
        data: { virtualCash: remainingCash },
      });
    });

    return { success: true, errors: [] };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Initial portfolio execution failed";
    return { success: false, errors: [message] };
  }
}

/**
 * Executes an approved rebalancing plan as paper trades.
 * Runs all SELLs first, then BUYs — within a single transaction.
 */
export async function executeRebalancePlan(
  portfolioId: string,
  sells: { ticker: string; units: number; price: number }[],
  buys: { ticker: string; units: number; price: number }[]
): Promise<{ success: boolean; errors: string[] }> {
  const errors: string[] = [];

  try {
    await prisma.$transaction(async (tx) => {
      let virtualCash = Number(
        (await tx.portfolio.findUnique({ where: { id: portfolioId } }))?.virtualCash ?? 0
      );

      // Execute sells first
      for (const sell of sells) {
        const holding = await tx.portfolioHolding.findUnique({
          where: {
            portfolioId_etfTicker: { portfolioId, etfTicker: sell.ticker },
          },
        });
        if (!holding) throw new Error(`No holding for ${sell.ticker} to sell`);

        const currentUnits = Number(holding.units);
        const unitsToSell = Math.min(sell.units, currentUnits); // Don't oversell
        const proceeds = unitsToSell * sell.price;
        const newUnits = currentUnits - unitsToSell;

        if (newUnits < 0.0001) {
          await tx.portfolioHolding.delete({
            where: {
              portfolioId_etfTicker: { portfolioId, etfTicker: sell.ticker },
            },
          });
        } else {
          await tx.portfolioHolding.update({
            where: {
              portfolioId_etfTicker: { portfolioId, etfTicker: sell.ticker },
            },
            data: {
              units: newUnits,
              currentPrice: sell.price,
              currentValue: newUnits * sell.price,
            },
          });
        }

        virtualCash += proceeds;

        await tx.transaction.create({
          data: {
            portfolioId,
            etfTicker: sell.ticker,
            type: "SELL",
            units: unitsToSell,
            price: sell.price,
            totalValue: proceeds,
            reason: "REBALANCE",
          },
        });
      }

      // Execute buys
      for (const buy of buys) {
        const cost = buy.units * buy.price;
        if (virtualCash < cost) {
          throw new Error(
            `Insufficient cash for rebalance buy of ${buy.ticker}. Need $${cost.toFixed(2)}, have $${virtualCash.toFixed(2)}`
          );
        }

        virtualCash -= cost;

        const existing = await tx.portfolioHolding.findUnique({
          where: {
            portfolioId_etfTicker: { portfolioId, etfTicker: buy.ticker },
          },
        });

        if (existing) {
          const prevUnits = Number(existing.units);
          const prevAvg = Number(existing.averagePurchasePrice);
          const newUnits = prevUnits + buy.units;
          const newAvg = (prevUnits * prevAvg + buy.units * buy.price) / newUnits;

          await tx.portfolioHolding.update({
            where: {
              portfolioId_etfTicker: { portfolioId, etfTicker: buy.ticker },
            },
            data: {
              units: newUnits,
              averagePurchasePrice: newAvg,
              currentPrice: buy.price,
              currentValue: newUnits * buy.price,
            },
          });
        } else {
          await tx.portfolioHolding.create({
            data: {
              portfolioId,
              etfTicker: buy.ticker,
              targetWeight: 0,
              currentWeight: 0,
              units: buy.units,
              averagePurchasePrice: buy.price,
              currentPrice: buy.price,
              currentValue: buy.units * buy.price,
              gainLoss: 0,
              returnPct: 0,
            },
          });
        }

        await tx.transaction.create({
          data: {
            portfolioId,
            etfTicker: buy.ticker,
            type: "BUY",
            units: buy.units,
            price: buy.price,
            totalValue: cost,
            reason: "REBALANCE",
          },
        });
      }

      // Update portfolio cash
      await tx.portfolio.update({
        where: { id: portfolioId },
        data: { virtualCash },
      });
    });

    return { success: true, errors: [] };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Rebalance plan execution failed";
    return { success: false, errors: [message] };
  }
}
