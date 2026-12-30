import { Undo2 } from "lucide-react";
import { StatusBadge } from "../../components/ui/StatusBadge.tsx";
import type { OrderState } from "./order-text.ts";

export function OrderBadge({ state }: { state: OrderState }) {
  switch (state) {
    case "unpaid":
      return <StatusBadge tone="neutral">Unpaid</StatusBadge>;
    case "paid":
      return <StatusBadge tone="good">Paid</StatusBadge>;
    case "part_refunded":
      return <StatusBadge tone="warning">Part refunded</StatusBadge>;
    case "refunded":
      return (
        <StatusBadge tone="neutral" icon={Undo2}>
          Refunded
        </StatusBadge>
      );
    case "cancelled":
      return <StatusBadge tone="problem">Cancelled</StatusBadge>;
  }
}
