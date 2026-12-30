export type Size = { width: number; height: number };
/** The middle of the crop, in photo pixels. A zoom of 1 fits the photo's shorter side. */
export type Crop = { x: number; y: number; zoom: number };
type Square = { left: number; top: number; side: number };

export const MAX_ZOOM = 4;

export const centredCrop = ({ width, height }: Size): Crop => ({
  x: width / 2,
  y: height / 2,
  zoom: 1,
});

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Keeps the square inside the photo. */
export function clampCrop(size: Size, crop: Crop): Crop {
  const zoom = clamp(crop.zoom, 1, MAX_ZOOM);
  const half = Math.min(size.width, size.height) / zoom / 2;
  return {
    x: clamp(crop.x, half, size.width - half),
    y: clamp(crop.y, half, size.height - half),
    zoom,
  };
}

export function cropSquare(size: Size, crop: Crop): Square {
  const { x, y, zoom } = clampCrop(size, crop);
  const side = Math.min(size.width, size.height) / zoom;
  return { left: x - side / 2, top: y - side / 2, side };
}

/** Moves the photo under the square, by a share of the square's width. */
export function movePhoto(size: Size, crop: Crop, right: number, down: number): Crop {
  const { side } = cropSquare(size, crop);
  return clampCrop(size, { ...crop, x: crop.x - right * side, y: crop.y - down * side });
}
