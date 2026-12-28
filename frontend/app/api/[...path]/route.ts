import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const BACKEND_URL = (process.env.BACKEND_URL ?? "http://127.0.0.1:5097").replace(/\/+$/, "");

async function proxyRequest(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const encodedPath = path.map(encodeURIComponent).join("/");
  const targetUrl = `${BACKEND_URL}/api/${encodedPath}${request.nextUrl.search}`;

  const method = request.method.toUpperCase();
  const rawBody = method === "GET" || method === "HEAD" ? undefined : await request.text();

  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (rawBody) {
    headers["Content-Type"] = request.headers.get("content-type") ?? "application/json";
  }

  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers,
      body: rawBody && rawBody.length > 0 ? rawBody : undefined,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    });

    const responseBody = await upstream.text();
    const responseHeaders = new Headers({
      "Cache-Control": "no-store",
    });

    if (responseBody) {
      responseHeaders.set(
        "Content-Type",
        upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
      );
    }

    const noBodyStatus = upstream.status === 204 || upstream.status === 205 || upstream.status === 304;
    return new Response(noBodyStatus ? null : responseBody, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (error) {
    const message =
      error instanceof Error && error.name === "TimeoutError"
        ? `Timed out reaching Serza backend at ${BACKEND_URL}.`
        : `Cannot reach Serza backend at ${BACKEND_URL}. Make sure it is running (dotnet run --project backend).`;

    return Response.json({ error: message }, { status: 502 });
  }
}

export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyRequest(request, context);
}

export async function POST(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyRequest(request, context);
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyRequest(request, context);
}

export async function PUT(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyRequest(request, context);
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyRequest(request, context);
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: "GET, POST, PATCH, PUT, DELETE, OPTIONS",
    },
  });
}
