import { closeSync, fstatSync, openSync, readSync } from 'node:fs';

// Never read more than this from the end of a file, however many lines are asked for.
export const MAX_TAIL_BYTES = 2 * 1024 * 1024;

/** Read roughly the last `tailLines` lines of a file without loading all of it. */
export function readTailFile(filePath, tailLines, maxBytes = MAX_TAIL_BYTES) {
  const fd = openSync(filePath, 'r');
  try {
    const { size } = fstatSync(fd);
    const readLen = Math.min(size, maxBytes);
    const start = Math.max(0, size - readLen);
    const buf = Buffer.allocUnsafe(readLen);
    let offset = 0;
    while (offset < readLen) {
      const n = readSync(fd, buf, offset, readLen - offset, start + offset);
      if (n <= 0) break;
      offset += n;
    }
    let text = buf.subarray(0, offset).toString('utf8');
    if (start > 0) {
      // Drop a potentially split leading line when seeking into the middle of a file.
      const nl = text.indexOf('\n');
      if (nl !== -1) text = text.slice(nl + 1);
    }
    const lines = text.split(/\r?\n/);
    return lines.length > tailLines ? lines.slice(-tailLines).join('\n') : text;
  } finally {
    closeSync(fd);
  }
}
