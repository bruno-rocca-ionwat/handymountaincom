// POST (multipart): ref, phone4, photos[] -> adds photos to an existing inquiry.
import type { APIRoute } from 'astro';
import { clean, getInquiry, inquiryStore, json, last4, normalizeRef, photoKeys, savePhotos } from '../../../lib/inquiry';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
    const form = await request.formData().catch(() => null);
    if (!form) return json({ error: 'The upload could not be read.' }, 400);
    const ref = normalizeRef(clean(form.get('ref')));
    const phone4 = clean(form.get('phone4')).replace(/\D/g, '');
    const store = inquiryStore(locals);
    const found = ref ? await getInquiry(store, ref) : null;
    if (!found || last4(found.inquiry.phone) !== phone4) return json({ error: 'No inquiry matches that reference and phone number.' }, 404);

    const files = form.getAll('photos').filter((p): p is File => p instanceof File);
    const saved = await savePhotos(store, found.inquiry.ref, files);
    return json({ saved, photos: (await photoKeys(store, found.inquiry.ref)).length });
};
