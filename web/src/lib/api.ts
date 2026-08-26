export type UserRole = "super_admin" | "captain" | "employee";
export type UserStatus = "pending" | "active" | "rejected" | "suspended";

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: UserStatus;
  captainId?: string | null;
  captainName?: string | null;
  jobRoleId?: string | null;
  jobTitle?: string | null;
};

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    credentials: "include",
    headers: options.body ? { "content-type": "application/json", ...options.headers } : options.headers,
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, payload.error || "请求失败");
  return payload as T;
}

export function post<T>(path: string, body: unknown = {}, method: "POST" | "PATCH" | "PUT" = "POST"): Promise<T> {
  return api<T>(path, { method, body: JSON.stringify(body) });
}

export function money(value: number | string | undefined): string {
  return Number(value || 0).toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

export function percent(actual: number, target: number): number {
  return target > 0 ? Math.round((actual / target) * 100) : 0;
}

export function roleHome(role: UserRole, status: UserStatus = "active"): string {
  if (status === "pending") return "/pending";
  if (role === "super_admin") return "/admin/overview";
  if (role === "captain") return "/captain/work/today";
  return "/employee/today";
}
