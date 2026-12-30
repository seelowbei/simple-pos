import { expect, test, vi } from "vitest";
import { encodeJpeg, MAX_PHOTO_BYTES } from "./photo.ts";

const jpegOf = (bytes: number) => new Blob([new Uint8Array(bytes)], { type: "image/jpeg" });

test("keeps the best quality when the file is small enough", async () => {
  const encode = vi.fn(async () => jpegOf(MAX_PHOTO_BYTES));
  expect((await encodeJpeg(encode)).size).toBe(MAX_PHOTO_BYTES);
  expect(encode.mock.calls).toEqual([[0.9]]);
});

test("lowers the quality until the file is at most 100 KB", async () => {
  const jpeg = await encodeJpeg(async (quality) => jpegOf(Math.round(quality * 200_000)));
  expect(jpeg.size).toBe(100_000);
});

test("fails when no quality is small enough", async () => {
  await expect(encodeJpeg(async () => jpegOf(MAX_PHOTO_BYTES + 1))).rejects.toThrow("too large");
});

test("fails when the browser makes another kind of file", async () => {
  await expect(encodeJpeg(async () => null)).rejects.toThrow("JPEG");
  await expect(encodeJpeg(async () => new Blob([], { type: "image/png" }))).rejects.toThrow("JPEG");
});
