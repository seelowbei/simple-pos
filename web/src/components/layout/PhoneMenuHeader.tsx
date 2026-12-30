import { PhoneHeader } from "./PhoneHeader.tsx";
import { PhoneMenu } from "./PhoneMenu.tsx";
import { useMenu } from "./use-menu.ts";

type PhoneMenuHeaderProps = {
  /** The page name. Left out on the sale page, which shows the shop name. */
  title?: string;
};

/** The narrow-screen header with the menu button, for pages opened from the menu. */
export function PhoneMenuHeader({ title }: PhoneMenuHeaderProps) {
  const menu = useMenu();
  return (
    <PhoneHeader title={title ?? menu.shopName}>
      <PhoneMenu {...menu} />
    </PhoneHeader>
  );
}
