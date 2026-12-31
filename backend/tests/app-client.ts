import { createApp, type AppDeps } from "@/server/app";

export interface AppReply {
  status: number;
  headers: Record<string, unknown>;
  text: string;
}

export async function invokeApp(
  deps: AppDeps,
  method: string,
  url: string,
  body?: string,
): Promise<AppReply> {
  const requestUrl = new URL(url, "http://127.0.0.1");
  const request = new Request(requestUrl, {
    method,
    ...(body !== undefined && method !== "GET" && method !== "HEAD"
      ? { body }
      : {}),
  });
  const response = await createApp(deps).request(request);
  const headers: Record<string, unknown> = {};
  response.headers.forEach((value, key) => {
    headers[key] = value;
  });
  return { status: response.status, headers, text: await response.text() };
}
