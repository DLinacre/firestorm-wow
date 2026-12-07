/**
 * Regenerates derived brand assets from assets/icon-source.png:
 *   assets/icon-{16,32,48,64,128,256}.png  — PNG icon variations
 *   build/icon.ico                         — Windows ICO (PNG-encoded entries)
 *   assets/social-preview-1280x640.png     — exact 1280x640 Open Graph image
 *
 * Run: node scripts/make-assets.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const src = path.join(root, "assets", "icon-source.png");
const sizes = [16, 32, 48, 64, 128, 256];

mkdirSync(path.join(root, "build"), { recursive: true });

/** ICO container: ICONDIR + ICONDIRENTRY[] + PNG payloads (Vista+ valid). */
function buildIco(pngBuffers /* [{size, data}] */) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(pngBuffers.length, 4);
  const entries = [];
  let offset = 6 + 16 * pngBuffers.length;
  for (const { size, data } of pngBuffers) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0); // width (0 = 256)
    entry.writeUInt8(size >= 256 ? 0 : size, 1); // height
    entry.writeUInt8(0, 2); // palette
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += data.length;
  }
  return Buffer.concat([header, ...entries, ...pngBuffers.map((b) => b.data)]);
}

async function main() {
  mkdirSync(path.join(root, "assets"), { recursive: true });

  for (const size of sizes) {
    const out = path.join(root, "assets", `icon-${size}.png`);
    await sharp(src).resize(size, size, { fit: "cover" }).png({ compressionLevel: 9 }).toFile(out);
    console.log(`wrote ${path.relative(root, out)}`);
  }

  const pngBuffers = [];
  for (const size of sizes) {
    pngBuffers.push({
      size,
      data: readFileSync(path.join(root, "assets", `icon-${size}.png`)),
    });
  }
  const icoPath = path.join(root, "build", "icon.ico");
  writeFileSync(icoPath, buildIco(pngBuffers));
  console.log(`wrote ${path.relative(root, icoPath)} (${pngBuffers.length} images)`);

  // Exact 1280x640 social/OG image (cover-crop, never distort).
  const socialOut = path.join(root, "assets", "social-preview-1280x640.png");
  await sharp(path.join(root, "assets", "social-preview.png"))
    .resize(1280, 640, { fit: "cover", position: "centre" })
    .png({ compressionLevel: 9 })
    .toFile(socialOut);
  console.log(`wrote ${path.relative(root, socialOut)}`);

  // Favicon at 32px for the website.
  const favicon = path.join(root, "assets", "favicon-32.png");
  await sharp(src).resize(32, 32, { fit: "cover" }).png({ compressionLevel: 9 }).toFile(favicon);
  console.log(`wrote ${path.relative(root, favicon)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
