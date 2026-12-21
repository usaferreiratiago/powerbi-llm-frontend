// Typed client for the PowerBI-LLM-FrontEnd Platform (NestJS) API. Browser-only: token and base URL live in localStorage.
export type Role = "OWNER" | "ADMIN" | "EDITOR" | "VIEWER";
export type SourceType = "POWER_BI" | "BIGQUERY" | "OTHER";
export type ModelStatus = "Draft" | "Enriched" | "Approved" | "Archived";

export interface Organization {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
}

export interface Me {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
  jobTitle?: string | null;
  phone?: string | null;
  memberships: {
    role: Role;
    organization: Pick<Organization, "id" | "name" | "slug">;
  }[];
}

export interface UserMembership {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  role: Role;
  createdAt: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  jobTitle: string | null;
  phone: string | null;
  isActive: boolean;
  hasPassword?: boolean;
  createdAt: string;
  updatedAt: string;
  memberships?: UserMembership[];
}

export interface CreateUserInput {
  name: string;
  email: string;
  jobTitle?: string | null;
  phone?: string | null;
  password?: string;
  avatarUrl?: string | null;
  organizationId?: string;
  role?: Role;
  isActive?: boolean;
}

export interface UpdateUserInput {
  name?: string;
  email?: string;
  jobTitle?: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
  isActive?: boolean;
}

export interface Member {
  id: string;
  role: Role;
  user: { id: string; email: string; name: string };
}

export interface SemanticModel {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  sourceType: SourceType;
  status: ModelStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Measure {
  id: string;
  semanticModelId: string;
  name: string;
  expression: string;
  description: string | null;
  businessDefinition: string | null;
  synonyms: string[];
  approved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GlossaryTerm {
  id: string;
  term: string;
  definition: string;
  synonyms: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  metadata: unknown;
  createdAt: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface LlmContext {
  model: { id: string; name: string; version: number };
  measures: Omit<Measure, "id" | "semanticModelId" | "approved" | "createdAt" | "updatedAt">[];
  glossary: Omit<GlossaryTerm, "id" | "createdAt" | "updatedAt">[];
}

export interface MeasureInput {
  name: string;
  expression: string;
  description?: string;
  businessDefinition?: string;
  synonyms?: string[];
}

export interface GlossaryInput {
  term: string;
  definition: string;
  synonyms?: string[];
}

export interface ModelInput {
  name: string;
  description?: string;
  sourceType?: SourceType;
}

export interface AuthMessageResponse {
  message: string;
}

export interface MicrosoftLoginUrlResponse {
  authorizationUrl: string;
}

export interface FabricConfigInput {
  entraClientId?: string;
  entraClientSecret?: string;
  entraTenantId?: string;
  entraRedirectUri?: string;
  pbiTenantId?: string;
  pbiClientId?: string;
  pbiClientSecret?: string;
  pbiWorkspaceId?: string;
  pbiDatasetId?: string;
  mcpEndpoint?: string;
  isActive?: boolean;
}

export interface FabricConfigResponse {
  organizationId: string;
  configured: boolean;
  source: "database" | "environment";
  entraClientId: string | null;
  entraTenantId: string | null;
  entraRedirectUri: string | null;
  entraClientSecretHint: string | null;
  pbiTenantId: string | null;
  pbiClientId: string | null;
  pbiWorkspaceId: string | null;
  pbiDatasetId: string | null;
  pbiClientSecretHint: string | null;
  mcpEndpoint: string;
  queryTool: string;
  schemaTool: string;
  isActive: boolean;
  updatedAt?: string;
}

export interface FabricStatusResponse {
  organizationId: string;
  endpoint: string;
  queryTool: string;
  schemaTool: string;
  oauthScope: string;
  configSource: "database" | "environment";
  hasDefaultToken: boolean;
  hasServicePrincipal: boolean;
  requiresDelegatedUserToken: boolean;
  hasAccessTokenConfigured: boolean;
  pbiWorkspaceId: string | null;
  pbiDatasetId: string | null;
  semanticModelId: string | null;
  semanticModelCount: number;
  probeRequested: boolean;
}

const TOKEN_KEY = "pbi-llm.token";
const URL_KEY = "pbi-llm.apiUrl";
const DEFAULT_URL = (import.meta.env["VITE_API_URL"] as string | undefined) ?? "http://localhost:3000";

export const ROLE_RANK: Record<Role, number> = { VIEWER: 0, EDITOR: 1, ADMIN: 2, OWNER: 3 };
export const can = (role: Role | undefined, min: Role) => !!role && ROLE_RANK[role] >= ROLE_RANK[min];

export const session = {
  getToken: () => (typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY)),
  setToken: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
  getApiUrl: () => (typeof window === "undefined" ? DEFAULT_URL : localStorage.getItem(URL_KEY) ?? DEFAULT_URL),
  setApiUrl: (u: string) => localStorage.setItem(URL_KEY, u.replace(/\/+$/, "")),
};
{/* 20 9  1  7  15 8  5  14 18 9  17 21 518 9  2  5  9  18 15 6  5  18 18 5  9  18 1 */}
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = session.getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (body !== undefined && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  let res: Response;
  try {
    res = await fetch(`${session.getApiUrl()}${path}`, {
      method,
      headers,
      ...(body !== undefined
        ? { body: body instanceof FormData ? body : JSON.stringify(body) }
        : {}),
    });
  } catch {
    throw new ApiError(0, "Can't reach the API. Check the server address and that CORS allows this site.");
  }

  if (res.status === 401 && token) {
    session.clear();
    if (typeof window !== "undefined") window.location.assign("/");
  }

  if (!res.ok) {
    let msg = res.statusText || "Request failed";
    try {
      const j = (await res.json()) as { message?: string | string[] };
      if (j.message) msg = Array.isArray(j.message) ? j.message.join(", ") : j.message;
    } catch {
      /* non-JSON error */
    }
    throw new ApiError(res.status, msg);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const o = (orgId: string) => `/api/v1/organizations/${orgId}`;
const m = (orgId: string, modelId: string) => `${o(orgId)}/semantic-models/${modelId}`;
const f = (orgId: string) => `${o(orgId)}/fabric`;
const u = () => `/api/v1/users`;

export const api = {
  health: () => fetch(`${session.getApiUrl()}/health/ready`).then((r) => r.ok),
  login: (b: { email: string; password: string }) =>
    request<{ accessToken: string }>("POST", "/api/v1/auth/login", b),
  register: (b: { email: string; name: string; password: string; organizationName: string }) =>
    request<{ accessToken: string; organizationId: string }>("POST", "/api/v1/auth/register", b),
  forgotPassword: (b: { email: string }) =>
    request<AuthMessageResponse>("POST", "/api/v1/auth/forgot-password", b),
  resetPassword: (b: { token: string; newPassword: string }) =>
    request<AuthMessageResponse>("POST", "/api/v1/auth/reset-password", b),
  microsoftLoginUrl: () =>
    request<MicrosoftLoginUrlResponse>("GET", "/api/v1/auth/microsoft/login"),
  me: () => request<Me>("GET", "/api/v1/auth/me"),
  myUserProfile: () => request<UserProfile>("GET", `${u()}/me`),
  updateMyUserProfile: (b: UpdateUserInput) =>
    request<UserProfile>("PATCH", `${u()}/me`, b),
  uploadMyAvatar: (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return request<UserProfile>("POST", `${u()}/me/avatar/upload`, formData);
  },
  removeMyAvatar: () => request<UserProfile>("DELETE", `${u()}/me/avatar`),
  users: (params?: {
    organizationId?: string;
    role?: Role;
    search?: string;
    isActive?: boolean;
    page?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.organizationId) qs.set("organizationId", params.organizationId);
    if (params?.role) qs.set("role", params.role);
    if (params?.search) qs.set("search", params.search);
    if (typeof params?.isActive === "boolean") qs.set("isActive", String(params.isActive));
    if (params?.page) qs.set("page", String(params.page));
    if (params?.limit) qs.set("limit", String(params.limit));
    const query = qs.toString();
    return request<Paginated<UserProfile>>("GET", `${u()}${query ? `?${query}` : ""}`);
  },
  createUser: (b: CreateUserInput) => request<UserProfile>("POST", u(), b),
  updateUser: (userId: string, b: UpdateUserInput) =>
    request<UserProfile>("PATCH", `${u()}/${encodeURIComponent(userId)}`, b),
  assignUserRole: (userId: string, b: { organizationId: string; role: Role }) =>
    request<UserProfile>("PUT", `${u()}/${encodeURIComponent(userId)}/memberships`, b),
  changeUserPassword: (
    userId: string,
    b: { currentPassword?: string; newPassword: string },
  ) => request<{ success: true }>("PATCH", `${u()}/${encodeURIComponent(userId)}/password`, b),
  org: (orgId: string) => request<Organization>("GET", o(orgId)),
  members: (orgId: string) => request<Member[]>("GET", `${o(orgId)}/members`),
  addMember: (orgId: string, b: { email: string; role: Exclude<Role, "OWNER"> }) =>
    request<unknown>("POST", `${o(orgId)}/members`, b),
  models: (orgId: string, page = 1, limit = 20) =>
    request<Paginated<SemanticModel>>("GET", `${o(orgId)}/semantic-models?page=${page}&limit=${limit}`),
  model: (orgId: string, id: string) => request<SemanticModel>("GET", m(orgId, id)),
  createModel: (orgId: string, b: ModelInput) =>
    request<SemanticModel>("POST", `${o(orgId)}/semantic-models`, b),
  updateModel: (orgId: string, id: string, b: Partial<ModelInput>) =>
    request<SemanticModel>("PATCH", m(orgId, id), b),
  approveModel: (orgId: string, id: string) =>
    request<SemanticModel>("POST", `${m(orgId, id)}/approve`),
  deleteModel: (orgId: string, id: string) => request<void>("DELETE", m(orgId, id)),
  llmContext: (orgId: string, id: string) =>
    request<LlmContext>("GET", `${m(orgId, id)}/llm-context`),
  measures: (orgId: string, modelId: string) =>
    request<Measure[]>("GET", `${m(orgId, modelId)}/measures`),
  createMeasure: (orgId: string, modelId: string, b: MeasureInput) =>
    request<Measure>("POST", `${m(orgId, modelId)}/measures`, b),
  updateMeasure: (orgId: string, modelId: string, id: string, b: Partial<MeasureInput>) =>
    request<Measure>("PATCH", `${m(orgId, modelId)}/measures/${id}`, b),
  setMeasureApproval: (orgId: string, modelId: string, id: string, approve: boolean) =>
    request<Measure>("POST", `${m(orgId, modelId)}/measures/${id}/${approve ? "approve" : "revoke"}`),
  deleteMeasure: (orgId: string, modelId: string, id: string) =>
    request<void>("DELETE", `${m(orgId, modelId)}/measures/${id}`),
  glossary: (orgId: string) => request<GlossaryTerm[]>("GET", `${o(orgId)}/glossary`),
  createTerm: (orgId: string, b: GlossaryInput) =>
    request<GlossaryTerm>("POST", `${o(orgId)}/glossary`, b),
  updateTerm: (orgId: string, id: string, b: Partial<GlossaryInput>) =>
    request<GlossaryTerm>("PATCH", `${o(orgId)}/glossary/${id}`, b),
  deleteTerm: (orgId: string, id: string) => request<void>("DELETE", `${o(orgId)}/glossary/${id}`),
  audit: (orgId: string, page = 1, limit = 25) =>
    request<Paginated<AuditLog>>("GET", `${o(orgId)}/audit-logs?page=${page}&limit=${limit}`),
  fabricConfig: (orgId: string) =>
    request<FabricConfigResponse>("GET", `${f(orgId)}/config`),
  updateFabricConfig: (orgId: string, b: FabricConfigInput) =>
    request<FabricConfigResponse>("PUT", `${f(orgId)}/config`, b),
  fabricStatus: (orgId: string, probe = true) =>
    request<FabricStatusResponse>("GET", `${f(orgId)}/status?probe=${probe ? "true" : "false"}`),
  fabricMcpToolsList: (orgId: string) =>
    request<unknown>("POST", `${f(orgId)}/mcp/tools/list`, {}),
  fabricMcpToolsCall: (orgId: string, b: { name: string; arguments?: Record<string, unknown> }) =>
    request<unknown>("POST", `${f(orgId)}/mcp/tools/call`, b),
  fabricMcpRpc: (orgId: string, b: Record<string, unknown>) =>
    request<unknown>("POST", `${f(orgId)}/mcp/rpc`, b),
};

export const qk = {
  me: ["me"] as const,
  users: (orgId: string) => ["org", orgId, "users"] as const,
  org: (id: string) => ["org", id] as const,
  members: (id: string) => ["org", id, "members"] as const,
  models: (id: string, page: number) => ["org", id, "models", page] as const,
  modelsAll: (id: string) => ["org", id, "models"] as const,
  model: (id: string, mid: string) => ["org", id, "model", mid] as const,
  measures: (id: string, mid: string) => ["org", id, "model", mid, "measures"] as const,
  llm: (id: string, mid: string) => ["org", id, "model", mid, "llm"] as const,
  glossary: (id: string) => ["org", id, "glossary"] as const,
  audit: (id: string, page: number) => ["org", id, "audit", page] as const,
  fabricConfig: (id: string) => ["org", id, "fabric", "config"] as const,
  fabricStatus: (id: string, probe = true) => ["org", id, "fabric", "status", probe] as const,
};

export const splitSynonyms = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
