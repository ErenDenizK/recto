export function indexOfAscii(
  haystack: Uint8Array,
  needle: string,
  limit = haystack.length,
): number {
  const first = needle.charCodeAt(0);
  const end = Math.min(limit, haystack.length) - needle.length;
  let i = haystack.indexOf(first);
  while (i !== -1 && i <= end) {
    let match = true;
    for (let j = 1; j < needle.length; j++) {
      if (haystack[i + j] !== needle.charCodeAt(j)) {
        match = false;
        break;
      }
    }
    if (match) return i;
    i = haystack.indexOf(first, i + 1);
  }
  return -1;
}
