import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

const TOKEN_KEY = "sumer_token";
const SERVER_KEY = "sumer_server";

let baseUrl: string = ((Constants.expoConfig?.extra as any)?.apiUrl as string) || "http://localhost:8000";
let token: string | null = null;

export class ApiError extends Error {
  status: number;
  errors: Record<string, string[]> | null;
  constructor(status: number, title: string, errors: Record<string, string[]> | null) {
    super(title);
    this.status = status;
    this.errors = errors;
  }
}

export async function loadStoredSession(): Promise<{ hasToken: boolean; server: string }> {
  const [t, s] = await Promise.all([SecureStore.getItemAsync(TOKEN_KEY), SecureStore.getItemAsync(SERVER_KEY)]);
  token = t;
  if (s) baseUrl = s;
  return { hasToken: !!t, server: baseUrl };
}

export function getServer(): string {
  return baseUrl;
}

export async function setServer(url: string): Promise<void> {
  baseUrl = url.trim().replace(/\/+$/, "");
  await SecureStore.setItemAsync(SERVER_KEY, baseUrl);
}

export async function setToken(value: string | null): Promise<void> {
  token = value;
  if (value) await SecureStore.setItemAsync(TOKEN_KEY, value);
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export async function api<T = any>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json", "X-Sumer-Client": "mobile" };
  if (token) headers.Authorization = "Bearer " + token;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let res: Response;
  try {
    res = await fetch(baseUrl + path, {
      method: options.method || (options.body !== undefined ? "POST" : "GET"),
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(0, "network", null);
  } finally {
    clearTimeout(timer);
  }

  const data = (res.headers.get("content-type") || "").includes("json") ? await res.json().catch(() => null) : null;
  if (!res.ok) throw new ApiError(res.status, (data && data.title) || "http_" + res.status, (data && data.errors) || null);
  return data as T;
}

/** A website link (support pages, terms) relative to the API server. */
export function siteUrl(path = ""): string {
  return baseUrl + "/" + path.replace(/^\//, "");
}
