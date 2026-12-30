import { cropSquare, type Crop, type Size } from "./crop.ts";

const PHOTO_SIZE = 320;
export const MAX_PHOTO_BYTES = 100_000;
const QUALITIES = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1];

export const photoSize = (photo: HTMLImageElement): Size => ({
  width: photo.naturalWidth,
  height: photo.naturalHeight,
});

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
  const { width, height } = photoSize(photo);
  const { left, top, side } = cropSquare({ width, height }, crop);
  const scale = PHOTO_SIZE / side;
  // Not drawImage's source rectangle: Chrome misplaces it for an SVG with no width and height.
  context.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
  context.drawImage(photo, 0, 0, width, height);

  return encodeJpeg((quality) => toJpeg(canvas, quality));
}

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));

export async function encodeJpeg(encode: (quality: number) => Promise<Blob | null>): Promise<Blob> {
  for (const quality of QUALITIES) {
    const jpeg = await encode(quality);
    if (jpeg?.type !== "image/jpeg") throw new Error("The browser cannot make a JPEG.");
    if (jpeg.size <= MAX_PHOTO_BYTES) return jpeg;
  }
  throw new Error("The photo is too large at every quality.");
}
