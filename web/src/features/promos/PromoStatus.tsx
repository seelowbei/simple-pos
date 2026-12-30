import { X } from "lucide-react";
import { StatusBadge } from "../../components/ui/StatusBadge.tsx";
import type { Promo } from "./promos-api.ts";

const badges = {
  active: { tone: "good", label: "Active" },
  scheduled: { tone: "neutral", label: "Scheduled" },
  used_up: { tone: "warning", label: "Used up" },
  ended: { tone: "neutral", icon: X, label: "Ended" },
  inactive: { tone: "neutral", icon: X, label: "Inactive" },
} as const;

export function PromoStatus({ status }: { status: Promo["status"] }) {
  const { label, ...badge } = badges[status];
  return <StatusBadge {...badge}>{label}</StatusBadge>;
}
