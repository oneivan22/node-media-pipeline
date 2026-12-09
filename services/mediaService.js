const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const sharp = require("sharp");
const { detectImageFormat } = require("../utils/magicBytes");

const UPLOADS_DIR = path.join(__dirname, "..", "uploads");

function escapeXml(value) {
  return String(value).replace(/[&<>'"]/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&apos;",
    '"': "&quot;",
  }[ch]));
}

function createWatermarkSvg(text, width, height) {
  const safeText = escapeXml(text);
  const fontSize = Math.max(10, Math.min(18, Math.floor(height * 0.45)));

  const svg = `
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="rgba(0,0,0,0.45)" />
      <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle"
            font-family="Arial, sans-serif" font-size="${fontSize}" fill="rgba(255,255,255,0.9)">
        ${safeText}
      </text>
    </svg>
  `;

  return Buffer.from(svg);
}

async function processImage(buffer, options = {}) {
  const format = options.format || detectImageFormat(buffer);

  if (!format) {
    const error = new Error("Файл не является допустимым изображением");
    error.status = 400;
    throw error;
  }

  const id = crypto.randomUUID();
  const quality = Math.min(95, Math.max(30, Number(options.quality) || 80));
  const watermarkText = String(options.watermarkText || "").trim().slice(0, 30);

  await fs.promises.mkdir(UPLOADS_DIR, { recursive: true });

  try {
    await sharp(buffer).rotate().metadata();
  } catch {
    const error = new Error("Файл не является корректным изображением");
    error.status = 400;
    throw error;
  }

  let resized;

  try {
    resized = await sharp(buffer)
      .rotate()
      .resize({ width: 1200, withoutEnlargement: true })
      .webp({ quality })
      .toBuffer({ resolveWithObject: true });
  } catch {
    const error = new Error("Не удалось обработать изображение");
    error.status = 400;
    throw error;
  }

  const thumbPath = path.join(UPLOADS_DIR, id + "-thumb.webp");
  const fullPath = path.join(UPLOADS_DIR, id + "-full.webp");

  try {
    await sharp(buffer)
      .rotate()
      .resize(300, 300, { fit: "cover" })
      .webp({ quality: 75 })
      .toFile(thumbPath);
  } catch {
    const error = new Error("Не удалось создать превью");
    error.status = 400;
    throw error;
  }

  const fullBuffer = resized.data;
  const width = resized.info.width;
  const height = resized.info.height;

  if (watermarkText && width >= 20 && height >= 20) {
    const svgWidth = Math.min(width, 400);
    const svgHeight = Math.min(height, 48);
    const svg = createWatermarkSvg(watermarkText, svgWidth, svgHeight);

    await sharp(fullBuffer)
      .composite([{ input: svg, gravity: "southeast" }])
      .webp({ quality })
      .toFile(fullPath);
  } else {
    await fs.promises.writeFile(fullPath, fullBuffer);
  }

  const originalSize = buffer.length;
  const finalSize = (await fs.promises.stat(fullPath)).size;
  const compressionPercent = Math.round((1 - finalSize / originalSize) * 100);

  return {
    id,
    format,
    originalSize,
    finalSize,
    compressionPercent,
    width,
    height,
    thumbUrl: "/uploads/" + id + "-thumb.webp",
    fullUrl: "/uploads/" + id + "-full.webp",
    watermark: watermarkText,
    quality,
    createdAt: new Date().toISOString(),
  };
}

module.exports = { processImage };
