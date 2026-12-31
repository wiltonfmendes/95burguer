import { randomUUID } from "node:crypto";
import { z } from "zod";
import { fail } from "./rules.js";

export const photoSchema = z.object({
  target: z.literal("banner").optional(),
  productId: z.string().min(1).max(90).nullable(),
  src: z.string().min(1).max(1500000),
});

// Only accept small raster images. Decode and re-encode so no original metadata is served.
export async function processPhoto(data, photo) {
  if (!photo) return null;
  const banner = photo.target === "banner";
  const logo = !banner && photo.productId === null;
  if (banner && (!data.banner || photo.productId !== null))
    throw fail("Confira os dados do banner.");
  const target = banner
    ? data.banner
    : logo
      ? data
      : data.products.find((p) => p.id === photo.productId);
  if (!target) throw fail("Produto não encontrado.");
  const match =
    /^data:image\/(webp|jpeg|png);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(
      photo.src,
    );
  if (!match) throw fail("Escolha uma foto em JPG, PNG ou WebP.");
  const { default: sharp } = await import("sharp");
  const path = "/media/foto-" + randomUUID() + ".webp";
  try {
    const input = sharp(Buffer.from(match[2], "base64"), {
      limitInputPixels: 1600000,
      failOn: "warning",
    });
    const meta = await input.metadata();
    if (meta.format !== match[1] || (meta.pages || 1) > 1) throw Error();
    const size = banner ? 1200 : logo ? 512 : 900;
    const small = banner ? 720 : logo ? 160 : 320;
    const full = await input
      .rotate()
      .resize(size, size, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 84 })
      .toBuffer();
    const mini = await sharp(full)
      .resize(small, small, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: banner ? 80 : 76 })
      .toBuffer();
    if (full.length > 512000 || mini.length > (banner ? 320000 : 100000))
      throw Error();
    target[logo ? "logo" : "image"] = path;
    return { path, full, mini };
  } catch {
    throw fail(
      "Não consegui preparar a imagem. Tente outra foto ou uma captura de tela.",
    );
  }
}

// The settings screen submits a small square PNG independently of the logo.
export async function processFavicon(data, src) {
  const match = /^data:image\/png;base64,([a-zA-Z0-9+/]+={0,2})$/.exec(src);
  if (!match) throw fail("Escolha outra imagem para o ícone da aba.");
  const { default: sharp } = await import("sharp");
  try {
    const input = sharp(Buffer.from(match[1], "base64"), {
      limitInputPixels: 256 * 256,
      failOn: "warning",
    });
    const meta = await input.metadata();
    if (meta.format !== "png" || meta.pages > 1) throw Error();
    const full = await input.resize(180, 180).png().toBuffer();
    const mini = await sharp(full).resize(48, 48).png().toBuffer();
    data.favicon = "/media/icone-" + randomUUID() + ".png";
    return { path: data.favicon, full, mini };
  } catch {
    throw fail("Não consegui preparar o ícone da aba. Escolha outra imagem.");
  }
}

// Called inside the same transaction that saved the new catalog version.
export async function savePhotos(tx, data, ...photos) {
  for (const photo of photos.filter(Boolean))
    await tx.query(
      "INSERT INTO delivery95.photos (path,original,thumbnail) VALUES ($1,$2,$3)",
      [photo.path, photo.full, photo.mini],
    );
  const paths = new Set(
    [
      data.logo,
      data.banner?.image || "",
      ...data.products.map((p) => p.image),
    ].filter((p) => p.startsWith("/media/foto-")),
  );
  if (data.favicon) paths.add(data.favicon);
  const { rows } = await tx.query("SELECT path FROM delivery95.photos");
  const existing = new Set(rows.map((r) => r.path));
  for (const path of paths)
    if (!existing.has(path))
      throw fail("Essa foto não está disponível. Escolha a imagem novamente.");
  for (const path of existing)
    if (!paths.has(path))
      await tx.query("DELETE FROM delivery95.photos WHERE path=$1", [path]);
}

export function servePhoto(db) {
  return async (req, res) => {
    const column = req.query.mini === "1" ? "thumbnail" : "original";
    const { rows } = await db.query(
      "SELECT " + column + " AS bytes FROM delivery95.photos WHERE path=$1",
      [req.path],
    );
    if (!rows.length) return res.sendStatus(404);
    res
      .set("Cache-Control", "public, max-age=86400, immutable")
      .type(req.path.endsWith(".png") ? "image/png" : "image/webp")
      .send(Buffer.from(rows[0].bytes));
  };
}
