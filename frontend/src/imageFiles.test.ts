import { expect, it } from "vitest";
import { IMAGE_FILE_LIMIT, readImageFile } from "./imageFiles";

it("imports common image files above the former 500 KB limit", async () => {
  const bytes = new Uint8Array(600000); bytes.set([137,80,78,71,13,10,26,10]);
  const value = await readImageFile(new File([bytes], "example.png", { type: "image/png" }));
  expect(value.startsWith("data:image/png;base64,")).toBe(true);
});
it("rejects mismatched or oversized files before changing a page", async () => {
  await expect(readImageFile(new File(["not a png"], "bad.png", { type: "image/png" }))).rejects.toThrow("not a valid");
  await expect(readImageFile(new File([new Uint8Array(IMAGE_FILE_LIMIT + 1)], "large.png", { type: "image/png" }))).rejects.toThrow("5 MB");
});
