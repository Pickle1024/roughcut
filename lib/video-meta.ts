const MAX_DURATION_SEC = 86400;

type BoxRef = { type: string; start: number; end: number };

function* childBoxes(buffer: Buffer, start: number, end: number): Generator<BoxRef> {
  let offset = start;
  while (offset + 8 <= end) {
    let size = buffer.readUInt32BE(offset);
    const type = buffer.toString("latin1", offset + 4, offset + 8);
    let headerSize = 8;
    if (size === 1) {
      if (offset + 16 > end) return;
      const big = buffer.readBigUInt64BE(offset + 8);
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) return;
      size = Number(big);
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < headerSize || offset + size > end) return;
    yield { type, start: offset + headerSize, end: offset + size };
    offset += size;
  }
}

function findTopLevelBox(buffer: Buffer, wanted: string): BoxRef | null {
  for (const box of childBoxes(buffer, 0, buffer.length)) {
    if (box.type === wanted) return box;
  }
  return null;
}

export function parseMp4DurationSec(buffer: Buffer): number | null {
  const moov = findTopLevelBox(buffer, "moov");
  if (!moov) return null;
  for (const box of childBoxes(buffer, moov.start, moov.end)) {
    if (box.type === "mvhd") return readMvhdSeconds(buffer, box.start, box.end - box.start);
  }
  return null;
}

export function parseMp4VideoCodec(buffer: Buffer): string | null {
  const moov = findTopLevelBox(buffer, "moov");
  if (!moov) return null;
  for (const trak of childBoxes(buffer, moov.start, moov.end)) {
    if (trak.type !== "trak") continue;
    for (const mdia of childBoxes(buffer, trak.start, trak.end)) {
      if (mdia.type !== "mdia") continue;
      let isVideoTrack = false;
      let codec: string | null = null;
      for (const box of childBoxes(buffer, mdia.start, mdia.end)) {
        if (box.type === "hdlr" && box.end - box.start >= 12) {
          isVideoTrack = buffer.toString("latin1", box.start + 8, box.start + 12) === "vide";
        } else if (box.type === "minf") {
          for (const minfChild of childBoxes(buffer, box.start, box.end)) {
            if (minfChild.type !== "stbl") continue;
            for (const stblChild of childBoxes(buffer, minfChild.start, minfChild.end)) {
              if (stblChild.type === "stsd" && stblChild.end - stblChild.start >= 16) {
                codec = buffer.toString("latin1", stblChild.start + 12, stblChild.start + 16);
              }
            }
          }
        }
      }
      if (isVideoTrack) return codec;
    }
  }
  return null;
}

function readMvhdSeconds(buffer: Buffer, start: number, size: number): number | null {
  if (size < 4) return null;
  const version = buffer.readUInt8(start);
  const base = start + 4;
  let timescale: number;
  let duration: number;
  if (version === 1) {
    if (size < 4 + 16 + 4 + 8) return null;
    timescale = buffer.readUInt32BE(base + 16);
    const big = buffer.readBigUInt64BE(base + 20);
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    duration = Number(big);
  } else {
    if (size < 4 + 8 + 4 + 4) return null;
    timescale = buffer.readUInt32BE(base + 8);
    duration = buffer.readUInt32BE(base + 12);
  }
  if (!timescale || !Number.isFinite(duration)) return null;
  const seconds = duration / timescale;
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_DURATION_SEC) return null;
  return seconds;
}
