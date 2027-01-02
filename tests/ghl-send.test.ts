import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GhlSessionInput } from "../src/lib/ghl-payload";

const sendEmail = vi.hoisted(() => vi.fn());
const retrieveProduct = vi.hoisted(() => vi.fn());

vi.mock("resend", () => ({
  Resend: class {
    emails = { send: sendEmail };
  },
}));

vi.mock("../netlify/functions/lib/stripe.js", () => ({
  stripe: { products: { retrieve: retrieveProduct } },
}));

import { sendPurchaseToGhl } from "../netlify/functions/lib/ghl.js";

function session(overrides: Partial<GhlSessionInput> = {}): GhlSessionInput {
  return {
    id: "cs_test_123",
    customer_email: "fallback@acme.co",
    customer_details: { email: "jane@acme.co", phone: "+16145551212" },
    metadata: {
      workshop_product: "prod_1",
      workshop_session_date: "2026-11-05",
      attendee_first_name: "Jane",
      attendee_last_name: "Doe",
      attendee_company: "Acme Co",
      attendee_job_title: "COO",
      attendee_role_desc: "Runs ops",
    },
    ...overrides,
  };
}

function sentMail() {
  return sendEmail.mock.calls.map((call) => call[0] as {
    from: string;
    to: string;
    subject: string;
    text: string;
  });
}

describe("sendPurchaseToGhl alerts", () => {
  const fetchMock = vi.fn();
  let errorLog: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    sendEmail.mockReset();
    sendEmail.mockResolvedValue({ data: { id: "email_1" }, error: null });
    retrieveProduct.mockReset();
    retrieveProduct.mockResolvedValue({ name: "Great Boss Workshop" });
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("EMAIL_FROM", "Great Boss Workshop <workshop@example.com>");
    vi.stubEnv("GHL_WEBHOOK_URL", "https://ghl.example/hooks/test");
    vi.stubEnv("GHL_FAILURE_EMAIL", "");
    vi.stubEnv("CONTEXT", "deploy-preview");
    errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    errorLog.mockRestore();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("emails the default recipient when GHL_WEBHOOK_URL is unset and logs the skip", async () => {
    vi.stubEnv("GHL_WEBHOOK_URL", "");

    await expect(sendPurchaseToGhl(session())).resolves.toBeUndefined();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalledWith(
      "GoHighLevel webhook skipped: GHL_WEBHOOK_URL is unset",
      "cs_test_123",
    );
    expect(sentMail()).toHaveLength(1);
    expect(sentMail()[0]).toMatchObject({
      from: "Great Boss Workshop <workshop@example.com>",
      to: "agetz.51@gmail.com",
    });
    expect(sentMail()[0].text).toContain("Session id: cs_test_123");
    expect(sentMail()[0].text).toContain("Buyer email: jane@acme.co");
    expect(sentMail()[0].text).toContain("Reason: GHL_WEBHOOK_URL is unset");
    expect(sentMail()[0].text).not.toMatch(/card|cvc|4242|payment_method/i);
  });

  it("emails GHL_FAILURE_EMAIL when the webhook returns a non-OK status", async () => {
    vi.stubEnv("GHL_FAILURE_EMAIL", "ops@example.com");
    vi.stubEnv("CONTEXT", "production");
    fetchMock.mockResolvedValue({ ok: false, status: 502 });

    await sendPurchaseToGhl(session());

    expect(errorLog).toHaveBeenCalledWith("GoHighLevel webhook failed:", 502, "cs_test_123");
    expect(sentMail()).toHaveLength(1);
    expect(sentMail()[0].to).toBe("ops@example.com");
    expect(sentMail()[0].text).toContain("Reason: HTTP 502");
    expect(sentMail()[0].text).toContain("Buyer email: jane@acme.co");
  });

  it("emails the failure alert when the webhook times out or throws", async () => {
    const timeout = new Error("The operation was aborted due to timeout");
    timeout.name = "TimeoutError";
    fetchMock.mockRejectedValue(timeout);

    await sendPurchaseToGhl(session({ customer_details: null }));

    expect(errorLog).toHaveBeenCalledWith(
      "GoHighLevel webhook error:",
      "cs_test_123",
      timeout,
    );
    expect(sentMail()).toHaveLength(1);
    expect(sentMail()[0].text).toContain("Buyer email: fallback@acme.co");
    expect(sentMail()[0].text).toContain("Reason: The operation was aborted due to timeout");
  });

  it("still resolves when the failure alert email throws", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    sendEmail.mockRejectedValue(new Error("resend down"));

    await expect(sendPurchaseToGhl(session())).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith(
      "GoHighLevel failure email error:",
      "cs_test_123",
      expect.any(Error),
    );
  });

  it("emails the posted payload after a successful post outside production", async () => {
    vi.stubEnv("CONTEXT", "branch-deploy");
    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    await sendPurchaseToGhl(session());

    expect(fetchMock).toHaveBeenCalledOnce();
    const posted = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(sentMail()).toHaveLength(1);
    expect(sentMail()[0].to).toBe("agetz.51@gmail.com");
    expect(sentMail()[0].subject).toContain("cs_test_123");
    expect(JSON.parse(sentMail()[0].text)).toEqual(posted);
    expect(sentMail()[0].text).not.toMatch(/card|cvc|4242|amount|payment_method/i);
  });

  it("does not email the payload after a successful post in production", async () => {
    vi.stubEnv("CONTEXT", "production");
    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    await sendPurchaseToGhl(session());

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("still resolves when the success payload email throws", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    sendEmail.mockRejectedValue(new Error("resend down"));

    await expect(sendPurchaseToGhl(session())).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith(
      "GoHighLevel success payload email error:",
      "cs_test_123",
      expect.any(Error),
    );
  });

  it("emails the payload copy when CONTEXT is unset, as in local runs", async () => {
    vi.stubEnv("CONTEXT", "");
    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    await sendPurchaseToGhl(session());

    expect(sentMail()).toHaveLength(1);
    expect(JSON.parse(sentMail()[0].text).stripe_checkout_session_id).toBe("cs_test_123");
  });
});
