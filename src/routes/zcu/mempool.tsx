import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/zcu/mempool")({
  component: MempoolLayout,
});

function MempoolLayout() {
  return <Outlet />;
}
