// Bruno's queue. Every call needs the x-admin-key header (or ?key=) matching INQUIRY_ADMIN_KEY.
// GET: all inquiries, newest first, with queue position and photo keys
// POST JSON { ref, status?, messageToCustomer?, internalNote? }: update one inquiry
import type { APIRoute } from 'astro';
import { STATUSES, getInquiry, inquiryStore, isAdmin, json, normalizeRef, photoKeys, queueKeys, queueKey, setStatus, type Inquiry, type Status } from '../../../lib/inquiry';

export const prerender = false;

export const GET: APIRoute = async ({ request, locals }) => {
    if (!isAdmin(request)) return json({ error: 'Wrong or missing admin key.' }, 401);
    const store = inquiryStore(locals);
    const { blobs } = await store.list({ prefix: 'inq/' });
    const queue = await queueKeys(store);
    const items = await Promise.all(
        blobs.map(async ({ key }) => {
            const inquiry = (await store.get(key, { type: 'json' })) as Inquiry | null;
            if (!inquiry) return null;
            const i = queue.indexOf(queueKey(inquiry));
            return { ...inquiry, position: i === -1 ? null : i + 1, photos: await photoKeys(store, inquiry.ref) };
        })
    );
    const list = items.filter(Boolean).sort((a, b) => (b!.createdAt < a!.createdAt ? -1 : 1));
    return json({ inquiries: list, statuses: STATUSES });
};

export const POST: APIRoute = async ({ request, locals }) => {
    if (!isAdmin(request)) return json({ error: 'Wrong or missing admin key.' }, 401);
    const body = await request.json().catch(() => null);
    const ref = normalizeRef(body?.ref);
    const store = inquiryStore(locals);
    const found = ref ? await getInquiry(store, ref) : null;
    if (!found) return json({ error: 'Inquiry not found.' }, 404);

    const next: Inquiry = { ...found.inquiry, updatedAt: new Date().toISOString() };
    if (typeof body.status === 'string' && (STATUSES as readonly string[]).includes(body.status)) next.status = body.status as Status;
    if (typeof body.messageToCustomer === 'string') next.messageToCustomer = body.messageToCustomer.slice(0, 3000);
    if (typeof body.internalNote === 'string') next.internalNote = body.internalNote.slice(0, 3000);

    const { modified } = await store.setJSON(`inq/${next.ref}`, next, { onlyIfMatch: found.etag });
    if (!modified) return json({ error: 'Someone else changed this inquiry just now. Reload and try again.' }, 409);
    if (next.status !== found.inquiry.status) await setStatus(store, next, next.status);
    return json({ ok: true, inquiry: next });
};
