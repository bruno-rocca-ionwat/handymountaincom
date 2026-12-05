// Inquiry queue for handymountain.com, stored in Netlify Blobs.
//
// Keys in the store:
//   inq/<REF>                  the inquiry record (JSON)
//   queue/<createdAt>_<REF>    present while the inquiry waits for a call back; its sort order is the queue order
//   photos/<REF>/<time>-<n>    photos the customer sent with the inquiry or later
//
// Production uses the store "inquiries"; deploy previews and local dev use "inquiries-preview",
// so test inquiries never mix with real ones.
import { getStore } from '@netlify/blobs';

export const STATUSES = ['In queue', 'Called back', 'Quoted', 'Scheduled', 'Done', 'Closed'] as const;
export type Status = (typeof STATUSES)[number];

export interface Inquiry {
    ref: string;
    createdAt: string;
    name: string;
    phone: string;
    email: string;
    address: string;
    details: string;
    timing: string;
    status: Status;
    messageToCustomer: string;
    internalNote: string;
    updatedAt: string;
}

export const MAX_PHOTOS_PER_UPLOAD = 6;
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
export const MAX_PHOTOS_TOTAL = 20;

export function inquiryStore(locals: App.Locals | any) {
    const deployContext = locals?.netlify?.context?.deploy?.context;
    const name = deployContext === 'production' ? 'inquiries' : 'inquiries-preview';
    return getStore({ name, consistency: 'strong' });
}

type Store = ReturnType<typeof getStore>;

// Easy to read aloud and type into an email subject: HM- and five digits.
export function newRef() {
    return 'HM-' + String(10000 + Math.floor(Math.random() * 90000));
}

export function normalizeRef(input: string | null | undefined) {
    const digits = (input ?? '').replace(/\D/g, '');
    return digits.length === 5 ? `HM-${digits}` : null;
}

export function last4(phone: string) {
    return phone.replace(/\D/g, '').slice(-4);
}

export async function getInquiry(store: Store, ref: string) {
    const entry = await store.getWithMetadata(`inq/${ref}`, { type: 'json' });
    if (!entry) return null;
    return { inquiry: entry.data as Inquiry, etag: entry.etag };
}

// Creates the record under a fresh reference; retries on the rare collision.
export async function createInquiry(store: Store, fields: Omit<Inquiry, 'ref' | 'createdAt' | 'updatedAt' | 'status' | 'messageToCustomer' | 'internalNote'>) {
    const createdAt = new Date().toISOString();
    for (let attempt = 0; attempt < 8; attempt++) {
        const ref = newRef();
        const inquiry: Inquiry = { ...fields, ref, createdAt, updatedAt: createdAt, status: 'In queue', messageToCustomer: '', internalNote: '' };
        const { modified } = await store.setJSON(`inq/${ref}`, inquiry, { onlyIfNew: true });
        if (modified) {
            await store.set(queueKey(inquiry), ref);
            return inquiry;
        }
    }
    throw new Error('Could not allocate a reference number');
}

export function queueKey(inquiry: Pick<Inquiry, 'createdAt' | 'ref'>) {
    return `queue/${inquiry.createdAt}_${inquiry.ref}`;
}

export async function queueKeys(store: Store) {
    const { blobs } = await store.list({ prefix: 'queue/' });
    return blobs.map((b) => b.key).sort();
}

// 1-based place in the call-back line, or null when no longer waiting.
export async function queuePosition(store: Store, inquiry: Inquiry) {
    if (inquiry.status !== 'In queue') return null;
    const i = (await queueKeys(store)).indexOf(queueKey(inquiry));
    return i === -1 ? null : i + 1;
}

export async function setStatus(store: Store, inquiry: Inquiry, status: Status) {
    if (status === 'In queue') await store.set(queueKey(inquiry), inquiry.ref);
    else await store.delete(queueKey(inquiry));
}

export async function photoKeys(store: Store, ref: string) {
    const { blobs } = await store.list({ prefix: `photos/${ref}/` });
    return blobs.map((b) => b.key).sort();
}

// Stores the image files from a form upload. Returns how many were saved.
export async function savePhotos(store: Store, ref: string, files: File[]) {
    const existing = (await photoKeys(store, ref)).length;
    const room = Math.max(0, MAX_PHOTOS_TOTAL - existing);
    const usable = files.filter((f) => f.size > 0 && f.size <= MAX_PHOTO_BYTES && f.type.startsWith('image/')).slice(0, Math.min(room, MAX_PHOTOS_PER_UPLOAD));
    const stamp = Date.now();
    await Promise.all(
        usable.map((file, i) =>
            file.arrayBuffer().then((buf) =>
                store.set(`photos/${ref}/${stamp}-${i}`, buf, { metadata: { type: file.type, name: file.name.slice(0, 120), uploadedAt: new Date().toISOString() } })
            )
        )
    );
    return usable.length;
}

export function isAdmin(request: Request) {
    const expected = process.env.INQUIRY_ADMIN_KEY;
    if (!expected) return false;
    const url = new URL(request.url);
    const given = request.headers.get('x-admin-key') ?? url.searchParams.get('key');
    return given === expected;
}

export function json(data: unknown, status = 200) {
    return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

export function clean(value: FormDataEntryValue | null, max = 200) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
