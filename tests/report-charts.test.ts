import { describe, expect, it } from "vitest";
import {
  FIRST_REAL_REPORT_YEAR,
  formatAxisMoney,
  monthlySoldOpportunity,
  reportYearPills,
  sessionSoldOpportunity,
  yearSoldOpportunity,
} from "../src/lib/report-charts";
import { SAMPLE_REPORT_SESSIONS, sampleReport } from "../src/lib/report-sample";
import { aggregateReportMetrics } from "../src/lib/report-metrics";
import type { SessionStat } from "../src/lib/report-forecast";

function stat(over: Partial<SessionStat> = {}): SessionStat {
  return {
    productId: "p",
    date: "2027-09-01",
    dateDisplay: "Sep 1, 2027",
    location: "Columbus, OH",
    maxSeats: 40,
    sold: 10,
    remaining: 30,
    isPast: false,
    achCount: 8,
    cardCount: 2,
    achRevenue: 7600,
    cardRevenue: 1958,
    revenue: 9558,
    refundCount: 0,
    refundAmount: 0,
    priceAchAmount: 950,
    priceCardAmount: 979,
    ...over,
  };
}

describe("formatAxisMoney", () => {
  it("uses $25K style instead of $25,000", () => {
    expect(formatAxisMoney(25000)).toBe("$25K");
    expect(formatAxisMoney(5000)).toBe("$5K");
    expect(formatAxisMoney(1500)).toBe("$1.5K");
    expect(formatAxisMoney(0)).toBe("$0");
    expect(formatAxisMoney(500)).toBe("$500");
    expect(formatAxisMoney(25000)).not.toBe("$25,000");
  });
});

describe("sessionSoldOpportunity", () => {
  it("keeps sold + opportunity equal to capacity times price", () => {
    const row = sessionSoldOpportunity(stat({ maxSeats: 25, sold: 15, priceAchAmount: 950 }));
    expect(row.sold).toBe(15 * 950);
    expect(row.opportunity).toBe(10 * 950);
    expect(row.sold + row.opportunity).toBe(25 * 950);
    expect(row.capacityValue).toBe(25 * 950);
  });

  it("excludes refunds from sold by using occupied seats only", () => {
    const withRefund = stat({
      maxSeats: 25,
      sold: 14,
      remaining: 11,
      refundCount: 1,
      refundAmount: 950,
      priceAchAmount: 950,
    });
    const row = sessionSoldOpportunity(withRefund);
    expect(row.soldSeats).toBe(14);
    expect(row.soldSeats).not.toBe(withRefund.sold + withRefund.refundCount);
    expect(row.sold).toBe(14 * 950);
    expect(row.opportunity).toBe(11 * 950);
    expect(row.sold + row.opportunity).toBe(25 * 950);
  });

  it("values a sold-out room as sold only, with zero opportunity", () => {
    const row = sessionSoldOpportunity(stat({ maxSeats: 25, sold: 25, remaining: 0 }));
    expect(row.sold).toBe(25 * 950);
    expect(row.opportunity).toBe(0);
    expect(row.sold + row.opportunity).toBe(row.capacityValue);
  });
});

describe("monthlySoldOpportunity", () => {
  it("buckets sold and opportunity into each month of the year", () => {
    const sessions = [
      stat({ date: "2027-03-18", maxSeats: 25, sold: 18 }),
      stat({ date: "2027-03-28", maxSeats: 25, sold: 10 }),
      stat({ date: "2027-06-23", maxSeats: 40, sold: 22 }),
    ];
    const monthly = monthlySoldOpportunity(sessions);

    expect(monthly.labels).toEqual([
      "Jan", "Feb", "Mar", "Apr", "May", "Jun",
      "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ]);
    expect(monthly.sold).toHaveLength(12);
    expect(monthly.opportunity).toHaveLength(12);
    expect(monthly.sold[2]).toBe(18 * 950 + 10 * 950);
    expect(monthly.opportunity[2]).toBe(7 * 950 + 15 * 950);
    expect(monthly.sold[5]).toBe(22 * 950);
    expect(monthly.opportunity[5]).toBe(18 * 950);
    expect(monthly.sold[0]).toBe(0);
    expect(monthly.opportunity[0]).toBe(0);
    expect(monthly.sold[2] + monthly.opportunity[2]).toBe(50 * 950);
  });
});

describe("reportYearPills", () => {
  it("drops 2025 and 2026, starts with Sample, and uses 2027 as the first real year", () => {
    expect(reportYearPills([2025, 2026])).toEqual(["sample", 2027]);
    expect(reportYearPills([2025, 2026, 2027, 2028])).toEqual(["sample", 2027, 2028]);
    expect(reportYearPills([])).toEqual(["sample", FIRST_REAL_REPORT_YEAR]);
    expect(reportYearPills([2025, 2026])).not.toContain(2025);
    expect(reportYearPills([2025, 2026])).not.toContain(2026);
  });
});

describe("sample report", () => {
  it("shows sample sessions and keeps Sample distinct from 2027", () => {
    const report = sampleReport([2025, 2026, 2028]);
    expect(report.year).toBe("sample");
    expect(report.sessions).toBe(SAMPLE_REPORT_SESSIONS);
    expect(report.availableYears[0]).toBe("sample");
    expect(report.availableYears).toContain(2027);
    expect(report.availableYears).not.toContain(2025);
    expect(report.availableYears).not.toContain(2026);

    const year = yearSoldOpportunity(report.sessions);
    for (const row of year.perSession) {
      expect(row.sold + row.opportunity).toBe(row.capacityValue);
    }
    const monthly = monthlySoldOpportunity(report.sessions);
    expect(monthly.sold[2]).toBeGreaterThan(0);
    expect(monthly.sold[0]).toBe(0);

    const december = report.sessions.find((s) => s.productId === "sample_dec")!;
    const split = sessionSoldOpportunity(december);
    expect(december.refundCount).toBe(1);
    expect(split.soldSeats).toBe(december.sold);
    expect(split.soldSeats).not.toBe(december.sold + december.refundCount);
  });

  it("fails if Jordan Hale's refunded ticket is still in Sample sold or revenue", () => {
    const report = sampleReport();
    const december = report.sessions.find((s) => s.productId === "sample_dec")!;
    const refund = report.refunds.find((row) => row.attendeeName === "Jordan Hale");
    const metrics = aggregateReportMetrics(report.sessions, report.refunds);
    const paidAch = 9;
    const paidCard = 4;
    const netRevenue = paidAch * 950 + paidCard * 979;
    const refundedGross = 10 * 950 + 4 * 979;

    expect(refund).toBeTruthy();
    expect(refund?.amount).toBe(950);
    expect(refund?.sessionDate).toBe("Dec 10, 2026");

    expect(december.sold).toBe(13);
    expect(december.sold).not.toBe(14);
    expect(december.achCount).toBe(paidAch);
    expect(december.cardCount).toBe(paidCard);
    expect(december.achCount + december.cardCount).toBe(december.sold);
    expect(december.remaining).toBe(27);

    expect(december.achRevenue).toBe(paidAch * 950);
    expect(december.cardRevenue).toBe(paidCard * 979);
    expect(december.revenue).toBe(netRevenue);
    expect(december.revenue).not.toBe(refundedGross);
    expect(december.revenue).toBe(december.achRevenue + december.cardRevenue);

    const signups = report.sessions.reduce((sum, session) => sum + session.sold, 0);
    const totalRevenue = report.sessions.reduce((sum, session) => sum + session.revenue, 0);
    expect(metrics.signups).toBe(signups);
    expect(metrics.totalRevenue).toBe(totalRevenue);
    expect(metrics.signups).not.toBe(signups - december.sold + 14);
    expect(metrics.totalRevenue).not.toBe(totalRevenue - december.revenue + refundedGross);
    expect(sessionSoldOpportunity(december).soldSeats).toBe(13);
  });
});
