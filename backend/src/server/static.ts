// Inbound HTTP static-asset adapter: serves the built Vite output under
// config.webDistDir read-only. Every resolved path stays inside the dist
// prefix. No API policy lives here.

import * as fs from "node:fs";
import * as path from "node:path";

const STATIC_MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

export function mimeForExt(ext: string): string {
  return STATIC_MIME[ext] ?? "application/octet-stream";
}

export interface StaticResponses {
  sendNotFound(): Response;
  staticAssetUnavailable(file: string): Response;
}

export function serveStatic(
  rawPath: string,
  distDir: string,
  responses: StaticResponses,
): Response {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return responses.sendNotFound();
  }
  if (decoded.split("/").includes("..")) {
    return responses.sendNotFound();
  }
  const root = path.resolve(process.cwd(), distDir);
  const relative = decoded === "/" ? "index.html" : decoded.slice(1);
  const target = path.resolve(root, relative);
  if (!target.startsWith(root + path.sep)) {
    return responses.sendNotFound();
  }
  try {
    const bytes = fs.readFileSync(target);
    return new Response(bytes, {
      status: 200,
      headers: {
        "content-type": mimeForExt(path.extname(target)),
        "content-length": String(bytes.length),
      },
    });
  } catch {
    if (relative === "index.html" || !fs.existsSync(root)) {
      return responses.staticAssetUnavailable(relative);
    }
    return responses.sendNotFound();
  }
}
