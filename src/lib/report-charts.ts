import type { SessionStat } from "./report-forecast.js";

/** Seat price used for sold / opportunity. ACH amount, or $950 when unset. */
export const DEFAULT_SEAT_PRICE = 950;

/** Default max seats when a session omits capacity. */
export const DEFAULT_MAX_SEATS = 25;

/** First real report year. Earlier Stripe years stay off the year pills. */
export const FIRST_REAL_REPORT_YEAR = 2027;

export const SAMPLE_REPORT_YEAR = "sample";

export const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export type ReportYearPill = typeof SAMPLE_REPORT_YEAR | number;

export interface SoldOpportunity {
  cost: number;
  maxSeats: number;
  soldSeats: number;
  opportunitySeats: number;
  sold: number;
  opportunity: number;
  capacityValue: number;
}

export interface MonthlySoldOpportunity {
  labels: string[];
  sold: number[];
  opportunity: number[];
}

export function seatPrice(session: Pick<SessionStat, "priceAchAmount">): number {
  return session.priceAchAmount || DEFAULT_SEAT_PRICE;
}

export function sessionCapacity(session: Pick<SessionStat, "maxSeats">): number {
  return session.maxSeats || DEFAULT_MAX_SEATS;
}

/**
 * Sold vs opportunity for one session.
 * Sold counts occupied seats only (refunded checkouts are already excluded).
 * Opportunity is the remaining seats to a full sellout, valued at the same cost.
 * sold + opportunity = max seats × cost.
 */
export function sessionSoldOpportunity(
  session: Pick<SessionStat, "sold" | "maxSeats" | "priceAchAmount">,
): SoldOpportunity {
  const cost = seatPrice(session);
  const maxSeats = sessionCapacity(session);
  const soldSeats = Math.min(Math.max(0, session.sold || 0), maxSeats);
  const opportunitySeats = maxSeats - soldSeats;
  const sold = soldSeats * cost;
  const opportunity = opportunitySeats * cost;
  return {
    cost,
    maxSeats,
    soldSeats,
    opportunitySeats,
    sold,
    opportunity,
    capacityValue: maxSeats * cost,
  };
}

export function yearSoldOpportunity(sessions: SessionStat[]): {
  perSession: SoldOpportunity[];
  sold: number;
  opportunity: number;
  capacityValue: number;
} {
  const perSession = sessions.map(sessionSoldOpportunity);
  const sold = perSession.reduce((sum, row) => sum + row.sold, 0);
  const opportunity = perSession.reduce((sum, row) => sum + row.opportunity, 0);
  return {
    perSession,
    sold,
    opportunity,
    capacityValue: sold + opportunity,
  };
}

/** Bucket every session into the twelve months of the selected year. */
export function monthlySoldOpportunity(sessions: SessionStat[]): MonthlySoldOpportunity {
  const sold = Array.from({ length: 12 }, () => 0);
  const opportunity = Array.from({ length: 12 }, () => 0);

  for (const session of sessions) {
    const month = Number.parseInt((session.date || "").slice(5, 7), 10);
    if (month < 1 || month > 12) continue;
    const row = sessionSoldOpportunity(session);
    sold[month - 1] += row.sold;
    opportunity[month - 1] += row.opportunity;
  }

  return { labels: [...MONTH_LABELS], sold, opportunity };
}

/** Compact Y-axis money: 25000 → $25K, 1500 → $1.5K, 500 → $500. */
export function formatAxisMoney(value: number): string {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    const millions = abs / 1_000_000;
    const text = Number.isInteger(millions) ? String(millions) : trimDecimal(millions);
    return `${sign}$${text}M`;
  }
  if (abs >= 1000) {
    const thousands = abs / 1000;
    const text = Number.isInteger(thousands) ? String(thousands) : trimDecimal(thousands);
    return `${sign}$${text}K`;
  }
  return `${sign}$${abs}`;
}

function trimDecimal(n: number): string {
  return (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, "");
}

export function isSampleReportYear(year: string | number | null | undefined): boolean {
  return String(year ?? "").toLowerCase() === SAMPLE_REPORT_YEAR;
}

/**
 * Year pills: Sample first, then real years starting at 2027.
 * 2025 and 2026 never appear, even if Stripe still has those products.
 */
export function reportYearPills(stripeYears: Array<string | number> = []): ReportYearPill[] {
  const real = new Set<number>();
  for (const year of stripeYears) {
    if (isSampleReportYear(year)) continue;
    const n = typeof year === "number" ? year : Number.parseInt(String(year), 10);
    if (Number.isFinite(n) && n >= FIRST_REAL_REPORT_YEAR) real.add(n);
  }
  real.add(FIRST_REAL_REPORT_YEAR);
  return [SAMPLE_REPORT_YEAR, ...Array.from(real).sort((a, b) => a - b)];
}
