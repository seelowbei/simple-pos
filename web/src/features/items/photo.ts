import { cropSquare, type Crop, type Size } from "./crop.ts";

const PHOTO_SIZE = 320;
export const MAX_PHOTO_BYTES = 100_000;
const QUALITIES = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1];

export const photoSize = (photo: HTMLImageElement): Size => ({
  width: photo.naturalWidth,
  height: photo.naturalHeight,
});

/** Opens a photo, or throws if the browser cannot read it. Call `closePhoto` when done. */
export async function openPhoto(file: Blob): Promise<HTMLImageElement> {
  const photo = new Image();
  photo.src = URL.createObjectURL(file);
  try {
    await photo.decode();
    if (!photo.naturalWidth || !photo.naturalHeight) throw new Error("The photo has no size.");
    return photo;
  } catch (error) {
    closePhoto(photo);
    throw error;
  }
}

export const closePhoto = (photo: HTMLImageElement) => URL.revokeObjectURL(photo.src);

/** Draws the crop as a small JPEG. Redrawing also drops the photo's location and camera details. */
export async function cropPhoto(photo: HTMLImageElement, crop: Crop): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = PHOTO_SIZE;
  canvas.height = PHOTO_SIZE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser cannot draw the photo.");

  // JPEG has no transparency, so see-through parts would turn black.
  context.fillStyle = "white";
  context.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
  context.imageSmoothingQuality = "high";
  const { left, top, side } = cropSquare(photoSize(photo), crop);
  context.drawImage(photo, left, top, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);

  return encodeJpeg((quality) => toJpeg(canvas, quality));
}

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));

/** Lowers the quality until the file is small enough. */
export async function encodeJpeg(encode: (quality: number) => Promise<Blob | null>): Promise<Blob> {
  for (const quality of QUALITIES) {
    const jpeg = await encode(quality);
    if (jpeg?.type !== "image/jpeg") throw new Error("The browser cannot make a JPEG.");
    if (jpeg.size <= MAX_PHOTO_BYTES) return jpeg;
  }
  throw new Error("The photo is too large at every quality.");
}
