import { NextRequest, NextResponse } from 'next/server';

async function service(endpoint: string, body?: unknown, signal?: AbortSignal) {
  const url = process.env.LECTURA_TRANSLATION_SERVICE_URL?.trim();
  const token = process.env.LECTURA_TRANSLATION_SERVICE_TOKEN?.trim();
  if (!url || !token) return NextResponse.json({ error: 'The word dictionary is not connected. Start the local reader and dictionary together.' }, { status: 503 });
  try {
    const result = await fetch(`${url.replace(/\/+$/u, '')}${endpoint}`, {
      method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-service-token': token },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000),
    });
    return NextResponse.json(await result.json(), { status: result.status });
  } catch { return NextResponse.json({ error: 'The word dictionary is currently unavailable.' }, { status: 503 }); }
}

export async function GET(request: NextRequest) { return service('/v1/words/status', undefined, request.signal); }
export async function POST(request: NextRequest) {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid reading text.' }, { status: 400 }); }
  if (!body || typeof body !== 'object' || !('text' in body) || typeof body.text !== 'string' || body.text.length > 200_000 || ('observe' in body && typeof body.observe !== 'boolean')) return NextResponse.json({ error: 'Supply reading text up to 200,000 characters.' }, { status: 400 });
  return service('/v1/words/coverage', { text: body.text, observe: !('observe' in body) || body.observe !== false }, request.signal);
}
