// POST: create an inquiry (multipart form, photos optional) -> { ref, position }
// GET ?ref=HM-12345&phone4=1009: what the customer sees on the status page
import type { APIRoute } from 'astro';
import { clean, createInquiry, getInquiry, inquiryStore, json, last4, normalizeRef, photoKeys, queuePosition, savePhotos } from '../../../lib/inquiry';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
    let form: FormData;
    try {
        form = await request.formData();
    } catch {
        return json({ error: 'The form could not be read. Please try again.' }, 400);
    }
    // Honeypot: real visitors never see this field.
    if (clean(form.get('company'))) return json({ ref: 'HM-00000', position: 1 });

    const fields = {
        name: clean(form.get('name'), 100),
        phone: clean(form.get('phone'), 40),
        email: clean(form.get('email'), 120),
        address: clean(form.get('address'), 200),
        details: clean(form.get('details'), 3000),
        timing: clean(form.get('timing'), 60)
    };
    if (!fields.name || last4(fields.phone).length < 4 || !fields.details) {
        return json({ error: 'Please give your name, a phone number and what needs doing.' }, 400);
    }

    const store = inquiryStore(locals);
    const inquiry = await createInquiry(store, fields);
    const photos = form.getAll('photos').filter((p): p is File => p instanceof File);
    const saved = photos.length ? await savePhotos(store, inquiry.ref, photos) : 0;
    const position = await queuePosition(store, inquiry);

    const origin = new URL(request.url).origin;
    const notified = await notify(origin, inquiry.ref, fields, saved, position);

    return json({ ref: inquiry.ref, position, photos: saved, notified });
};

export const GET: APIRoute = async ({ url, locals }) => {
    const ref = normalizeRef(url.searchParams.get('ref'));
    const phone4 = (url.searchParams.get('phone4') ?? '').replace(/\D/g, '');
    if (!ref || phone4.length !== 4) return json({ error: 'Enter your reference number and the last 4 digits of your phone.' }, 400);

    const store = inquiryStore(locals);
    const found = await getInquiry(store, ref);
    if (!found || last4(found.inquiry.phone) !== phone4) {
        return json({ error: 'No inquiry matches that reference and phone number. Check the last 4 digits of the phone number you typed on the form.' }, 404);
    }
    const { inquiry } = found;
    return json({
        ref: inquiry.ref,
        createdAt: inquiry.createdAt,
        status: inquiry.status,
        position: await queuePosition(store, inquiry),
        details: inquiry.details,
        messageToCustomer: inquiry.messageToCustomer,
        photos: (await photoKeys(store, ref)).length
    });
};

// Records the inquiry in the Netlify form "inquiry", whose submission notification emails Bruno.
async function notify(origin: string, ref: string, fields: Record<string, string>, photos: number, position: number | null) {
    const body = new URLSearchParams({
        'form-name': 'inquiry',
        subject: `New inquiry ${ref} from ${fields.name}`,
        reference: ref,
        name: fields.name,
        phone: fields.phone,
        email: fields.email,
        address: fields.address,
        details: fields.details,
        timing: fields.timing,
        photos: String(photos),
        'queue-position': position ? String(position) : '',
        'open-in-queue': `${origin}/inquiry/admin#${ref}`
    });
    try {
        const res = await fetch(`${origin}/__forms.html`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body
        });
        if (!res.ok) console.error('Inquiry notification failed', ref, res.status);
        return res.ok;
    } catch (e) {
        console.error('Inquiry notification failed', ref, e);
        return false;
    }
}
