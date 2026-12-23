import { createFileRoute, Outlet } from "@tanstack/react-router";
import { HistoryStatusWarning } from "@/components/zcu/HistoryStatusWarning";

// Layout for the EVM chain. These static routes take precedence over the
// dynamic /$chain segment that TXC and ISK share.
export const Route = createFileRoute("/zcu")({
  component: ZcuLayout,
});

function ZcuLayout() {
  return (
    <>
      <HistoryStatusWarning />
      <Outlet />
    </>
  );
}
