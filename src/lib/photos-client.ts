// Browser side: shrink phone photos before upload so a handful fit in one request.
const MAX_SIDE = 1600;

export async function shrinkPhoto(file: File): Promise<File> {
    if (!file.type.startsWith('image/')) return file;
    try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
        if (!blob || blob.size >= file.size) return file;
        return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
    } catch {
        return file; // a format the browser can't draw (e.g. HEIC on some browsers): send as is
    }
}

// Replaces the files of every "photos" field in the form data with shrunk copies, max `limit`.
export async function withShrunkPhotos(data: FormData, limit = 6) {
    const files = data.getAll('photos').filter((f): f is File => f instanceof File && f.size > 0).slice(0, limit);
    data.delete('photos');
    for (const f of await Promise.all(files.map(shrinkPhoto))) data.append('photos', f);
    return files.length;
}
