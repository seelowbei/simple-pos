import {
  Clock,
  Package,
  Plus,
  ReceiptText,
  Search,
  ShoppingCart,
  TriangleAlert,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { AmountList, AmountRow } from "../components/AmountList.tsx";
import { ItemImage } from "../components/ItemImage.tsx";
import { Banner } from "../components/layout/Banner.tsx";
import { BottomBar } from "../components/layout/BottomBar.tsx";
import { ownerNavItems } from "../components/layout/nav-items.ts";
import { PhoneHeader, PhoneHeaderAction } from "../components/layout/PhoneHeader.tsx";
import { PhoneMenu } from "../components/layout/PhoneMenu.tsx";
import { SidePanel, SplitLayout } from "../components/layout/SplitLayout.tsx";
import { TopMenu } from "../components/layout/TopMenu.tsx";
import { ListLink } from "../components/ListLink.tsx";
import { Loading, SkeletonList, SkeletonTableRows } from "../components/Loading.tsx";
import { QuantityStepper } from "../components/QuantityStepper.tsx";
import { StateMessage } from "../components/StateMessage.tsx";
import { buttonVariants } from "../components/ui/button-variants.ts";
import { Button } from "../components/ui/Button.tsx";
import { CheckboxField } from "../components/ui/CheckboxField.tsx";
import { Input, Select } from "../components/ui/controls.tsx";
import { Field } from "../components/ui/Field.tsx";
import { Notice } from "../components/ui/Notice.tsx";
import { StatusBadge } from "../components/ui/StatusBadge.tsx";
import { Table, TableCell, TableHead, TableRow } from "../components/ui/Table.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/Tabs.tsx";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 border-b py-6">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Samples() {
  const [quantity, setQuantity] = useState(2);
  return (
    <>
      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          <Button size="large">Pay $12.85</Button>
          <Button size="large" disabled>
            Pay
          </Button>
          <Button busy>Saving</Button>
          <Button variant="outline">Open invoice</Button>
          <Button variant="ghost">Remove</Button>
          <Button size="small">Add item</Button>
          <Button variant="muted" size="icon" aria-label="Add one Kopi C">
            <Plus aria-hidden className="size-4.5" />
          </Button>
        </div>
      </Section>
      <Section title="Fields">
        <div className="grid max-w-xl gap-4 wide:grid-cols-2">
          <Field label="Code" hint="Leave empty and we’ll make one up.">
            {(control) => <Input {...control} placeholder="For example, KOPI10" />}
          </Field>
          <Field label="Type">
            {(control) => (
              <Select {...control}>
                <option>Percentage</option>
                <option>Fixed amount</option>
              </Select>
            )}
          </Field>
          <Field label="First day">
            {(control) => <Input {...control} type="date" defaultValue="2026-12-29" />}
          </Field>
          <Field label="Price, including GST" error="Enter a price, such as 5.50.">
            {(control) => <Input {...control} defaultValue="5.5.0" />}
          </Field>
        </div>
        <CheckboxField
          label="This shop is GST-registered"
          hint="Your prices already include GST. Invoices will show the amount."
          defaultChecked
        />
      </Section>
      <Section title="Statuses and notices">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge tone="good">Paid</StatusBadge>
          <StatusBadge tone="warning">Part refunded</StatusBadge>
          <StatusBadge tone="problem">Cancelled</StatusBadge>
          <StatusBadge tone="neutral">Unpaid</StatusBadge>
          <StatusBadge tone="neutral" icon={X}>
            Hidden
          </StatusBadge>
          <StatusBadge tone="problem" icon={TriangleAlert} size="large">
            Demo: do not pay
          </StatusBadge>
        </div>
        <Notice tone="warning" alert>
          <strong className="font-semibold">You’re offline.</strong> Your sale is still here.
        </Notice>
        <Notice tone="problem">
          <strong className="font-semibold">Not saved.</strong> Fix the 2 fields below.
        </Notice>
      </Section>
      <Section title="Tabs">
        <Tabs defaultValue="paynow" className="max-w-105">
          <TabsList aria-label="Payment method">
            <TabsTrigger value="paynow">PayNow</TabsTrigger>
            <TabsTrigger value="cash">Cash</TabsTrigger>
          </TabsList>
          <TabsContent value="paynow" className="pt-3">
            PayNow content
          </TabsContent>
          <TabsContent value="cash" className="pt-3">
            Cash content
          </TabsContent>
        </Tabs>
      </Section>
      <Section title="Quantity and images">
        <div className="flex flex-wrap items-center gap-4">
          <QuantityStepper itemName="Kopi O" value={quantity} onChange={setQuantity} />
          <QuantityStepper
            itemName="Kopi O"
            value={quantity}
            onChange={setQuantity}
            variant="plain"
          />
          <ItemImage name="Barley water" src={null} className="size-11" />
          <ItemImage name="Barley water" src={null} className="size-18" />
          <ItemImage name="Simple POS" src="/apple-touch-icon.png" className="size-18" />
        </div>
      </Section>
      <Section title="Table">
        <Table>
          <thead>
            <tr>
              <TableHead>Order</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Status</TableHead>
            </tr>
          </thead>
          <tbody>
            {["ORD-001049", "ORD-001048", "ORD-001047"].map((order, index) => (
              <TableRow key={order} selected={index === 1}>
                <TableCell className="font-semibold">{order}</TableCell>
                <TableCell className="text-right tabular-nums">$12.85</TableCell>
                <TableCell>
                  <StatusBadge tone="good">Paid</StatusBadge>
                </TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
      </Section>
      <Section title="List for narrow screens">
        <div className="max-w-md">
          <ListLink
            to="/orders"
            title="ORD-001044"
            badge={<StatusBadge tone="warning">Part refunded</StatusBadge>}
            detail="4:02 pm, cash"
            value="$31.50"
          />
          <ListLink
            to="/items"
            title="Barley water"
            image={<ItemImage name="Barley water" src={null} className="size-12" />}
            detail="DR-06"
            value="$1.70"
          />
        </div>
      </Section>
      <Section title="Loading">
        <div className="grid items-start gap-6 wide:grid-cols-2">
          <Loading>
            <SkeletonList rows={4} image />
          </Loading>
          <Loading label="Loading orders">
            <Table>
              <thead>
                <tr>
                  <TableHead>Order</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Total</TableHead>
                </tr>
              </thead>
              <tbody>
                <SkeletonTableRows rows={4} columns={3} />
              </tbody>
            </Table>
          </Loading>
        </div>
      </Section>
      <Section title="Empty states">
        <div className="grid gap-4 wide:grid-cols-2">
          <StateMessage
            icon={Package}
            title="Add your first item"
            detail="Items you add appear here, ready to sell."
            action={<Button size="large">Add item</Button>}
          />
          <StateMessage
            icon={Search}
            title="No items match “kopi peng”"
            detail="Check the spelling, or search by SKU."
            action={<Button variant="outline">Clear search</Button>}
          />
          <StateMessage
            icon={ReceiptText}
            title="No orders on 25 Dec 2026"
            detail="Choose other dates to see more orders."
          />
          <div className="flex rounded-tile bg-muted">
            <StateMessage
              icon={ShoppingCart}
              heading="h3"
              title="No items yet"
              detail="Choose an item to start a sale."
            />
          </div>
        </div>
      </Section>
      <Section title="Error states">
        <div className="grid gap-4 wide:grid-cols-2">
          <StateMessage
            tone="problem"
            title="Items didn’t load"
            detail="Something went wrong on our side. Your current sale is still here."
            action={<Button size="large">Try again</Button>}
          />
          <StateMessage
            icon={Search}
            alert
            title="We can’t find that page"
            detail="The link may be wrong, or the demo shop may have been reset."
            action={
              <Link to="/" className={buttonVariants({ size: "large" })}>
                Go to Sell
              </Link>
            }
          />
          <StateMessage
            icon={Clock}
            alert
            title="This QR has expired"
            detail="Make a new QR for the customer to scan."
          />
          <StateMessage
            tone="warning"
            title="We can’t confirm this payment yet"
            detail="Stripe hasn’t given us a clear answer. Don’t take another payment until you’ve checked again."
          />
          <StateMessage
            tone="problem"
            title="The payment didn’t go through"
            detail="The customer can try again with a new QR, or pay with cash."
            action={
              <>
                <Button size="large">New QR</Button>
                <Button variant="outline">Pay with cash</Button>
              </>
            }
          />
        </div>
      </Section>
      <Section title="Always light">
        <div className="always-light max-w-sm rounded-tile p-4">
          <AmountList>
            <AmountRow label="Subtotal" cents={1650} tone="muted" />
            <AmountRow label="Total" cents={1285} tone="total" />
          </AmountList>
        </div>
      </Section>
    </>
  );
}

export function Gallery() {
  const [screen, setScreen] = useState<"list" | "detail">("list");
  const signOut = () => {};
  const shortBanner = <Banner>Shared demo shop. Resets at 4:00 am.</Banner>;

  return (
    <div className="flex min-h-dvh flex-col wide:h-dvh">
      {shortBanner}
      <TopMenu shopName="Demo shop" shops={[]} navItems={ownerNavItems} onSignOut={signOut} />
      {screen === "list" ? (
        <PhoneHeader title="Demo shop">
          <PhoneMenu
            shopName="Demo shop"
            shops={[]}
            navItems={ownerNavItems}
            banner={shortBanner}
            onSignOut={signOut}
          />
        </PhoneHeader>
      ) : (
        <PhoneHeader title="Current sale" onBack={() => setScreen("list")}>
          <PhoneHeaderAction onClick={signOut}>Clear</PhoneHeaderAction>
        </PhoneHeader>
      )}
      <div className="hidden min-h-0 flex-1 wide:flex">
        <SplitLayout
          panel={
            <SidePanel title="Current sale" action={<Button variant="ghost">Clear</Button>}>
              <AmountList className="mt-auto">
                <AmountRow label="Subtotal" cents={1650} tone="muted" />
                <AmountRow label="Discount 10%" cents={-165} />
                <AmountRow label="WELCOME2" cents={-200} />
                <AmountRow label="Total" cents={1285} tone="total" />
              </AmountList>
              <Button size="large" className="mt-6 w-full">
                Pay $12.85
              </Button>
            </SidePanel>
          }
        >
          <h1 className="text-3xl font-semibold">Components</h1>
          <Samples />
        </SplitLayout>
      </div>
      <main className="flex-1 px-4 wide:hidden">
        <Samples />
      </main>
      <BottomBar className="wide:hidden">
        <Button size="large" className="w-full justify-between" onClick={() => setScreen("detail")}>
          <span>View sale, 7 items</span>
          <span className="tabular-nums">$12.85</span>
        </Button>
      </BottomBar>
    </div>
  );
}
