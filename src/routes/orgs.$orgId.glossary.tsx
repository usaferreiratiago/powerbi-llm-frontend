import { createFileRoute } from '@tanstack/react-router'
export const Route = createFileRoute('/orgs/$orgId/glossary')({
  component: () => <div className="p-6">Glossary (em construção)</div>,
})
