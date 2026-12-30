import { X } from "lucide-react";
import { Link } from "react-router";
import { ItemImage } from "../../components/ItemImage.tsx";
import { ListLink } from "../../components/ListLink.tsx";
import { Loading, SkeletonList, SkeletonTableRows } from "../../components/Loading.tsx";
import { StatusBadge } from "../../components/ui/StatusBadge.tsx";
import { Table, TableCell, TableHead, TableRow } from "../../components/ui/Table.tsx";
import { formatCents } from "../../lib/money.ts";
import { itemLink } from "./item-link.ts";
import type { Item } from "./items-api.ts";

type ItemListProps = {
  items: Item[];
  openId: string | null;
  /** Replaces the history entry, for choosing another item while one is open. */
  replace: boolean;
};

export function ItemList({ items, openId, replace }: ItemListProps) {
  return (
    <>
      <Table className="hidden wide:table">
        <ItemTableHead />
        <tbody>
          {items.map((item) => (
            <TableRow
              key={item.id}
              selected={item.id === openId}
              className="relative hover:bg-muted"
            >
              <TableCell>
                <div className="flex items-center gap-3">
                  <ItemImage name={item.name} src={item.image_url} className="size-11" />
                  <Link
                    to={itemLink(item.id)}
                    replace={replace}
                    className="min-w-0 font-semibold wrap-anywhere after:absolute after:inset-0"
                  >
                    {item.name}
                  </Link>
                </div>
              </TableCell>
              <TableCell className="wrap-anywhere">{item.sku}</TableCell>
              <TableCell className="text-right tabular-nums">
                {formatCents(item.price_cents)}
              </TableCell>
              <TableCell>
                {item.active ? <StatusBadge tone="good">On sale</StatusBadge> : <HiddenBadge />}
              </TableCell>
            </TableRow>
          ))}
        </tbody>
      </Table>
      <ul className="wide:hidden">
        {items.map((item) => (
          <li key={item.id}>
            <ListLink
              to={itemLink(item.id)}
              title={item.name}
              image={<ItemImage name={item.name} src={item.image_url} className="size-12" />}
              badge={!item.active && <HiddenBadge />}
              detail={item.sku}
              value={formatCents(item.price_cents)}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

export function ItemListLoading() {
  return (
    <Loading>
      <Table className="hidden wide:table">
        <ItemTableHead />
        <tbody>
          <SkeletonTableRows columns={4} />
        </tbody>
      </Table>
      <div className="wide:hidden">
        <SkeletonList image />
      </div>
    </Loading>
  );
}

function ItemTableHead() {
  return (
    <thead>
      <tr>
        <TableHead>Item</TableHead>
        <TableHead className="w-1/5">SKU</TableHead>
        <TableHead className="w-1/8 text-right">Price</TableHead>
        <TableHead className="w-1/5">Status</TableHead>
      </tr>
    </thead>
  );
}

function HiddenBadge() {
  return (
    <StatusBadge tone="neutral" icon={X}>
      Hidden
    </StatusBadge>
  );
}
