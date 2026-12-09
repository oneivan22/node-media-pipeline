const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const { detectImageFormat } = require("./utils/magicBytes");
const { processImage } = require("./services/mediaService");

const app = express();
const PORT = process.env.PORT || 3000;

const publicDir = path.join(__dirname, "public");
const uploadsDir = path.join(__dirname, "uploads");
const manifestPath = path.join(uploadsDir, "manifest.json");

fs.mkdirSync(uploadsDir, { recursive: true });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
});

app.use(express.static(publicDir));
app.use("/uploads", express.static(uploadsDir));
app.use(express.json());

async function readImages() {
  try {
    const raw = await fs.promises.readFile(manifestPath, "utf8");
    const images = JSON.parse(raw);
    return Array.isArray(images) ? images : [];
  } catch {
    return [];
  }
}

async function writeImages(images) {
  await fs.promises.writeFile(manifestPath, JSON.stringify(images, null, 2));
}

app.post("/api/images", upload.single("image"), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "Файл не передан" });
    }

    const format = detectImageFormat(req.file.buffer);

    if (!format) {
      return res.status(400).json({
        error: "Файл не является допустимым изображением",
      });
    }

    const image = await processImage(req.file.buffer, {
      format,
      watermarkText: req.body.watermark,
      quality: req.body.quality,
    });

    const images = await readImages();
    images.unshift(image);
    await writeImages(images);

    res.status(201).json(image);
  } catch (error) {
    next(error);
  }
});

app.get("/api/images", async (req, res, next) => {
  try {
    const images = await readImages();
    res.json(images);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/images/:id", async (req, res, next) => {
  try {
    const images = await readImages();
    const index = images.findIndex((image) => image.id === req.params.id);

    if (index === -1) {
      return res.status(404).json({ error: "Изображение не найдено" });
    }

    const image = images[index];

    await fs.promises
      .unlink(path.join(uploadsDir, image.id + "-thumb.webp"))
      .catch(() => {});
    await fs.promises
      .unlink(path.join(uploadsDir, image.id + "-full.webp"))
      .catch(() => {});

    images.splice(index, 1);
    await writeImages(images);

    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.use((req, res) => {
  res.status(404).json({ error: "Маршрут не найден" });
});

app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: "Файл превышает лимит 5 МБ" });
    }

    return res.status(400).json({ error: "Ошибка загрузки: " + error.code });
  }

  const status = error.status || 500;

  if (status === 500) {
    console.error(error);
  }

  res.status(status).json({
    error: error.message || "Внутренняя ошибка сервера",
  });
});

app.listen(PORT, () => {
  console.log("Сервер запущен: http://localhost:" + PORT);
});
