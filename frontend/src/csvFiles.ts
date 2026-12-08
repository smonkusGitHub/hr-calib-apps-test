/** Preserve the UTF-8 BOM so approved files retain their exact source hashes. */
export async function csvFileText(source: { arrayBuffer: () => Promise<ArrayBuffer> }): Promise<string> {
  const bytes = await source.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error("CSV files must use UTF-8 encoding.");
  }
}
