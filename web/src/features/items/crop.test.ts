import { expect, test } from "vitest";
import { centredCrop, clampCrop, cropSquare, MAX_ZOOM, movePhoto } from "./crop.ts";

const wide = { width: 400, height: 200 };
const tall = { width: 200, height: 400 };

test("starts with the largest square in the middle of the photo", () => {
  expect(cropSquare(wide, centredCrop(wide))).toEqual({ left: 100, top: 0, side: 200 });
  expect(cropSquare(tall, centredCrop(tall))).toEqual({ left: 0, top: 100, side: 200 });
});

test("zooming in keeps the middle and shrinks the square", () => {
  const crop = { ...centredCrop(wide), zoom: 2 };
  expect(cropSquare(wide, crop)).toEqual({ left: 150, top: 50, side: 100 });
});

test("moving the photo right shows more of its left side", () => {
  const crop = movePhoto(wide, centredCrop(wide), 0.25, 0);
  expect(cropSquare(wide, crop)).toEqual({ left: 50, top: 0, side: 200 });
});

test("the square stays inside the photo", () => {
  const moved = movePhoto(wide, centredCrop(wide), -9, 9);
  expect(cropSquare(wide, moved)).toEqual({ left: 200, top: 0, side: 200 });

  const corner = { x: 400, y: 200, zoom: 4 };
  expect(cropSquare(wide, { ...corner, zoom: 1 })).toEqual({ left: 200, top: 0, side: 200 });
});

test("the zoom stays within its limits", () => {
  expect(clampCrop(wide, { x: 200, y: 100, zoom: 0.5 }).zoom).toBe(1);
  expect(clampCrop(wide, { x: 200, y: 100, zoom: 99 }).zoom).toBe(MAX_ZOOM);
});
