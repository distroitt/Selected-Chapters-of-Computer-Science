const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { chromium } = require("playwright");
const start = require("./server");
async function test() {
  const db =
    "lr4_test_" + require("node:crypto").randomBytes(10).toString("hex");
  const server = await start("mongodb://127.0.0.1:27018/" + db, 0);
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
      if (r.ok) return JSON.parse(text);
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
    await api("logout", {});
    await api("products", product, 401);
    console.log("API OK");
    browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
    });
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    page.on("pageerror", console.error);
    await page.goto(url);
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).first().click();
    await page.waitForSelector("article");
    assert.equal(await page.locator("article").count(), 10);
    await page.fill("[type=search]", "FD-001");
    await page.waitForFunction(
      () => document.querySelectorAll("article").length === 1,
    );
    await click("Подробнее →");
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
    await page.setViewportSize({ width: 375, height: 812 });
    for (const name of ["Каталог", "Поставщики", "Закупки", "Изменения цен"]) {
      await click(name);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        name,
      );
    }
    console.log("Browser OK");
  } finally {
    await browser?.close();
    server.close();
    if (mongoose.connection.name === db)
      await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
