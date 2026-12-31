import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { connect } from "./database.js";
import { makeApp } from "./app.js";
import { validateAdminPassword } from "./rules.js";
const production = process.env.NODE_ENV === "production";
const host = production ? "0.0.0.0" : "127.0.0.1";
const port = Number(process.env.PORT || 3095);
// Reserve the port before opening the embedded database on a second launch.
let handleRequest = (_req, res) => {
  res.writeHead(503, { "Retry-After": "2", "Cache-Control": "no-store" });
  res.end("Iniciando o delivery.");
};
const server = createServer((req, res) => handleRequest(req, res));
try {
  server.listen(port, host);
  await once(server, "listening");
} catch (err) {
  if (err.code !== "EADDRINUSE") throw err;
  console.error(
    `A porta ${port} já está em uso. Confira se o delivery já está aberto em http://${host}:${port}.`,
  );
  process.exit(1);
}
let password = process.env.ADMIN_PASSWORD;
if (!password && !production) {
  await mkdir(".local", { recursive: true });
  const file = ".local/senha-admin.txt";
  try {
    password = (await readFile(file, "utf8")).trim();
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    password = randomBytes(6).toString("base64url");
    await writeFile(file, password, { flag: "wx", mode: 0o600 });
  }
  console.log("Senha do painel de testes em " + resolve(file));
  // Keep previously generated local test credentials usable.
  if (!password) throw Error("O arquivo de senha local está vazio.");
} else {
  validateAdminPassword(password);
}
const db = await connect({
  url: process.env.DATABASE_URL,
  directory: resolve(".local/database"),
  production,
});
const publicUrl = process.env.PUBLIC_URL || "https://95burguer.com";
handleRequest = makeApp(db, {
  password,
  production,
  provider: process.env.PAYMENT_PROVIDER,
  mercadoPago: {
    accessToken: process.env.MERCADOPAGO_ACCESS_TOKEN,
    environment: process.env.MERCADOPAGO_MODE,
    webhookSecret: process.env.MERCADOPAGO_WEBHOOK_SECRET,
    publicUrl,
  },
  stone: {
    secret: process.env.STONE_SECRET_KEY,
    publicUrl,
  },
});
const payments = handleRequest.locals.payments;
let checking = false;
async function checkPayments() {
  if (checking) return;
  checking = true;
  try {
    await payments.reconcile();
  } catch {
    console.warn("Nova tentativa de verificar pagamentos no próximo ciclo.");
  } finally {
    checking = false;
  }
}
if (payments.enabled) {
  console.log("Checkout online", payments.provider, payments.mode);
  void checkPayments();
  setInterval(checkPayments, 8000).unref();
} else if (
  process.env.STONE_SECRET_KEY ||
  process.env.MERCADOPAGO_ACCESS_TOKEN
) {
  console.warn(
    "Pagamento online desativado. Confira as configurações de pagamento.",
  );
}
console.log("95 Burguer em http://" + host + ":" + port);
const stop = () =>
  server.close(async () => {
    await db.close();
    process.exit(0);
  });
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
