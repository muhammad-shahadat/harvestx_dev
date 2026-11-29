// The file name and the client's MIME type prove nothing; the first bytes do.
const startsWith = (buffer, bytes, offset = 0) =>
  buffer.length >= offset + bytes.length &&
  bytes.every((byte, index) => buffer[offset + index] === byte);

const SIGNATURES = [
  { mimeType: 'image/jpeg', format: 'jpg', matches: (b) => startsWith(b, [0xff, 0xd8, 0xff]) },
  {
    mimeType: 'image/png',
    format: 'png',
    matches: (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  {
    mimeType: 'image/webp',
    format: 'webp',
    // "RIFF", four size bytes, "WEBP".
    matches: (b) =>
      startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8),
  },
];

export const IMAGE_FORMATS = SIGNATURES.map((signature) => signature.format);

export const detectImageType = (buffer) => {
  const found = SIGNATURES.find((signature) => signature.matches(buffer));
  return found ? { mimeType: found.mimeType, format: found.format } : null;
};

export const formatOfMimeType = (mimeType) =>
  SIGNATURES.find((signature) => signature.mimeType === mimeType)?.format ?? null;
