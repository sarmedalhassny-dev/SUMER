import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

const TOKEN_KEY = "sumer_token";
const SERVER_KEY = "sumer_server";

let baseUrl: string = ((Constants.expoConfig?.extra as any)?.apiUrl as string) || "http://localhost:8000";
let token: string | null = null;

export class ApiError extends Error {
  status: number;
  errors: Record<string, string[]> | null;
  /** The full JSON error body (e.g. the AI's reason when a parking photo is rejected). */
  data: any = null;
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
  if (!res.ok) {
    const err = new ApiError(res.status, (data && data.title) || "http_" + res.status, (data && data.errors) || null);
    err.data = data;
    throw err;
  }
  return data as T;
}

/** A photo taken in the app, sent as multipart form data. */
export interface PhotoPart { uri: string; name: string }

/** Multipart POST (photos + fields). React Native streams the files from their local URIs. */
export async function upload<T = any>(path: string, fields: Record<string, string>, photos: Record<string, PhotoPart>): Promise<T> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  for (const [k, p] of Object.entries(photos)) form.append(k, { uri: p.uri, name: p.name, type: "image/jpeg" } as any);
  const headers: Record<string, string> = { Accept: "application/json", "X-Sumer-Client": "mobile" };
  if (token) headers.Authorization = "Bearer " + token;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000); // AI checks can take a little while
  let res: Response;
  try {
    res = await fetch(baseUrl + path, { method: "POST", headers, body: form, signal: controller.signal });
  } catch {
    throw new ApiError(0, "network", null);
  } finally {
    clearTimeout(timer);
  }
  const data = (res.headers.get("content-type") || "").includes("json") ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    const err = new ApiError(res.status, (data && data.title) || "http_" + res.status, (data && data.errors) || null);
    err.data = data;
    throw err;
  }
  return data as T;
}

/** A website link (support pages, terms) relative to the API server. */
export function siteUrl(path = ""): string {
  return baseUrl + "/" + path.replace(/^\//, "");
}
