// GET ?key=<admin key>&id=photos/HM-12345/<name>: one stored photo, for the admin page.
import type { APIRoute } from 'astro';
import { inquiryStore, isAdmin } from '../../../lib/inquiry';

export const prerender = false;

export const GET: APIRoute = async ({ request, url, locals }) => {
    if (!isAdmin(request)) return new Response('Unauthorized', { status: 401 });
    const id = url.searchParams.get('id') ?? '';
    if (!/^photos\/HM-\d{5}\/[\w-]+$/.test(id)) return new Response('Bad Request', { status: 400 });
    const entry = await inquiryStore(locals).getWithMetadata(id, { type: 'arrayBuffer' });
    if (!entry) return new Response('Not found', { status: 404 });
    return new Response(entry.data, {
        headers: { 'content-type': String(entry.metadata.type ?? 'image/jpeg'), 'cache-control': 'private, max-age=86400' }
    });
};
