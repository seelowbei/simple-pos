import { useState } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { Table, TableCell, TableHead, TableRow } from "../../components/ui/Table.tsx";
import { formatCents } from "../../lib/money.ts";
import type { SalesReport } from "./use-report.ts";

const TOP_COUNT = 5;

/** More of an item can be refunded than sold in the chosen dates. */
const formatQty = (qty: number) => `${qty < 0 ? "−" : ""}${Math.abs(qty).toLocaleString("en-SG")}`;

export function TopItems({ items }: { items: SalesReport["by_item"] }) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? items : items.slice(0, TOP_COUNT);
  return (
    <>
      <Table>
        <thead>
          <tr>
            <TableHead className="pl-0 wide:pl-3">Item</TableHead>
            <TableHead className="text-right">Sold</TableHead>
            <TableHead className="pr-0 text-right whitespace-nowrap wide:pr-3">Net sales</TableHead>
          </tr>
        </thead>
        <tbody>
          {shown.map(({ item_id, name, qty, net_sales_cents }) => (
            <TableRow key={item_id}>
              <TableCell className="pl-0 font-semibold wrap-anywhere wide:pl-3">{name}</TableCell>
              <TableCell className="text-right tabular-nums">{formatQty(qty)}</TableCell>
              <TableCell className="pr-0 text-right tabular-nums wide:pr-3">
                {formatCents(net_sales_cents)}
              </TableCell>
            </TableRow>
          ))}
        </tbody>
      </Table>
      {items.length > TOP_COUNT && (
        <Button
          variant="outline"
          size="small"
          className="mt-3"
          onClick={() => setShowAll(!showAll)}
        >
          {showAll ? `Show top ${TOP_COUNT}` : `Show all ${items.length} items`}
        </Button>
      )}
    </>
  );
}
