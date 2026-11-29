import { createFileRoute } from '@tanstack/react-router'
export const Route = createFileRoute('/orgs/$orgId/members')({
  component: () => <div className="p-6">Members (em construção)</div>,
})
