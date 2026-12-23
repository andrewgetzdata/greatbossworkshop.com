import type { SessionStat } from "./report-forecast.js";
import { SAMPLE_REPORT_YEAR, reportYearPills } from "./report-charts.js";

export interface SampleRefund {
  sessionDate: string;
  attendeeName: string;
  attendeeEmail: string;
  amount: number;
  refundDate: string;
}

export interface SampleReport {
  year: typeof SAMPLE_REPORT_YEAR;
  sessions: SessionStat[];
  refunds: SampleRefund[];
  availableYears: ReturnType<typeof reportYearPills>;
}

function session(over: Partial<SessionStat> & Pick<SessionStat, "productId" | "date" | "dateDisplay">): SessionStat {
  const sold = over.sold ?? 0;
  const maxSeats = over.maxSeats ?? 25;
  const achCount = over.achCount ?? sold;
  const cardCount = over.cardCount ?? 0;
  const priceAchAmount = over.priceAchAmount ?? 950;
  const priceCardAmount = over.priceCardAmount ?? 979;
  const achRevenue = over.achRevenue ?? achCount * priceAchAmount;
  const cardRevenue = over.cardRevenue ?? cardCount * priceCardAmount;
  return {
    location: "Columbus, OH",
    remaining: Math.max(0, maxSeats - sold),
    isPast: false,
    refundCount: 0,
    refundAmount: 0,
    ...over,
    maxSeats,
    sold,
    achCount,
    cardCount,
    priceAchAmount,
    priceCardAmount,
    achRevenue,
    cardRevenue,
    revenue: over.revenue ?? achRevenue + cardRevenue,
  };
}

/** Demo year shown on the Sample pill. Dates span the calendar so monthly bars fill in. */
export const SAMPLE_REPORT_SESSIONS: SessionStat[] = [
  session({
    productId: "sample_mar",
    date: "2026-03-18",
    dateDisplay: "Mar 18, 2026",
    location: "Columbus, OH",
    maxSeats: 25,
    sold: 18,
    achCount: 12,
    cardCount: 6,
    isPast: true,
  }),
  session({
    productId: "sample_apr",
    date: "2026-04-15",
    dateDisplay: "Apr 15, 2026",
    location: "Detroit, MI",
    maxSeats: 25,
    sold: 25,
    achCount: 16,
    cardCount: 9,
    isPast: true,
  }),
  session({
    productId: "sample_jun",
    date: "2026-06-23",
    dateDisplay: "Jun 23, 2026",
    location: "Chicago, IL",
    maxSeats: 40,
    sold: 22,
    achCount: 14,
    cardCount: 8,
    isPast: true,
  }),
  session({
    productId: "sample_sep",
    date: "2026-09-22",
    dateDisplay: "Sep 22, 2026",
    location: "Columbus, OH",
    maxSeats: 40,
    sold: 31,
    achCount: 20,
    cardCount: 11,
  }),
  session({
    productId: "sample_nov",
    date: "2026-11-05",
    dateDisplay: "Nov 5, 2026",
    location: "Online",
    maxSeats: 25,
    sold: 9,
    achCount: 7,
    cardCount: 2,
  }),
  session({
    productId: "sample_dec",
    date: "2026-12-10",
    dateDisplay: "Dec 10, 2026",
    location: "Columbus, OH",
    maxSeats: 40,
    // 10 ACH + 4 card paid; Jordan Hale's $950 ACH ticket was refunded.
    sold: 13,
    achCount: 9,
    cardCount: 4,
    refundCount: 1,
    refundAmount: 950,
  }),
];

export const SAMPLE_REPORT_REFUNDS: SampleRefund[] = [
  {
    sessionDate: "Dec 10, 2026",
    attendeeName: "Jordan Hale",
    attendeeEmail: "jordan.hale@example.com",
    amount: 950,
    refundDate: "2026-11-02",
  },
];

export function sampleReport(stripeYears: Array<string | number> = []): SampleReport {
  return {
    year: SAMPLE_REPORT_YEAR,
    sessions: SAMPLE_REPORT_SESSIONS,
    refunds: SAMPLE_REPORT_REFUNDS,
    availableYears: reportYearPills(stripeYears),
  };
}
