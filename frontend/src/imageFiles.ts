export const IMAGE_FILE_LIMIT = 5_000_000;
export const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

export async function readImageFile(file: File): Promise<string> {
  const mime = file.type || ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" }[file.name.split(".").at(-1)?.toLowerCase() || ""]);
  if (!mime || !IMAGE_ACCEPT.split(",").includes(mime)) throw new Error("Choose a PNG, JPEG, WebP or GIF image.");
  if (file.size > IMAGE_FILE_LIMIT) throw new Error("Choose an image up to 5 MB.");
  const buffer = file.arrayBuffer ? await file.arrayBuffer() : await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader(); reader.onerror = () => reject(new Error("The image could not be read."));
    reader.onload = () => resolve(reader.result as ArrayBuffer); reader.readAsArrayBuffer(file);
  });
  const bytes = new Uint8Array(buffer);
  const valid = mime === "image/png" ? bytes.slice(0, 8).join() === "137,80,78,71,13,10,26,10" : mime === "image/jpeg" ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 : mime === "image/gif" ? ["GIF87a", "GIF89a"].includes(new TextDecoder().decode(bytes.slice(0, 6))) : new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
  if (!valid) throw new Error("This file is not a valid PNG, JPEG, WebP or GIF image.");
  return new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onerror = () => reject(new Error("The image could not be read."));
    reader.onload = () => resolve(`data:${mime};base64,${String(reader.result).split(",")[1]}`);
    reader.readAsDataURL(file);
  });
}
