/**
 * Shrink a photo on the phone before it is sent: a 6 MB camera picture becomes a few hundred KB, so uploads
 * are quicker and cost less mobile data. The server still re-encodes everything itself; this is a courtesy.
 * If the browser cannot read the file (HEIC in Chrome, say) the original is sent and the server converts it.
 */
export const MAX_SIDE = 2400;

export async function downscale(file: File, maxSide = MAX_SIDE): Promise<File> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return file;
  }
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    // already small enough in both pixels and bytes: leave it alone
    if (scale === 1 && file.size <= 1_500_000 && file.type === 'image/jpeg') return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // JPEG works in every browser (not every browser can write WebP); the server makes WebP anyway
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } finally {
    bitmap.close();
  }
}
