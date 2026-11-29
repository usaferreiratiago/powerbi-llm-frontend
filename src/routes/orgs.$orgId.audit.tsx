import { createFileRoute } from '@tanstack/react-router'
export const Route = createFileRoute('/orgs/$orgId/audit')({
  component: () => <div className="p-6">Audit (em construção)</div>,
})
