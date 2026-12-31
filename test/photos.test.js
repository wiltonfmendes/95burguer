import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { connect } from "../server/database.js";
import { makeApp } from "../server/app.js";

test("fotos do cardápio e logotipo são protegidos na edição e salvos junto com a versão", async (t) => {
  const db = await connect({ production: false });
  const password = "senha-local-para-fotos";
  const server = makeApp(db, { password }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    await new Promise((done) => server.close(done));
    await db.close();
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const endpoint = base + "/api/admin/menu";
  let cookie = "";
  const save = (menu, photo) =>
    fetch(endpoint, {
      method: "PUT",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ ...menu, photo }),
    });
  const load = () =>
    fetch(endpoint, { headers: { cookie } }).then((r) => r.json());
  const count = async () =>
    Number(
      (await db.query("SELECT count(*) AS n FROM delivery95.photos")).rows[0].n,
    );
  assert.equal((await save({})).status, 401);
  const auth = await fetch(base + "/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  cookie = auth.headers.get("set-cookie").split(";")[0];
  const menu = await load();
  const productId = menu.data.products[0].id;
  const src =
    "data:image/png;base64," +
    (
      await sharp({
        create: { width: 900, height: 900, channels: 4, background: "#ef5622" },
      })
        .withMetadata()
        .png()
        .toBuffer()
    ).toString("base64");
  for (const invalid of [
    { productId, src: "data:image/png;base64,ZmFrZQ==" },
    { productId, src: "data:image/svg+xml;base64,PHN2Zz4=" },
    { productId: "inexistente", src },
  ]) {
    assert.equal((await save(menu, invalid)).status, 400);
  }
  assert.equal(await count(), 0);
  const upload = await save(menu, { productId, src });
  assert.equal(upload.status, 200);
  const updated = await upload.json();
  const path = updated.data.products[0].image;
  assert.match(path, /^\/media\/foto-[a-f0-9-]+\.webp$/);
  assert.equal((await save(menu, { productId, src })).status, 409);
  assert.equal(await count(), 1);
  const verify = async (path, width) => {
    const r = await fetch(base + path);
    assert.equal(r.headers.get("content-type"), "image/webp");
    assert.match(r.headers.get("cache-control"), /immutable/);
    const meta = await sharp(Buffer.from(await r.arrayBuffer())).metadata();
    assert.equal(meta.exif, undefined);
    assert.equal(meta.width, width);
  };
  await verify(path, 900);
  await verify(path + "?mini=1", 320);
  const withLogo = await (await save(updated, { productId: null, src })).json();
  await verify(withLogo.data.logo, 512);
  await verify(withLogo.data.logo + "?mini=1", 160);
  assert.equal(await count(), 2);
  const next = await (await save(withLogo, { productId, src })).json();
  assert.equal((await fetch(base + path)).status, 404);
  const publicMenu = await fetch(base + "/api/menu").then((r) => r.json());
  assert.equal(publicMenu.products[0].image, next.data.products[0].image);
  next.data.logo = path;
  assert.equal((await save(next)).status, 400);
  assert.equal((await load()).version, next.version);
  next.data.logo = "";
  next.data.products = [];
  assert.equal((await save(next)).status, 200);
  assert.equal(await count(), 0);

  const draft = await load();
  const bannerPhoto = { target: "banner", productId: null, src };
  assert.equal((await save(draft, bannerPhoto)).status, 400);
  draft.data.banner = {
    label: "Aviso",
    title: "Abrimos às 18h",
    highlight: "",
    message: "Hoje é feriado.",
    action: "none",
    button: "",
    image: "",
    productId: "",
  };
  const published = await (await save(draft, bannerPhoto)).json();
  const banner = published.data.banner;
  await verify(banner.image, 900);
  await verify(banner.image + "?mini=1", 720);
  assert.equal(published.data.logo, "");
  published.data.hours = "18h às 23h";
  assert.equal((await save(published)).status, 200);
  assert.equal(await count(), 1);
  assert.deepEqual(
    (await (await fetch(base + "/api/menu")).json()).banner,
    banner,
  );
  const edit = await load();
  edit.data.banner.title = " ".repeat(10);
  assert.equal((await save(edit)).status, 400);
  edit.data.banner.title = "A".repeat(41);
  assert.equal((await save(edit)).status, 400);
  delete edit.data.banner;
  assert.equal((await save(edit)).status, 200);
  assert.equal(await count(), 0);

  const iconUrl = base + "/favicon.ico";
  const settings = await load();
  assert.equal((await fetch(iconUrl)).url, base + "/media/favicon.svg");
  assert.equal(
    (await save({ ...settings, iconSrc: "data:image/png;base64,ZmFrZQ==" }))
      .status,
    400,
  );
  assert.equal(
    (
      await save({
        ...settings,
        data: { ...settings.data, favicon: "https://example.org/icon" },
      })
    ).status,
    400,
  );
  const iconSrc =
    "data:image/png;base64," +
    (
      await sharp(Buffer.from(src.split(",")[1], "base64"))
        .resize(180, 180)
        .png()
        .toBuffer()
    ).toString("base64");
  const withIcon = await (
    await save({ ...settings, iconSrc }, { productId: null, src })
  ).json();
  assert.equal(await count(), 2);
  const iconPath = withIcon.data.favicon;
  assert.match(iconPath, /^\/media\/icone-[a-f0-9-]+\.png$/);
  const icon = await fetch(iconUrl);
  assert.equal(icon.url, base + iconPath + "?mini=1");
  assert.equal(icon.headers.get("content-type"), "image/png");
  const meta = await sharp(Buffer.from(await icon.arrayBuffer())).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ["png", 48, 48]);
  await verify(withIcon.data.logo, 512);
  assert.equal((await save({ ...settings, iconSrc })).status, 409);
  assert.equal(await count(), 2);
  const replaced = await (await save({ ...withIcon, iconSrc })).json();
  assert.notEqual(replaced.data.favicon, iconPath);
  assert.equal((await fetch(base + iconPath)).status, 404);
  replaced.data.favicon = "";
  assert.equal((await save(replaced)).status, 200);
  assert.equal(await count(), 1);
  assert.equal((await fetch(iconUrl)).url, base + "/media/favicon.svg");
  await verify(withIcon.data.logo, 512);
});
