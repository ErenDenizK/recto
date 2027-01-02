/**
 * Photos opened as a document (PRD-49): one PDF of them all, a page for each in the order they were
 * given, so that a paper photographed with a phone is read, signed and recognised like any file.
 *
 * A page has the photo's own shape, its longer side that of A4. The photo is drawn upright and
 * encoded again as a JPEG, which leaves out what the camera wrote beside it, the place it was taken
 * among them: a PDF is handed on more easily than a photo. The document is no file's: it lacks one
 * until it is saved (`isMadeFile`).
 */
import { prepareImage } from '../images/prepare';
import { isHiddenName, type NamedFile } from './file-filters';

/** For pickers. An iPhone offers its photo library and its camera for these. */
export const PHOTO_TYPES: Readonly<Record<string, string[]>> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/heic': ['.heic'],
  'image/heif': ['.heif'],
};
const NAMES = Object.values(PHOTO_TYPES).flat();
export const PHOTO_ACCEPT = [...Object.keys(PHOTO_TYPES), ...NAMES].join();

/** Whether `file` is a photo by its type or its name; its bytes are looked at when it is opened. */
export function isPhotoFile({ name, type }: NamedFile): boolean {
  if (isHiddenName(name)) return false;
  const lower = name.toLowerCase();
  return type.toLowerCase() in PHOTO_TYPES || NAMES.some((end) => lower.endsWith(end));
}

/** The longer side of A4, in points. */
const LONG_SIDE = 842;
const QUALITY = 0.92;

interface Photo {
  readonly jpeg: Blob;
  readonly width: number;
  readonly height: number;
}

/** `file` upright, on white, as a JPEG in RGB; undefined when no decoder here reads it. */
async function photoOf(file: File): Promise<Photo | undefined> {
  const prepared = await prepareImage(file, 'replace');
  if (!prepared.ok) return undefined;
  const { bytes } = prepared.image;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes.slice()]));
  } catch {
    return undefined;
  }
  const { width, height } = bitmap;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('No 2D context for the photo');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: QUALITY });
  return { jpeg, width, height };
}

/** A PDF of `photos`, written by hand as `blankFile` is: a page holds its JPEG and no more. */
export function pdfOfPhotos(photos: readonly Photo[], name: string): File {
  const parts: BlobPart[] = [];
  const offsets: number[] = [];
  let length = 0;
  const add = (part: string | Blob) => {
    parts.push(part);
    length += typeof part === 'string' ? part.length : part.size;
  };
  const object = (...body: (string | Blob)[]) => {
    offsets.push(length);
    add(`${offsets.length} 0 obj\n`);
    body.forEach(add);
    add('\nendobj\n');
  };
  add('%PDF-1.4\n');
  object('<< /Type /Catalog /Pages 2 0 R >>');
  // A page, its content and its picture: three objects for each photo, from the third on.
  const kids = photos.map((_, i) => `${3 + 3 * i} 0 R`).join(' ');
  object(`<< /Type /Pages /Kids [${kids}] /Count ${photos.length} >>`);
  photos.forEach(({ jpeg, width, height }, i) => {
    const at = 3 + 3 * i;
    const [w = '', h = ''] = [width, height].map((side) =>
      Math.max(1, (side * LONG_SIDE) / Math.max(width, height)).toFixed(2),
    );
    object(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${at + 1} 0 R ` +
        `/Resources << /XObject << /Photo ${at + 2} 0 R >> >> >>`,
    );
    const draw = `q ${w} 0 0 ${h} 0 0 cm /Photo Do Q`;
    object(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    object(
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>\nstream\n`,
      jpeg,
      '\nendstream',
    );
  });
  const size = offsets.length + 1;
  const table = offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('');
  const xref = length;
  add(
    `xref\n0 ${size}\n0000000000 65535 f \n${table}trailer\n<< /Size ${size} /Root 1 0 R >>\n` +
      `startxref\n${xref}\n%%EOF\n`,
  );
  return new File(parts, name, { type: 'application/pdf' });
}

const made = new WeakSet<File>();

/** Whether `file` was made here and is on no disk. */
export const isMadeFile = (file: File): boolean => made.has(file);

/**
 * `files` with their photos as one PDF, where the first of them stood (DSN-189): what is put among
 * pages is PDFs, whatever was chosen.
 */
export async function withPhotosAsPdf(
  files: readonly File[],
): Promise<{ readonly files: readonly File[]; readonly unread: readonly File[] }> {
  const at = files.findIndex(isPhotoFile);
  if (at < 0) return { files, unread: [] };
  const { file, unread } = await fileOfPhotos(files.filter(isPhotoFile));
  const others = files.filter((one) => !isPhotoFile(one));
  return { files: others.toSpliced(at, 0, ...(file === undefined ? [] : [file])), unread };
}

/** The PDF of `files`, called as the first of them, and those that no decoder here reads. */
export async function fileOfPhotos(
  files: readonly File[],
): Promise<{ readonly file: File | undefined; readonly unread: readonly File[] }> {
  const photos: Photo[] = [];
  const unread: File[] = [];
  let first: File | undefined;
  // One at a time: a decoded photo takes 50 MB and more.
  for (const file of files) {
    const photo = await photoOf(file);
    if (photo === undefined) unread.push(file);
    else {
      first ??= file;
      photos.push(photo);
    }
  }
  if (first === undefined) return { file: undefined, unread };
  const file = pdfOfPhotos(photos, `${first.name.replace(/\.[^.]*$/, '')}.pdf`);
  made.add(file);
  return { file, unread };
}
