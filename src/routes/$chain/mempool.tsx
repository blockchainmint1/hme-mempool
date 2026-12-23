import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/$chain/mempool")({
  component: MempoolLayout,
});

function MempoolLayout() {
  return <Outlet />;
}
