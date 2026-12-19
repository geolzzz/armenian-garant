// Reads string fields out of a JSON object that is still being streamed, so that the answer
// text can be shown while it is written. Only top-level string fields are needed for that.

/** Value of a string field so far ("" until the field starts). */
export function partialString(src: string, field: string): string {
  const m = src.match(
    new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)(\\\\?)`),
  );
  if (!m) return "";
  // A \uXXXX escape cut in the middle cannot be decoded yet: leave it for the next delta.
  const body = m[1].replace(/\\u[0-9a-fA-F]{0,3}$/, "");
  try {
    return JSON.parse(`"${body}"`) as string;
  } catch {
    return "";
  }
}
