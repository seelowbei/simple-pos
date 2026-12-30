import { Link } from "react-router";
import { ListLink } from "../../components/ListLink.tsx";
import { Loading, SkeletonList, SkeletonTableRows } from "../../components/Loading.tsx";
import { Table, TableCell, TableHead, TableRow } from "../../components/ui/Table.tsx";
import { formatShortDateTime, formatTime } from "../../lib/dates.ts";
import { formatCents } from "../../lib/money.ts";
import { orderLink } from "./order-link.ts";
import { orderState, paymentMethodText, timeAndMethod } from "./order-text.ts";
import { OrderBadge } from "./OrderBadge.tsx";
import type { OrderSummary } from "./orders-api.ts";

const invoiceColumn = "hidden @3xl:table-cell";
const paymentColumn = "hidden @2xl:table-cell";

type OrderListProps = {
  orders: OrderSummary[];
  oneDay: boolean;
  openId: string | null;
  replace: boolean;
};

export function OrderList({ orders, oneDay, openId, replace }: OrderListProps) {
  const timeOf = oneDay ? formatTime : formatShortDateTime;
  return (
    <>
      <div className="@container hidden wide:block">
        <Table>
          <OrderTableHead />
          <tbody>
            {orders.map((order) => (
              <TableRow
                key={order.id}
                selected={order.id === openId}
                className="relative hover:bg-muted"
              >
                <TableCell className="whitespace-nowrap">
                  <Link
                    to={orderLink(order.id)}
                    replace={replace}
                    className="font-semibold after:absolute after:inset-0"
                  >
                    {order.order_no}
                  </Link>
                </TableCell>
                <TableCell className="whitespace-nowrap">{timeOf(order.created_at)}</TableCell>
                <TableCell className={invoiceColumn}>{order.invoice_no}</TableCell>
                <TableCell className={paymentColumn}>
                  {order.payment_method && paymentMethodText[order.payment_method]}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatCents(order.total_cents)}
                </TableCell>
                <TableCell>
                  <OrderBadge state={orderState(order)} />
                </TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
      </div>
      <ul className="wide:hidden">
        {orders.map((order) => (
          <li key={order.id}>
            <ListLink
              to={orderLink(order.id)}
              title={order.order_no}
              badge={<OrderBadge state={orderState(order)} />}
              detail={timeAndMethod(timeOf(order.created_at), order)}
              value={formatCents(order.total_cents)}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

export function OrderListLoading() {
  return (
    <Loading>
      <div className="hidden wide:block">
        <Table>
          <OrderTableHead allColumns />
          <tbody>
            <SkeletonTableRows columns={6} />
          </tbody>
        </Table>
      </div>
      <div className="wide:hidden">
        <SkeletonList />
      </div>
    </Loading>
  );
}

function OrderTableHead({ allColumns = false }: { allColumns?: boolean }) {
  return (
    <thead>
      <tr>
        <TableHead>Order</TableHead>
        <TableHead>Time</TableHead>
        <TableHead className={allColumns ? undefined : invoiceColumn}>Invoice</TableHead>
        <TableHead className={allColumns ? undefined : paymentColumn}>Payment</TableHead>
        <TableHead className="text-right">Total</TableHead>
        <TableHead className="w-1/5">Status</TableHead>
      </tr>
    </thead>
  );
}
