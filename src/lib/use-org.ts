import { useQuery } from "@tanstack/react-query";
import { api, qk, type Role } from "./api";

export const meQuery = { queryKey: qk.me, queryFn: api.me, staleTime: 60_000 };

/** The signed-in user's role in an organization, from /auth/me. */
export function useOrgRole(orgId: string): Role | undefined {
  const { data } = useQuery(meQuery);
  return data?.memberships.find((m) => m.organization.id === orgId)?.role;
}
