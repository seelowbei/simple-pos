import { createHmac } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { PORT, SIGNING_PHRASE, STRIPE_PORT } from "./settings.ts";

const address = `http://localhost:${STRIPE_PORT}`;
const app = `http://localhost:${PORT}`;

type Payment = {
  id: string;
  account: string;
  status: string;
  amount: number;
  amount_received: number;
  currency: string;
  livemode: false;
  metadata: Record<string, string>;
  next_action: object | null;
};

const payments = new Map<string, Payment>();

const account = (id: string) => ({
  id,
  charges_enabled: true,
  details_submitted: true,
  requirements: { currently_due: [], past_due: [] },
  capabilities: { paynow_payments: "active" },
});

function createPayment(form: URLSearchParams, accountId: string, attempt: string) {
  const id = `pi_${attempt}`;
  const payment = payments.get(id) ?? {
    id,
    account: accountId,
    status: "requires_action",
    amount: Number(form.get("amount")),
    amount_received: 0,
    currency: form.get("currency")!,
    livemode: false,
    metadata: {
      attempt_id: form.get("metadata[attempt_id]")!,
      order_id: form.get("metadata[order_id]")!,
    },
    next_action: { paynow_display_qr_code: { data: `${address}/scan/${id}` } },
  };
  payments.set(id, payment);
  return payment;
}

async function sendWebhook(payment: Payment) {
  const type = `payment_intent.${payment.status === "succeeded" ? "succeeded" : "payment_failed"}`;
  const { account, ...object } = payment;
  const body = JSON.stringify({ type, livemode: false, account, data: { object } });
  const time = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", SIGNING_PHRASE).update(`${time}.${body}`).digest("hex");
  const { status } = await fetch(`${app}/api/webhooks/stripe`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Stripe-Signature": `t=${time},v1=${signature}`,
    },
    body,
  });
  return status;
}

/** Return a status with a JSON body. */
async function answer(request: IncomingMessage): Promise<[number, object]> {
  const { pathname, searchParams } = new URL(request.url!, address);
  let body = "";
  for await (const chunk of request) body += chunk;
  const form = new URLSearchParams(body);
  const [, area, name, id, action] = pathname.split("/");

  if (area === "scan") {
    const payment = payments.get(name!)!;
    const paid = searchParams.get("result") === "paid";
    payment.status = paid ? "succeeded" : "requires_payment_method";
    payment.amount_received = paid ? payment.amount : 0;
    payment.next_action = null;
    return [searchParams.get("webhook") === "off" ? 200 : await sendWebhook(payment), {}];
  }
  switch (`${request.method} ${name}`) {
    case "GET accounts":
      return [200, account(id!)];
    case "POST payment_intents": {
      if (!id) {
        const { "stripe-account": accountId, "idempotency-key": attempt } = request.headers;
        return [200, createPayment(form, accountId as string, attempt as string)];
      }
      const payment = payments.get(id)!;
      if (action !== "cancel" || payment.status === "succeeded") {
        return [400, { error: { code: "payment_intent_unexpected_state" } }];
      }
      Object.assign(payment, { status: "canceled", next_action: null });
      return [200, payment];
    }
    case "GET payment_intents":
      return [200, payments.get(id!)!];
  }
  return [404, { error: { code: "unknown_route" } }];
}

/** Stands in for Stripe. Opening a QR's address with `?result=paid` or `failed` is the customer. */
export function startStripe() {
  createServer((request, response) => {
    answer(request).then(
      ([status, body]) => {
        response.writeHead(status, { "Content-Type": "application/json" });
        response.end(JSON.stringify(body));
      },
      (error) => response.writeHead(500).end(String(error)),
    );
  }).listen(STRIPE_PORT, "localhost");
}
