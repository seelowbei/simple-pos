import type { ReactNode } from "react";
import { AmountList, AmountRow } from "../../components/AmountList.tsx";
import type { SalesReport } from "./use-report.ts";

type Method = SalesReport["by_payment_method"][number]["method"];

const methods: Record<Method, string> = {
  cash: "Cash",
  paynow_stripe: "PayNow, Stripe",
  paynow_manual: "PayNow, own QR",
  none: "No payment needed",
};

export function Breakdowns({ report }: { report: SalesReport }) {
  const { by_payment_method, by_promo_code, cash, gst } = report;
  return (
    <>
      <Breakdown title="By payment method" hint="Before refunds.">
        {by_payment_method.length > 0 ? (
          <AmountList>
            {by_payment_method.map(({ method, total_cents }) => (
              <AmountRow key={method} label={methods[method]} cents={total_cents} />
            ))}
          </AmountList>
        ) : (
          <None>No payments on these dates.</None>
        )}
      </Breakdown>
      <Breakdown title="Cash">
        <AmountList>
          <AmountRow label="Cash sales" cents={cash.sales_cents} />
          <AmountRow label="Cash refunds" cents={-cash.refunds_cents} />
          <NetRow label="Net cash" cents={cash.net_cents} />
        </AmountList>
      </Breakdown>
      {(gst.sales_cents !== 0 || gst.refunds_cents !== 0) && (
        <Breakdown title="GST">
          <AmountList>
            <AmountRow label="On sales" cents={gst.sales_cents} />
            <AmountRow label="On refunds" cents={-gst.refunds_cents} />
            <NetRow label="Net GST" cents={gst.net_cents} />
          </AmountList>
        </Breakdown>
      )}
      <Breakdown title="Promo codes">
        {by_promo_code.length > 0 ? (
          <AmountList>
            {by_promo_code.map(({ code, order_count, discount_cents }) => (
              <AmountRow
                key={code}
                label={`${code}, ${order_count.toLocaleString("en-SG")} ${order_count === 1 ? "order" : "orders"}`}
                cents={-discount_cents}
              />
            ))}
          </AmountList>
        ) : (
          <None>No promo codes used on these dates.</None>
        )}
      </Breakdown>
      <p className="mt-auto pt-5 text-[15px] text-muted-foreground">
        These are sales, not bank receipts. Stripe takes its fees separately.
      </p>
    </>
  );
}

type BreakdownProps = { title: string; hint?: string; children: ReactNode };

function Breakdown({ title, hint, children }: BreakdownProps) {
  return (
    <section className="border-t py-5 wide:border-t-0 wide:py-3 wide:first:pt-0">
      <h2 className="text-xl font-semibold">{title}</h2>
      {hint && <p className="text-[15px] text-muted-foreground">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function NetRow({ label, cents }: { label: string; cents: number }) {
  return (
    <div className="border-t pt-2">
      <AmountRow label={label} cents={cents} tone="strong" />
    </div>
  );
}

const None = ({ children }: { children: string }) => (
  <p className="text-muted-foreground">{children}</p>
);
