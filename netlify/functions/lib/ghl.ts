import { stripe } from "./stripe.js";
import { sendGhlFailureAlert, sendGhlSuccessPayloadCopy } from "./email.js";
import { buildGhlPurchasePayload, type GhlSessionInput } from "../../../src/lib/ghl-payload.js";

/**
 * POST the purchase to the GoHighLevel inbound webhook. Never throws: a CRM
 * outage must not make the Stripe webhook fail (Stripe would retry and
 * re-send the confirmation email). Failures, timeouts, and a missing URL
 * email GHL_FAILURE_EMAIL. Outside production, a successful post also emails
 * the payload so a preview purchase can be checked.
 */
export async function sendPurchaseToGhl(session: GhlSessionInput): Promise<void> {
  const url = process.env.GHL_WEBHOOK_URL;
  if (!url) {
    console.error("GoHighLevel webhook skipped: GHL_WEBHOOK_URL is unset", session.id);
    await notifyGhlFailure(session, "GHL_WEBHOOK_URL is unset");
    return;
  }

  try {
    const eventName = await getEventName(session.metadata?.workshop_product);
    const payload = buildGhlPurchasePayload(session, eventName);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.error("GoHighLevel webhook failed:", res.status, session.id);
      await notifyGhlFailure(session, `HTTP ${res.status}`);
      return;
    }
    if (process.env.CONTEXT !== "production") {
      await notifyGhlSuccess(session.id, payload);
    }
  } catch (err) {
    console.error("GoHighLevel webhook error:", session.id, err);
    await notifyGhlFailure(session, errorReason(err));
  }
}

function buyerEmail(session: GhlSessionInput): string {
  return session.customer_details?.email ?? session.customer_email ?? "";
}

function errorReason(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return String(err);
}

async function notifyGhlFailure(session: GhlSessionInput, reason: string): Promise<void> {
  try {
    await sendGhlFailureAlert({
      sessionId: session.id,
      buyerEmail: buyerEmail(session),
      reason,
    });
  } catch (err) {
    console.error("GoHighLevel failure email error:", session.id, err);
  }
}

async function notifyGhlSuccess(
  sessionId: string,
  payload: ReturnType<typeof buildGhlPurchasePayload>,
): Promise<void> {
  try {
    await sendGhlSuccessPayloadCopy(payload);
  } catch (err) {
    console.error("GoHighLevel success payload email error:", sessionId, err);
  }
}

// Name lives on the Stripe product, not the checkout session. Best-effort so a
// lookup failure doesn't block the CRM push.
async function getEventName(productId: string | undefined): Promise<string> {
  if (!productId) return "";
  try {
    return (await stripe.products.retrieve(productId)).name;
  } catch (err) {
    console.error("Event name lookup failed:", productId, err);
    return "";
  }
}
