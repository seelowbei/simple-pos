import { Link } from "react-router";
import { Notice } from "../../components/ui/Notice.tsx";
import { orderLink } from "./order-link.ts";
import { warningText } from "./order-text.ts";
import type { PaymentWarning } from "./orders-api.ts";

type PaymentWarningsProps = {
  warnings: PaymentWarning[];
  link?: { replace: boolean };
  className?: string;
};

export function PaymentWarnings({ warnings, link, className }: PaymentWarningsProps) {
  if (warnings.length === 0) return null;
  return (
    <div className={className}>
      {warnings.map((warning, index) => (
        <Notice key={index} tone="warning" className="relative mb-2 last:mb-0">
          {link && (
            <>
              <Link
                to={orderLink(warning.order_id)}
                replace={link.replace}
                className="font-semibold underline after:absolute after:inset-0"
              >
                {warning.order_no}
              </Link>
              :{" "}
            </>
          )}
          {warningText(warning)}
        </Notice>
      ))}
    </div>
  );
}
