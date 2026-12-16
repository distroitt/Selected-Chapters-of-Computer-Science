import React, { useState, useEffect, useContext, createContext } from "react";
import { createRoot } from "react-dom/client";
import Answer from "./Answer";
const Context = createContext(null);
const titles = {
  products: "Каталог",
  suppliers: "Поставщики",
  purchases: "Закупки",
  prices: "Изменения цен",
  detail: "Карточка товара",
  login: "Вход",
  chat: "Консультант",
};
const fields = {
  products: ["name", "sku", "price", "pet"],
  suppliers: ["name", "address", "phone"],
  purchases: ["product", "supplier", "date", "quantity", "cost"],
  prices: ["product", "supplier", "date", "cost"],
};
const labels = {
  name: "Название",
  sku: "Артикул",
  price: "Цена, BYN",
  pet: "Для кого",
  address: "Адрес",
  phone: "Телефон",
  product: "Товар",
  supplier: "Поставщик",
  date: "Дата",
  quantity: "Количество",
  cost: "Закупочная цена, BYN",
  login: "Логин",
  password: "Пароль",
  question: "Вопрос об уходе за питомцем",
};
const pets = ["Все", "Кошки", "Собаки"];
const local = (d) => new Date(d).toLocaleString("ru-RU");
const stamp = (d) =>
  local(d) +
  " · " +
  new Date(d).toISOString().slice(0, 19).replace("T", " ") +
  " UTC";
const Dates = ({ row }) => (
  <details>
    <summary>Создано и изменено</summary>Создано {stamp(row.createdAt)}
    <br />
    Изменено {stamp(row.updatedAt)}
  </details>
);
class InventoryManager extends React.Component {
  state = { time: new Date(), open: false };
  componentDidMount() {
    this.timer = setInterval(() => this.setState({ time: new Date() }), 1000);
  }
  componentWillUnmount() {
    clearInterval(this.timer);
  }
  render() {
    return (
      <footer
        onDoubleClick={this.props.refresh}
        title="Двойной щелчок обновит данные"
      >
        {Intl.DateTimeFormat().resolvedOptions().timeZone} ·{" "}
        {stamp(this.state.time)}{" "}
        <button onClick={this.props.refresh}>
          Обновить склад · {this.props.total} шт.
        </button>
        <button onClick={() => this.setState({ open: !this.state.open })}>
          Остатки по товарам
        </button>
        {this.state.open && (
          <ul>
            {this.props.products.map((p) => (
              <li key={p._id}>
                {p.name} —{" "}
                {this.props.purchases
                  .filter((x) => x.product === p._id)
                  .reduce((s, r) => s + r.quantity, 0)}{" "}
                шт.
              </li>
            ))}
          </ul>
        )}
      </footer>
    );
  }
}
function PetProductMatcher() {
  const { pet, setPet } = useContext(Context);
  return (
    <div className="tabs">
      {pets.map((p) => (
        <button key={p} aria-pressed={pet === p} onClick={() => setPet(p)}>
          {p}
        </button>
      ))}
    </div>
  );
}
const SupplierDashboard = ({ rows = [], actions }) => (
  <section>
    {rows.map((r) => (
      <article key={r._id}>
        <h2>{r.name}</h2>
        <p>{r.address}</p>
        <p>{r.phone}</p>
        <Dates row={r} />
        {actions(r)}
      </article>
    ))}
  </section>
);
function Editor({ page, row = {}, save, close }) {
  const { data } = useContext(Context);
  const [busy, setBusy] = useState(false);
  return (
    <form
      onInvalid={(e) => e.target.focus()}
      onKeyDown={(e) => e.key === "Escape" && close()}
      onSubmit={async (e) => {
        e.preventDefault();
        const values = Object.fromEntries(new FormData(e.currentTarget));
        if (values.date) {
          const d = new Date(values.date);
          if (
            row.date &&
            Math.floor(+new Date(row.date) / 60000) === Math.floor(+d / 60000)
          )
            values.date = row.date;
          else values.date = d.toISOString();
        }
        setBusy(true);
        try {
          await save(values);
        } finally {
          setBusy(false);
        }
      }}
    >
      {(
        fields[page] ||
        (page === "login" ? ["login", "password"] : ["question"])
      ).map((k) => {
        const options =
          k === "pet" ? pets.map((name) => ({ name })) : ["supplier", "product"].includes(k) ? data[k + "s"] : undefined;
        const date = k === "date",
          number = ["price", "cost", "quantity"].includes(k);
        const d = new Date(row[k] || Date.now());
        return (
          <label key={k}>
            {labels[k]}
            {options ? (
              <select required name={k} defaultValue={row[k]}>
                {options.map((o) => (
                  <option key={o._id || o.name} value={o._id || o.name}>
                    {o.name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                required
                name={k}
                type={
                  date
                    ? "datetime-local"
                    : number
                      ? "number"
                      : k === "password"
                        ? "password"
                        : "text"
                }
                defaultValue={
                  date
                    ? new Date(+d - d.getTimezoneOffset() * 60000)
                        .toISOString()
                        .slice(0, 16)
                    : row[k]
                }
                min={number ? (k === "quantity" ? 1 : 0.01) : undefined}
                max={
                  date && page === "purchases"
                    ? new Date(
                        Date.now() - new Date().getTimezoneOffset() * 60000,
                      )
                        .toISOString()
                        .slice(0, 16)
                    : number
                      ? k === "quantity"
                        ? 100000
                        : 1000000
                      : undefined
                }
                step={number ? (k === "quantity" ? 1 : 0.01) : undefined}
                maxLength={k === "question" ? 500 : k === "phone" ? 24 : 100}
                pattern={
                  k === "sku"
                    ? "[A-Z0-9\\-]+"
                    : k === "phone"
                      ? "(?=(?:[^0-9]*[0-9]){7})[+0-9 \\(\\)\\-]+"
                      : undefined
                }
                onBlur={(e) => {
                  if (e.target.type === "text")
                    e.target.value = e.target.value.trim();
                }}
              />
            )}
          </label>
        );
      })}
      <button className="primary" disabled={busy}>
        {busy
          ? "Подождите…"
          : page === "login"
            ? "Войти"
            : page === "chat"
              ? "Спросить"
              : "Сохранить"}
      </button>
      {fields[page] && (
        <button type="button" onClick={close}>
          Отмена
        </button>
      )}
    </form>
  );
}
function App() {
  const [data, setData] = useState({}),
    [page, setPage] = useState("products"),
    [id, setId] = useState(""),
    [edit, setEdit] = useState(null),
    [q, search] = useState(""),
    [sort, order] = useState(""),
    [pet, setPet] = useState("Все"),
    [notice, tell] = useState(""),
    [answer, respond] = useState(""),
    [cart, add] = useState([]);
  function go(p) {
    setPage(p);
    setEdit(null);
    search("");
    order("");
    setPet("Все");
    respond("");
  }
  async function run(path = "", body, method = "POST") {
    try {
      if (path) {
        if (path === "chat") respond({loading: true});
        const res = await fetch("/api/" + path, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const result = await res.json().catch(() => ({}));
        if (path === "chat" && !res.ok && result.error) {
          respond({error: result.error});
          return;
        }
        if (!res.ok) {
          if (res.status === 401 && page !== "login") {
            setData({ ...data, user: null });
            go("login");
          }
          throw Error(result.error || "Войдите снова");
        }
        if (path === "chat") {
          respond({text: result.answer});
          return;
        }
        setEdit(null);
        tell("Готово");
        if (["login", "logout"].includes(path)) {
          go("products");
          add([]);
        }
      }
      setData(await (await fetch("/api")).json());
    } catch (e) {
      if (path === "chat") respond({error: e.message});
      else tell(e.message);
    }
  }
  useEffect(() => {
    run();
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => tell(""), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (page !== "login" || !data.google) return;
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.onload = () => {
      window.google.accounts.id.initialize({
        client_id: data.google,
        callback: ({ credential }) => run("login", { credential }),
      });
      window.google.accounts.id.renderButton(
        document.querySelector("#google"),
        { theme: "outline" },
      );
    };
    document.head.append(s);
    return () => s.remove();
  }, [page, data.google]);
  if (!data.products) return <p>{notice || "Загрузка…"}</p>;
  const list = fields[page],
    user = data.user;
  function val(r, k) {
    return data[k + "s"]?.find((o) => o._id === r[k])?.name ?? r[k];
  }
  const key = sort || list?.[0];
  const rows = list
    ? data[page]
        .filter(
          (r) =>
            (pet === "Все" || r.pet === "Все" || pet === r.pet) &&
            list.some((k) =>
              String(val(r, k)).toLowerCase().includes(q.toLowerCase()),
            ),
        )
        .sort((a, b) =>
          typeof val(a, key) === "number"
            ? val(a, key) - val(b, key)
            : String(val(a, key)).localeCompare(String(val(b, key)), "ru", {
                numeric: true,
              }) * (key === "date" ? -1 : 1),
        )
    : [];
  function actions(r) {
    return (
      user && (
        <div>
          <button onClick={() => setEdit(r)}>Изменить</button>
          <button
            onClick={() =>
              confirm("Удалить запись?") &&
              run(page + "/" + r._id, {}, "DELETE")
            }
          >
            Удалить
          </button>
        </div>
      )
    );
  }
  function card(r, full = false) {
    const history = data.purchases.filter((x) => x.product === r._id);
    return (
      <article key={r._id}>
        <small>
          {r.sku} · {r.pet}
        </small>
        <h2>{r.name}</h2>
        <strong>{r.price.toFixed(2)} BYN</strong>
        <p>На складе · {history.reduce((s, x) => s + x.quantity, 0)} шт.</p>
        {full ? (
          <>
            {[...history, ...data.prices.filter((x) => x.product === id)].map(
              (x) => (
                <p key={x._id}>
                  {val(x, "supplier")} ·{" "}
                  {x.quantity ? x.quantity + " шт." : "Новая цена"} · {x.cost}{" "}
                  BYN · {stamp(x.date)}
                </p>
              ),
            )}
            <button onClick={() => go("products")}>К каталогу</button>
          </>
        ) : (
          <button
            className="primary"
            onClick={() => {
              setId(r._id);
              go("detail");
            }}
          >
            Подробнее →
          </button>
        )}
        {user && (
          <button
            onClick={() => {
              add([...cart, r]);
              tell("В корзине · " + (cart.length + 1));
            }}
          >
            В корзину
          </button>
        )}
        <Dates row={r} />
        {!full && actions(r)}
      </article>
    );
  }
  const selected = data.products.find((r) => r._id === id);
  return (
    <Context.Provider value={{ data, pet, setPet }}>
      <header>
        <img src="/logo.svg" width="40" alt="" />
        <b>PetCare Market</b>
        <nav>
          {[
            ...Object.keys(fields),
            "detail",
            ...(user ? ["chat"] : ["login"]),
          ].map((p) => (
            <button
              key={p}
              aria-pressed={page === p}
              onClick={() => {
                if (p === "detail" && !selected) setId(data.products[0]?._id);
                go(p);
              }}
            >
              {titles[p]}
            </button>
          ))}
        </nav>
        {user && (
          <button onClick={() => run("logout", {})}>Выйти · {user}</button>
        )}
      </header>
      <main className={page === "chat" ? "consultation" : undefined}>
        <h1>{titles[page]}</h1>
        {notice && <output>{notice}</output>}
        {list && (
          <div className="tools">
            <input
              onFocus={(e) => e.target.select()}
              type="search"
              placeholder="Поиск…"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            <select
              aria-label="Сортировка"
              value={key}
              onChange={(e) => order(e.target.value)}
            >
              {list.map((k) => (
                <option key={k} value={k}>
                  По полю «{labels[k]}»
                </option>
              ))}
            </select>
            {page === "products" && <PetProductMatcher />}
            {user && (
              <button className="primary" onClick={() => setEdit({})}>
                + Добавить
              </button>
            )}
          </div>
        )}
        {(edit || page === "login" || page === "chat") && (
          <Editor
            key={page + (edit?._id || "")}
            page={page}
            row={edit || {}}
            close={() => setEdit(null)}
            save={(v) =>
              run(
                page + (edit?._id ? "/" + edit._id : ""),
                v,
                edit?._id ? "PUT" : "POST",
              )
            }
          />
        )}
        {page === "login" && <div id="google" />}
        {page === "chat" && (
          <>
            <p className="provider-note">Вопрос отправляется в {data.aiProvider}.</p>
            <div role="status" aria-live="polite">
              {answer.loading ? <p>Готовлю ответ…</p> :
                answer.text ? <Answer text={answer.text} /> :
                <p>{answer.error || (!data.ai ? `Добавьте ${data.aiKeyName} в .env и перезапустите сервер.` : "")}</p>}
            </div>
          </>
        )}
        {list && !rows.length && <p>Записей нет</p>}
        {page === "products" && <section>{rows.map((r) => card(r))}</section>}
        {page === "detail" && (selected ? card(selected, true) : "Нет товара")}
        {page === "suppliers" && (
          <SupplierDashboard rows={rows} actions={actions} />
        )}
        {["prices", "purchases"].includes(page) && (
          <section>
            {rows.map((r) => (
              <article key={r._id}>
                <small>{val(r, "supplier")}</small>
                <h2>{val(r, "product")}</h2>
                <strong>
                  {r.quantity && r.quantity + " шт. × "}
                  {r.cost} BYN
                </strong>
                <p>{stamp(r.date)}</p>
                <Dates row={r} />
                {actions(r)}
              </article>
            ))}
          </section>
        )}
        {cart.length > 0 && (
          <details>
            <summary>Корзина · {cart.length}</summary>
            {cart.map((r, i) => (
              <p key={i}>
                {r.name} · {r.price} BYN{" "}
                <button onClick={() => add(cart.filter((_, j) => i !== j))}>
                  Убрать
                </button>
              </p>
            ))}
          </details>
        )}
        <InventoryManager
          products={data.products}
          purchases={data.purchases}
          total={data.purchases.reduce((s, r) => s + r.quantity, 0)}
          refresh={() => run()}
        />
      </main>
    </Context.Provider>
  );
}
createRoot(document.querySelector("#root")).render(<App />);
