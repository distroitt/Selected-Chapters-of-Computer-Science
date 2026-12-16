const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { chromium } = require("playwright");
process.env.ADMIN_PASSWORD = "PetCare123!";
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.HF_TOKEN;
process.env.AI_PROVIDER = "hf";
delete process.env.GROQ_API_KEY;
delete process.env.GROQ_MODEL;
const start = require("./server");
async function test() {
  const db =
    "lr4_test_" + require("node:crypto").randomBytes(10).toString("hex");
  const server = await start("mongodb://127.0.0.1:27018/" + db, 0);
  await require("node:events").once(server, "listening");
  let browser;
  try {
    const url = "http://127.0.0.1:" + server.address().port;
    let cookie = "";
    async function api(path, body, expected = 200, method = "POST") {
      const r = await fetch(url + "/api/" + path, {
        method,
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify(body),
      });
      cookie = r.headers.get("set-cookie")?.split(";")[0] || cookie;
      const text = await r.text();
      assert.equal(r.status, expected, text);
      if (r.ok || path === "chat") return JSON.parse(text);
    }
    const data = await (await fetch(url + "/api")).json();
    assert.equal(data.products.length, 10);
    await api("products", {}, 401);
    await api("login", { login: "admin", password: "incorrect" }, 401);
    await api("login", { login: "admin", password: "PetCare123!" });
    const product = { sku: "Z-10", name: "Тест", pet: "Все", price: 12 };
    await api("products", { ...product, price: -2 }, 400);
    const p = await api("products", product);
    await api("products", product, 409);
    await api("products/" + p._id, { ...product, price: 13 }, 200, "PUT");
    const row = {
      product: p._id,
      supplier: data.suppliers[0]._id,
      date: new Date(),
      quantity: 2,
      cost: 8,
    };
    const purchase = await api("purchases", row);
    await api("purchases", { ...row, quantity: 0.5 }, 400);
    await api(
      "purchases",
      { ...row, date: new Date(Date.now() + 86400000) },
      400,
    );
    const updated = await api(
      "purchases/" + purchase._id,
      { ...row, quantity: 4 },
      200,
      "PUT",
    );
    assert.equal(updated.quantity, 4);
    await api("products/" + p._id, {}, 409, "DELETE");
    await api("purchases/" + purchase._id, {}, 200, "DELETE");
    await api("products/" + p._id, {}, 200, "DELETE");
    const contact = {
      name: "Проверка",
      phone: "+375 (29) 111-22-33",
      address: "Минск",
    };
    const supplier = await api("suppliers", contact);
    await api(
      "suppliers/" + supplier._id,
      { ...contact, address: "Гродно" },
      200,
      "PUT",
    );
    const offer = {
      supplier: supplier._id,
      product: data.products[0]._id,
      date: new Date(Date.now() + 86400000),
      cost: 5,
    };
    const price = await api("prices", offer);
    await api("prices/" + price._id, { ...offer, cost: 6 }, 200, "PUT");
    await api("suppliers/" + supplier._id, {}, 409, "DELETE");
    await api("prices/" + price._id, {}, 200, "DELETE");
    await api("suppliers/" + supplier._id, {}, 200, "DELETE");
    await api("chat", { question: "Как ухаживать за кошкой?" }, 503);
    const realFetch = global.fetch;
    process.env.HF_TOKEN = "test-only";
    try {
      for (const [status, expected, message] of [
        [400, 503, "HF_MODEL"],
        [402, 402, "кредиты"],
        [403, 503, "HF_TOKEN"],
        [429, 429, "лимит"],
      ]) {
        global.fetch = async (url, options) =>
          url === "https://router.huggingface.co/v1/chat/completions"
            ? Response.json({ error: status === 400 ? { code: "model_not_supported" } : "private" }, { status })
            : realFetch(url, options);
        const result = await api("chat", { question: "Корм" }, expected);
        assert.ok(result.error.includes(message));
      }
      process.env.AI_PROVIDER = "groq";
      await api("chat", { question: "Корм" }, 503);
      process.env.GROQ_API_KEY = "groq-test-only";
      global.fetch = (target, options) => {
        if (target.startsWith(url + "/")) return realFetch(target, options);
        assert.equal(target, "https://api.groq.com/openai/v1/chat/completions");
        assert.equal(options.headers.Authorization, "Bearer groq-test-only");
        const body = JSON.parse(options.body);
        assert.equal(body.model, "openai/gpt-oss-20b");
        assert.equal(body.messages.at(-1).content, "Корм");
        return Promise.resolve(Response.json({choices:[{message:{content:"Ответ Groq"}}]}));
      };
      assert.deepEqual(await api("chat", { question: "Корм" }), {answer:"Ответ Groq"});
      const state = await (await realFetch(url + "/api")).json();
      assert.equal(state.aiProvider, "Groq");
      assert.ok(!JSON.stringify(state).includes("groq-test-only"));
    } finally {
      delete process.env.GROQ_API_KEY;
      global.fetch = realFetch;
      delete process.env.HF_TOKEN;
    }
    await api("logout", {});
    await api("products", product, 401);
    console.log("API OK");
    browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
    });
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url);
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).first().click();
    await page.waitForSelector("article");
    assert.equal(await page.locator("article").count(), 10);
    assert.equal(await page.locator("form").count(), 0);
    await click("Кошки");
    assert.equal(await page.locator("article").count(), 7);
    await click("Все");
    await page.selectOption(".tools select", "price");
    const values = await page
      .locator("article strong")
      .evaluateAll((nodes) => nodes.map((n) => parseFloat(n.innerText)));
    assert.deepEqual(
      values,
      [...values].sort((a, b) => a - b),
    );
    await page.fill("[type=search]", "FD-001");
    await page.waitForFunction(
      () => document.querySelectorAll("article").length === 1,
    );
    await click("Подробнее →");
    await page.getByText(/Новая цена/).waitFor();
    await page.locator("article summary").click();
    assert.match(await page.locator("article details").innerText(), /UTC/);
    await click("Вход");
    await page.fill("[name=login]", "admin");
    await page.fill("[name=password]", "PetCare123!");
    await click("Войти");
    await click("+ Добавить");
    await page.fill("[name=name]", "Тест");
    await page.fill("[name=sku]", "TEST-1");
    await page.fill("[name=price]", "5.25");
    await click("Сохранить");
    await page.waitForFunction(
      () => document.querySelectorAll("article").length === 11,
    );
    await page.reload();
    await page.getByText(/TEST-1/).waitFor();
    await click("В корзину");
    await page.locator("output").waitFor();
    await page.locator("output").waitFor({ state: "detached" });
    await click("Консультант");
    let reply = "Начните с ежедневного ухода. 1. **Корм** — подберите рацион по возрасту. 2. **Вода** — следите за чистотой миски.\n3. **Прогулки** — учитывайте активность собаки.\n\nУдачи вам и вашей собаке!";
    await page.route("**/api/chat", route => route.fulfill({ json: { answer: reply } }));
    await page.fill("[name=question]", "Как ухаживать за собакой?");
    await click("Спросить");
    const answer = page.locator(".consultation-answer");
    await answer.waitFor();
    assert.equal(await answer.locator("ol li").count(), 3);
    assert.equal(await answer.locator("strong").count(), 3);
    assert.ok(!(await answer.innerText()).includes("**"));
    if (process.env.LR4_PREVIEW) await page.locator("main").screenshot({path:"/tmp/lr4-wide.png"});
    await page.setViewportSize({ width: 375, height: 812 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.LR4_PREVIEW) await page.locator("main").screenshot({path:"/tmp/lr4-phone.png"});
    reply = "### Уход\n- **Шерсть**\n- Гигиена\n<img src=x>";
    await click("Спросить");
    await answer.locator("h3").waitFor();
    assert.equal(await answer.locator("ul li").count(), 2);
    assert.equal(await answer.locator("img").count(), 0);
    for (const name of ["Каталог", "Поставщики", "Закупки", "Изменения цен"]) {
      await click(name);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        name,
      );
    }
    await click("Выйти · admin");
    await page.getByText("Вход", { exact: true }).waitFor();
    assert.equal(await page.getByText("+ Добавить").count(), 0);
    assert.deepEqual(errors, []);
    console.log("Browser OK");
  } finally {
    await browser?.close();
    server.close();
    if (mongoose.connection.name === db)
      await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}
test().catch(async (e) => {
  await mongoose.disconnect();
  console.error(e);
  process.exitCode = 1;
});
