import { useQuery } from "@tanstack/react-query";
import { api, qk, type Role } from "./api";

export const meQuery = { queryKey: qk.me, queryFn: api.me, staleTime: 60_000 };

type MembershipLike = {
  role?: Role;
  organization?: { id?: string };
  organizationId?: string;
};

/** The signed-in user's role in an organization, from /auth/me. */
export function useOrgRole(orgId: string): Role | undefined {
  const { data } = useQuery(meQuery);
  const memberships = data?.memberships as MembershipLike[] | undefined;

  return memberships?.find(
    (m) => (m.organization?.id ?? m.organizationId) === orgId,
  )?.role;
}
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
