import { describe, expect, it } from "vitest";
import { CSV_COLUMNS } from "../src/lib/attendee-csv";
import { annualReportCsv, annualSelloutReport } from "../src/lib/annual-report";
import { toClassAttendeeCsv } from "../src/lib/class-attendee-csv";
import { buildClassStatusDocument, type ClassStatusCheckoutInput, type ClassStatusProductInput } from "../src/lib/class-status";
import { forecastSession } from "../src/lib/report-forecast";
import { handleAttendeesRequest } from "../netlify/functions/attendees";

const CLASS_CSV_TITLES = [
  "Date Attending",
  "Event ID",
  "Event Name",
  "Company",
  "Email",
  "First Name",
  "Job Title",
  "Last Name",
  "Phone",
  "Home Address 1",
  "Home City",
  "Home Country",
  "Home State",
  "Home Zip",
  "Working with an EOS Implementer?",
  "Implementer's Name",
  "Wants to Learn More About EOS?",
  "Please describe your role",
  "Name",
  "Amount",
  "Payment Method",
  "Purchase Date",
  "Status",
  "Checkout Session",
];

const ANNUAL_CSV_TITLES = ["Class", "Date", "Full sellout", "Actual revenue", "Gap"];

function parseCsv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (quoted) {
      if (ch === '"' && csv[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function product(partial: Partial<ClassStatusProductInput> = {}): ClassStatusProductInput {
  return {
    id: "prod_june",
    name: "June 23",
    sessionDate: "2026-06-23",
    dateDisplay: "June 23, 2026",
    location: "Columbus, OH",
    maxSeats: 40,
    priceAchCents: 95000,
    ...partial,
  };
}

function checkout(partial: Partial<ClassStatusCheckoutInput> = {}): ClassStatusCheckoutInput {
  return {
    workshopProduct: "prod_june",
    paymentIntentStatus: "succeeded",
    latestChargeRefunded: false,
    paymentMethodTypes: ["card"],
    amountTotal: 95000,
    customerName: "Ada Lovelace",
    customerEmail: "ada@example.com",
    created: Date.parse("2026-05-01T15:00:00Z") / 1000,
    checkoutSessionId: "cs_test_ada",
    firstName: "Ada",
    lastName: "Lovelace",
    company: "Analytical Engines",
    jobTitle: "Programmer",
    phone: "555-0100",
    address1: "1 Note St",
    city: "London",
    state: "OH",
    postalCode: "43085",
    country: "US",
    hasImplementer: "yes",
    implementerName: "Roy Getz",
    wantsMoreInfo: "",
    roleDesc: "Leads the team",
    ...partial,
  };
}

describe("class attendee CSV", () => {
  it("includes every EOS column plus the payment fields, for a future class", () => {
    const doc = buildClassStatusDocument(
      [product(), product({ id: "prod_past", sessionDate: "2026-01-15", dateDisplay: "January 15, 2026" })],
      [
        checkout(),
        checkout({
          workshopProduct: "prod_past",
          checkoutSessionId: "cs_past",
          customerName: "Past Person",
          latestChargeRefunded: true,
        }),
      ],
      "2026-05-02T00:00:00.000Z",
    );

    const june = doc.sessions.find((session) => session.productId === "prod_june")!;
    const csv = toClassAttendeeCsv(june);
    const rows = parseCsv(csv);
    expect(rows[0]).toEqual(CLASS_CSV_TITLES);
    expect(rows[0]).toEqual([
      ...CSV_COLUMNS.map((column) => column.header),
      "Name",
      "Amount",
      "Payment Method",
      "Purchase Date",
      "Status",
      "Checkout Session",
    ]);
    expect(rows[1]).toHaveLength(CLASS_CSV_TITLES.length);
    expect(rows[1][0]).toBe("June 23, 2026");
    expect(rows[1][4]).toBe("ada@example.com");
    expect(rows[1][18]).toBe("Ada Lovelace");
    expect(rows[1][19]).toBe("$950.00");
    expect(csv).toContain("Leads the team");
    expect(csv).toContain("cs_test_ada");
    expect(csv).toContain("June 23, 2026");
    expect(csv).toContain("$950.00");

    const past = doc.sessions.find((session) => session.productId === "prod_past")!;
    expect(toClassAttendeeCsv(past)).toContain("refunded");
  });

  it("starts an empty class with the same title row and no data rows", () => {
    const doc = buildClassStatusDocument([product()], [], "2026-05-02T00:00:00.000Z");
    const rows = parseCsv(toClassAttendeeCsv(doc.sessions[0]));
    expect(rows).toEqual([CLASS_CSV_TITLES]);
  });
});

describe("annual sellout report", () => {
  it("uses the weekly forecast ceiling and sums the gap", () => {
    const doc = buildClassStatusDocument(
      [
        product(),
        product({
          id: "prod_past",
          name: "January",
          sessionDate: "2026-01-15",
          dateDisplay: "January 15, 2026",
          priceAchCents: 100000,
          maxSeats: 10,
        }),
        product({ id: "prod_other_year", sessionDate: "2025-12-01", dateDisplay: "December 1, 2025" }),
      ],
      [
        checkout(),
        checkout({ workshopProduct: "prod_past", amountTotal: 100000, checkoutSessionId: "cs_past" }),
      ],
      "2026-05-02T00:00:00.000Z",
    );

    const report = annualSelloutReport(doc.sessions, "2026", "2026-05-02");
    expect(report.rows.map((row) => row.productId)).toEqual(["prod_past", "prod_june"]);

    const past = report.rows[0];
    const pastSession = doc.sessions.find((session) => session.productId === "prod_past")!;
    const pastForecast = forecastSession({
      productId: pastSession.productId,
      date: pastSession.date,
      dateDisplay: pastSession.dateDisplay,
      location: pastSession.location,
      maxSeats: pastSession.maxSeats,
      sold: pastSession.sold,
      remaining: pastSession.remaining,
      isPast: true,
      achCount: 0,
      cardCount: 0,
      achRevenue: 0,
      cardRevenue: 0,
      revenue: pastSession.revenue,
      refundCount: 0,
      refundAmount: 0,
      priceAchAmount: pastSession.priceAchAmount,
      priceCardAmount: null,
    });
    expect(past.fullSellout).toBe(pastForecast.maxRevenue);
    expect(past.fullSellout).toBe(10 * 1000);
    expect(past.actual).toBe(1000);
    expect(past.gap).toBe(9000);

    const june = report.rows[1];
    expect(june.fullSellout).toBe(40 * 950);
    expect(june.actual).toBe(950);
    expect(june.gap).toBe(june.fullSellout - june.actual);
    expect(report.totalGap).toBe(report.totalFullSellout - report.totalActual);

    const csv = annualReportCsv(report);
    const rows = parseCsv(csv);
    expect(rows[0]).toEqual(ANNUAL_CSV_TITLES);
    expect(rows[1]).toEqual(["January 15, 2026", "2026-01-15", "10000", "1000", "9000"]);
    expect(rows[2][0]).toBe("June 23, 2026");
    expect(rows[2]).toHaveLength(ANNUAL_CSV_TITLES.length);
    expect(rows.at(-1)?.[0]).toBe("Total");
    expect(csv).not.toContain("2025-12-01");
  });

  it("starts an empty year with titles, then a zero total", () => {
    const csv = annualReportCsv(annualSelloutReport([], "2026", "2026-05-02"));
    expect(parseCsv(csv)).toEqual([
      ANNUAL_CSV_TITLES,
      ["Total", "", "0", "0", "0"],
    ]);
  });
});

describe("attendees export routes", () => {
  it("serves a class CSV and an annual CSV from the blob", async () => {
    const doc = buildClassStatusDocument([product()], [checkout()], "2026-05-02T00:00:00.000Z");
    const deps = {
      adminKey: "secret",
      today: () => "2026-05-02",
      readClassStatus: async () => doc,
    };

    const csv = await handleAttendeesRequest(
      { httpMethod: "GET", queryStringParameters: { key: "secret", product: "prod_june", format: "csv" } },
      deps,
    );
    expect(csv.headers["Content-Type"]).toContain("text/csv");
    expect(parseCsv(csv.body)[0]).toEqual(CLASS_CSV_TITLES);
    expect(csv.body).toContain("cs_test_ada");

    const emptyClass = await handleAttendeesRequest(
      { httpMethod: "GET", queryStringParameters: { key: "secret", product: "prod_june", format: "csv" } },
      {
        ...deps,
        readClassStatus: async () => buildClassStatusDocument([product()], [], "2026-05-02T00:00:00.000Z"),
      },
    );
    expect(parseCsv(emptyClass.body)).toEqual([CLASS_CSV_TITLES]);

    const annual = await handleAttendeesRequest(
      { httpMethod: "GET", queryStringParameters: { key: "secret", format: "annual", year: "2026" } },
      deps,
    );
    expect(parseCsv(annual.body)[0]).toEqual(ANNUAL_CSV_TITLES);
    expect(annual.body).toContain("38000");
    expect(annual.headers["Content-Disposition"]).toContain("annual-report-2026.csv");

    const empty = await handleAttendeesRequest(
      { httpMethod: "GET", queryStringParameters: { key: "secret", format: "annual", year: "2026" } },
      { ...deps, readClassStatus: async () => null },
    );
    expect(JSON.parse(empty.body)).toEqual({ ready: false });
  });
});
