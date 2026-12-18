import { Suspense } from "react";
import { TicketView } from "@/components/TicketView";

async function TicketPageContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TicketView orderId={id} />;
}

export default function OrderTicketPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<p className="muted">Loading e-ticket...</p>}>
      <TicketPageContent params={params} />
    </Suspense>
  );
}
