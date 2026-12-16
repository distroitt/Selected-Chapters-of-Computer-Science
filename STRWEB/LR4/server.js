if (require.main === module && require("node:fs").existsSync(".env")) process.loadEnvFile(".env");
const express = require("express"),
  m = require("mongoose"),
  crypto = require("node:crypto"),
  session = require("express-session");
const { OAuth2Client } = require("google-auth-library");
const env = process.env,
  app = express();
const model = (name, fields) =>
  m.model(name, new m.Schema(fields, { timestamps: true }));
const str = { type: String, trim: true, required: true, maxlength: 100 };
const money = {
  type: Number,
  min: 0.01,
  max: 1e6,
  required: true,
  validate: (v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6,
};
const ref = (type) => ({
  type: m.Schema.Types.ObjectId,
  ref: type,
  required: true,
});
const products = model("Product", {
  name: str,
  sku: { ...str, unique: true, match: /^[A-Z0-9-]+$/ },
  price: money,
  pet: { ...str, enum: ["Кошки", "Собаки", "Все"] },
});
const suppliers = model("Supplier", {
  name: { ...str, unique: true },
  address: str,
  phone: {
    ...str,
    match: /^\+?[\d ()-]{7,24}$/,
    validate: (v) => v.replace(/\D/g, "").length >= 7,
  },
});
const pair = {
  product: ref("Product"),
  supplier: ref("Supplier"),
  date: { type: Date, required: true },
  cost: money,
};
const purchases = model("Purchase", {
  ...pair,
  quantity: {
    type: Number,
    min: 1,
    max: 100000,
    required: true,
    validate: Number.isInteger,
  },
});
const prices = model("Price", pair);
const tables = { products, suppliers, purchases, prices };
const User = model("User", {
  login: { ...str, unique: true },
  hash: { type: String, required: true, match: /^[a-f0-9]{128}$/ },
  salt: str,
});
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status, public: true });
}
async function seed() {
  await Promise.all([...Object.values(tables), User].map((t) => t.init()));
  if (!(await User.exists({ login: "admin" }))) {
    const salt = crypto.randomUUID();
    await User.create({
      login: "admin",
      salt,
      hash: crypto
        .scryptSync(env.ADMIN_PASSWORD || "PetCare123!", salt, 64)
        .toString("hex"),
    });
  }
  if ((await products.exists({})) || (await suppliers.exists({}))) return;
  const s = await suppliers.insertMany(
    require("./supplier_data.json").map(([name, address, phone]) => ({
      name,
      address,
      phone,
    })),
  );
  for (const [
    i,
    [sku, name, price],
  ] of require("./product_data.json").entries()) {
    const product = await products.create({
      sku,
      name,
      price,
      pet: ["Кошки", "Собаки", "Все", "Собаки", "Кошки", "Собаки"][i] || "Все",
    });
    const row = {
      product,
      supplier: s[i % 3],
      cost: +(price * 0.7).toFixed(2),
      date: new Date(),
    };
    await purchases.create({ ...row, quantity: i + 3 });
    if (!i)
      await prices.create({
        ...row,
        supplier: s[1],
        cost: 12,
        date: new Date(Date.now() + 86400000),
      });
  }
}
app.use(
  express.static("public"),
  express.json({ limit: "16kb" }),
  session({
    secret: env.SESSION_SECRET || crypto.randomUUID(),
    resave: false,
    saveUninitialized: false,
    cookie: { sameSite: "strict", httpOnly: true, maxAge: 3600000 },
  }),
);
function provider() {
  switch (env.AI_PROVIDER || "hf") {
    case "groq":
      return {
        name: "Groq",
        key: "GROQ_API_KEY",
        setting: "GROQ_MODEL",
        model: env.GROQ_MODEL || "openai/gpt-oss-20b",
        url: "https://api.groq.com/openai/v1/chat/completions",
      };
    case "hf":
      return {
        name: "Hugging Face",
        key: "HF_TOKEN",
        setting: "HF_MODEL",
        model: env.HF_MODEL || "meta-llama/Llama-3.1-8B-Instruct",
        url: "https://router.huggingface.co/v1/chat/completions",
      };
    default:
      throw new Error("AI_PROVIDER должен быть groq или hf");
  }
}
provider();
app.get("/api", async (req, res) => {
  const ai = provider();
  const rows = await Promise.all(
    Object.values(tables).map((t) => t.find().lean()),
  );
  res.json({
    user: req.session.user,
    google: env.GOOGLE_CLIENT_ID,
    ai: !!env[ai.key],
    aiProvider: ai.name,
    aiKeyName: ai.key,
    ...Object.fromEntries(Object.keys(tables).map((k, i) => [k, rows[i]])),
  });
});
app.use("/api", (req, res, next) => {
  if (!req.is("application/json")) fail("Требуется JSON");
  next();
});
app.post("/api/login", async ({ body, session }, res) => {
  if (body.credential && env.GOOGLE_CLIENT_ID) {
    const ticket = await new OAuth2Client()
      .verifyIdToken({
        idToken: body.credential,
        audience: env.GOOGLE_CLIENT_ID,
      })
      .catch(() => fail("Ошибка Google", 401));
    const profile = ticket.getPayload();
    if (!profile.email_verified) fail("Подтвердите почту", 401);
    session.user = profile.email;
  } else {
    const u = await User.findOne({ login: String(body.login) });
    if (
      !u ||
      typeof body.password !== "string" ||
      !crypto.timingSafeEqual(
        Buffer.from(u.hash, "hex"),
        crypto.scryptSync(body.password, u.salt, 64),
      )
    )
      fail("Неверный логин или пароль", 401);
    session.user = u.login;
  }
  res.json({ ok: true });
});
app.use("/api", (req, res, next) =>
  req.session.user ? next() : res.sendStatus(401),
);
app.post("/api/logout", (req, res) =>
  req.session.destroy(() => res.json({ ok: true })),
);
app.post("/api/chat", async ({ body }, res) => {
  const ai = provider();
  if (!env[ai.key]) fail(`Добавьте ${ai.key} в .env и перезапустите сервер.`, 503);
  if (
    typeof body.question !== "string" ||
    !body.question.trim() ||
    body.question.length > 500
  )
    fail("Проверьте вопрос");
  const r = await fetch(ai.url, {
    redirect: "error",
    method: "POST",
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization: "Bearer " + env[ai.key],
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: ai.model,
      messages: [
        {
          role: "system",
          content:
            "Отвечай кратко по-русски только об уходе за питомцами. По вопросам лечения направляй к ветеринару.",
        },
        { role: "user", content: body.question },
      ],
    }),
  }).catch((error) => {
    if (error.name === "TimeoutError") fail(`${ai.name} не ответил за 30 секунд.`, 504);
    fail(`Нет соединения с ${ai.name}.`, 502);
  });
  const result = await r.json().catch(() => null);
  if (r.status === 402)
    fail(`${ai.name} требует кредиты. Проверьте баланс в настройках Billing.`, 402);
  if (["model_not_supported", "model_not_found", "model_decommissioned"].includes(result?.error?.code))
    fail(`Модель ${ai.setting} недоступна у ${ai.name}.`, 503);
  if ([401, 403].includes(r.status))
    fail(`Проверьте ${ai.key} и права доступа к ${ai.name}.`, 503);
  if (r.status === 429)
    fail(`Достигнут лимит запросов ${ai.name}. Повторите позже.`, 429);
  const answer = result?.choices?.[0]?.message?.content;
  if (!r.ok || typeof answer !== "string" || !answer.trim())
    fail(`${ai.name} не вернул ответ. Повторите позже.`, 502);
  res.json({ answer });
});
let queue = Promise.resolve();
async function write({ params, body, method }) {
  const { key, id } = params,
    t = Object.hasOwn(tables, key) && tables[key];
  if (!t) fail("Раздел не найден", 404);
  const row = id ? await t.findById(id) : new t();
  if (!row) fail("Запись не найдена", 404);
  if (method === "DELETE") {
    if (t === products || t === suppliers) {
      const filter = { [t === products ? "product" : "supplier"]: id };
      if ((await purchases.exists(filter)) || (await prices.exists(filter)))
        fail("Есть связанные закупки или цены", 409);
    }
    await row.deleteOne();
    return { ok: true };
  }
  for (const field of Object.keys(t.schema.obj)) {
    if (!["string", "number"].includes(typeof body[field]))
      fail("Заполните все поля");
    row.set(field, body[field]);
  }
  await row.validate();
  if (t === prices || t === purchases) {
    if (
      !(await products.exists({ _id: row.product })) ||
      !(await suppliers.exists({ _id: row.supplier }))
    )
      fail("Проверьте товар и поставщика");
    if (t === purchases && row.date > Date.now())
      fail("Закупка датирована будущим");
  }
  return row.save();
}
async function mutate(req, res) {
  const job = queue.then(() => write(req));
  queue = job.catch(() => {});
  res.json(await job);
}
app
  .post("/api/:key", mutate)
  .put("/api/:key/:id", mutate)
  .delete("/api/:key/:id", mutate);
app.use((e, req, res, next) => {
  const invalid = e instanceof m.Error || e instanceof SyntaxError;
  res
    .status(e.status || (e.code === 11000 ? 409 : invalid ? 400 : 500))
    .json({
      error: e.public
        ? e.message
        : e.code === 11000
          ? "Повтор артикула или названия поставщика"
          : invalid
            ? "Проверьте значения полей"
            : "Ошибка сервера",
    });
});
async function start(
  uri = env.MONGO_URI || "mongodb://127.0.0.1:27018/petcare_lr4",
  port = env.PORT || 3044,
) {
  await m.connect(uri);
  await seed();
  const server = app.listen(port, "127.0.0.1", (error) => {
    if (error) throw error;
    console.log("PetCare на порту", server.address().port);
  });
  return server;
}
if (require.main === module) start();
module.exports = start;
