// Offline contract check for the data/auth providers: `npx tsx src/providers/data.check.ts`
// fetch is stubbed; every request the providers make is validated against backend/openapi.json
// (path + method exist, query params declared, JSON body keys known to the request schema),
// and backend-shaped responses are checked to map onto the page types.
/* eslint-disable @typescript-eslint/no-explicit-any -- test stubs poke at untyped JSON */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const specPath = process.env.OPENAPI_JSON ?? resolve(here, "../../../backend/backend/openapi.json"); // override: check against a freshly exported spec
const spec = existsSync(specPath) ? JSON.parse(readFileSync(specPath, "utf8")) : null;
if (!spec) console.warn(`data.check: ${specPath} not found — contract validation skipped`);

type Call = { method: string; path: string; query: Record<string, string>; body: unknown; headers: Record<string, string> };
const calls: Call[] = [];
let routes: Record<string, unknown> = {};

const schemaProps = (s: any): Set<string> | null => {
  if (!s) return null;
  if (s.$ref) return schemaProps(spec.components.schemas[s.$ref.split("/").pop()]);
  if (s.anyOf) return s.anyOf.map(schemaProps).find(Boolean) ?? null;
  return s.properties ? new Set(Object.keys(s.properties)) : null;
};
const findOp = (method: string, path: string) => {
  for (const [tpl, ops] of Object.entries<any>(spec.paths)) {
    const re = new RegExp(`^${tpl.replace(/\{[^}]+\}/g, "[^/]+")}$`);
    if (re.test(path) && ops[method.toLowerCase()]) return ops[method.toLowerCase()];
  }
  return null;
};
const validate = (c: Call) => {
  if (!spec) return;
  const op = findOp(c.method, c.path);
  assert.ok(op, `no ${c.method} ${c.path} in openapi.json`);
  const declared = new Set((op.parameters ?? []).filter((p: any) => p.in === "query").map((p: any) => p.name));
  for (const k of Object.keys(c.query)) assert.ok(declared.has(k), `${c.method} ${c.path}: unknown query param ${k}`);
  const json = op.requestBody?.content?.["application/json"]?.schema;
  if (json && c.body && typeof c.body === "object" && !Array.isArray(c.body)) {
    const props = schemaProps(json);
    if (props) for (const k of Object.keys(c.body)) assert.ok(props.has(k), `${c.method} ${c.path}: unknown body key ${k}`);
  }
};

globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
  const url = new URL(String(input));
  const method = init.method ?? "GET";
  const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
  const call = { method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, headers: (init.headers ?? {}) as Record<string, string> };
  calls.push(call);
  validate(call);
  const key = `${method} ${url.pathname}`;
  const hit = Object.keys(routes).find((k) => k === key) ?? Object.keys(routes).find((k) => new RegExp(`^${k}$`).test(key));
  if (!hit) return new Response(JSON.stringify({ error: { code: "not_found", message: "Не найдено", details: {} } }), { status: 404, headers: { "content-type": "application/json" } });
  const r0 = routes[hit] as any;
  const r = typeof r0 === "function" ? r0() : r0; // a function stub answers per call (e.g. growing image lists)
  if (r?.__status) return new Response(JSON.stringify(r.body), { status: r.__status, headers: { "content-type": "application/json" } });
  return new Response(r == null ? null : JSON.stringify(r), { status: r == null ? 204 : 200, headers: { "content-type": "application/json" } });
}) as typeof fetch;

const { dataProvider: dp, receiptApi } = await import("./data.ts");
const { authProvider } = await import("./auth.ts");
const reset = (r: Record<string, unknown>) => ((routes = r), (calls.length = 0));
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, size: 100 });

// --- auth: form login, CSRF echoed on unsafe methods
reset({ "POST /api/v1/admin/auth/login": { id: 1, username: "admin", csrf_token: "tok" }, "GET /api/v1/admin/staff/me": { id: 1, name: "Айдана", username: "admin", email: "a@t.kz", is_superuser: true, permissions: [] } });
assert.equal((await authProvider.login({ email: "a@t.kz", password: "secret123" })).success, true);
assert.ok(calls[0].body instanceof URLSearchParams && calls[0].body.get("username") === "a@t.kz");

// --- orders: filters → query, backend fields → page fields
const order = {
  id: 7, number: "A-0007", parent_id: null, status: "new", mode: "retail", payment_method: "transfer", payment_status: "pending",
  delivery_type: "delivery", total: "12500.00", is_estimated: true, expected_date: null, created_at: "2026-10-30T10:00:00Z",
  delivery_address: { city: "Алматы", street: "Абая", house: "1", apartment: null }, delivery_date: "2026-11-02", slot_id: 3, zone_id: 1,
  contact_name: "Ерлан", contact_phone: "+77001112233", comment: null, subtotal: "11500.00", discount_total: "0.00", delivery_fee: "1000.00",
  cancel_reason: null, courier: null, invoice: null, payment_id: 70, customer: { id: 5, name: "Ерлан", phone: null, email: null },
  items: [{ id: 71, product_id: 1, pack_id: 2, name: "Сыр", sku: "S1", pack_name: "кг", qty_in_base: "1", unit_price: "5750.00", quantity: "2.000",
    line_total: "11500.00", discount_amount: "0", actual_weight: null, estimated: true, is_preorder: false }],
  idempotency_key: null, conditions_snapshot: {},
};
reset({ "GET /api/v1/admin/orders": page([order]), "GET /api/v1/admin/orders/7": order, "POST /api/v1/admin/orders/7/status": { ...order, status: "cancelled" }, "POST /api/v1/admin/payments/70/confirm": {}, "PATCH /api/v1/admin/orders/7/items": order });
const list = await dp.getList({ resource: "orders", pagination: { currentPage: 2, pageSize: 20 }, filters: [
  { field: "status", operator: "eq", value: "new" }, { field: "createdAt", operator: "gte", value: "2026-10-01" },
  { field: "status", operator: "ne", value: "cancelled" }, { field: "paymentMethod", operator: "eq", value: "transfer" },
] });
assert.deepEqual(calls[0].query, { status: "new", date_from: "2026-10-01", payment_method: "transfer", page: "2", size: "20" });
const o = list.data[0] as any;
assert.equal(o.id, "7"); assert.equal(o.total, 12500); assert.equal(o.customerPhone, "+77001112233");
assert.equal(o.address, "Алматы, Абая, д. 1"); assert.equal(o.items[0].qty, 2); assert.equal(o.paymentId, "70");
calls.length = 0;
await dp.update({ resource: "orders", id: "7", variables: { status: "cancelled", cancelReason: "нет товара" } });
assert.deepEqual(calls[0].body, { status: "cancelled", reason: "нет товара" });
assert.equal(calls[0].headers["X-CSRF-Token"], "tok");
reset({ ...routes });
await dp.update({ resource: "orders", id: "7", variables: { paymentStatus: "confirmed" } });
assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), ["GET /api/v1/admin/orders/7", "POST /api/v1/admin/payments/70/confirm", "GET /api/v1/admin/orders/7"]);
reset({ ...routes });
await dp.update({ resource: "orders", id: "7", variables: { items: [{ id: 71, actual_weight: 2.1 }] } });
assert.deepEqual(calls[0].body, { items: [{ id: 71, actual_weight: 2.1 }] });

// --- products: "all rows" paging, create with packs, pack diff on update, bulk
const product = { id: 3, external_id: null, source: "manual", sku: "S1", name: "Сыр", category_id: 2, barcode: null, brand: null, base_unit: "kg",
  is_weighted: true, weight_step: "0.100", is_perishable: true, shelf_life_days: 7, preorder_allowed: false, description: null, images: [], is_active: true,
  packs: [{ id: 10, external_id: null, name: "1 кг", qty_in_base: "1.000", retail_price: "5750.00", wholesale_price: null, wholesale_min_qty: null, visibility: "retail", step: "1.000", min_qty: "1.000", sort_order: 0, is_active: true },
    { id: 11, external_id: null, name: "5 кг", qty_in_base: "5.000", retail_price: null, wholesale_price: "25000.00", wholesale_min_qty: "12.000", visibility: "wholesale", step: "1.000", min_qty: "1.000", sort_order: 1, is_active: true }] };
reset({ "GET /api/v1/admin/catalog/products": { items: [product], total: 1, page: 1, size: 100 }, "GET /api/v1/admin/catalog/products/3": product,
  "PATCH /api/v1/admin/catalog/products/3": product, "PATCH /api/v1/admin/catalog/packs/10": {}, "DELETE /api/v1/admin/catalog/packs/11": null,
  "POST /api/v1/admin/catalog/products/3/packs": {}, "POST /api/v1/admin/catalog/products": product, "POST /api/v1/admin/catalog/products/bulk": { updated: 1 } });
const all = await dp.getList({ resource: "products", pagination: { mode: "off" }, filters: [{ operator: "or", value: [{ field: "name", operator: "contains", value: "сыр" }] }, { field: "hidden", operator: "eq", value: false }] });
assert.deepEqual(calls[0].query, { q: "сыр", is_active: "true", page: "1", size: "100" });
const p = all.data[0] as any;
assert.equal(p.packs[0].wholesaleMinQty, null); assert.equal(p.packs[1].wholesaleMinQty, 12);
assert.equal(p.baseUnit, "кг"); assert.equal(p.packs[0].retailPrice, 5750); assert.equal(p.hidden, false);
reset({ ...routes });
const packV = (id: string | undefined, label: string) => ({ id, label, baseQty: 1, retailPrice: 100, wholesalePrice: null, wholesaleMinQty: null, visibility: "retail", step: 1, minQty: 1 });
await dp.update({ resource: "products", id: "3", variables: { name: "Сыр", hidden: true, baseUnit: "кг", packs: [packV("10", "1 кг"), packV(undefined, "2 кг")] } });
assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), [
  "GET /api/v1/admin/catalog/products/3", "PATCH /api/v1/admin/catalog/products/3", "DELETE /api/v1/admin/catalog/packs/11",
  "PATCH /api/v1/admin/catalog/packs/10", "POST /api/v1/admin/catalog/products/3/packs", "GET /api/v1/admin/catalog/products/3",
]);
assert.deepEqual(calls[1].body, { name: "Сыр", base_unit: "kg", is_active: false });
assert.equal((calls[3].body as any).wholesale_min_qty, null);
reset({ ...routes });
await dp.create({ resource: "products", variables: { sku: "S2", name: "Х", categoryId: "2", baseUnit: "шт", packs: [packV(undefined, "шт")] } });
assert.equal((calls[0].body as any).packs[0].name, "шт");
reset({ ...routes });
// Артикул left blank on create → sku left out of the body, the server's generated one comes back
reset({ ...routes, "POST /api/v1/admin/catalog/products": { ...product, id: 9, sku: "MLK-00001" } });
const gen = await dp.create({ resource: "products", variables: { sku: undefined, name: "Х", categoryId: "2", baseUnit: "шт", packs: [packV(undefined, "шт")] } });
assert.ok(!("sku" in (calls[0].body as object)), "blank sku must be left out");
assert.equal((gen.data as any).sku, "MLK-00001");
reset({ ...routes });
// several photos: the stubs keep a server-side image list (POST appends, DELETE removes, PUT reorders)
const img = (key: string) => ({ key, thumb: `http://h/${key}.jpg`, detail: `http://h/${key}-d.jpg` });
const withImgs = { ...product, images: [img("a"), img("b")] };
let server: string[] = [];
const photoRoutes = (start: string[]) => (
  (server = [...start]),
  {
    ...routes,
    "GET /api/v1/admin/catalog/products/3": () => ({ ...product, images: server.map(img) }),
    "DELETE /api/v1/admin/catalog/products/3/images": () => ((server = server.filter((k) => k !== calls.at(-1)!.query.key)), { ...product, images: server.map(img) }),
    "POST /api/v1/admin/catalog/products/3/images": () => ((server = [...server, `n${server.length}`]), { ...product, images: server.map(img) }),
    "PUT /api/v1/admin/catalog/products/3/images/order": () => ((server = (calls.at(-1)!.body as any).keys), { ...product, images: server.map(img) }),
  }
);
reset(photoRoutes(["a", "b"]));
const one = await dp.getOne({ resource: "products", id: "3" });
assert.deepEqual((one.data as any).images, [{ key: "a", url: "http://h/a.jpg" }, { key: "b", url: "http://h/b.jpg" }]);
assert.equal((one.data as any).imageUrl, "http://h/a.jpg");
// drop one kept photo, append two new Files in order: nothing else deleted, order already right → no PUT
calls.length = 0;
const f1 = new File([new Uint8Array(1)], "1.png", { type: "image/png" }), f2 = new File([new Uint8Array(1)], "2.png", { type: "image/png" });
await dp.update({ resource: "products", id: "3", variables: { images: [{ key: "b", url: "x" }, f1, f2] } });
assert.deepEqual(calls.map((c) => `${c.method} ${c.path}${c.query.key ? `?key=${c.query.key}` : ""}`), [
  "GET /api/v1/admin/catalog/products/3", "GET /api/v1/admin/catalog/products/3",
  "DELETE /api/v1/admin/catalog/products/3/images?key=a", "POST /api/v1/admin/catalog/products/3/images", "POST /api/v1/admin/catalog/products/3/images",
]);
assert.equal(((calls[3].body as FormData).get("file") as File).name, "1.png");
// new upload placed first → PUT /order with the server key the upload got
reset(photoRoutes(["a", "b"]));
const res = await dp.update({ resource: "products", id: "3", variables: { images: [f1, { key: "b", url: "x" }] } });
assert.deepEqual(calls.at(-1)!.body, { keys: ["n1", "b"] });
assert.equal((res.data as any).imageUrl, "http://h/n1.jpg");
// pure reorder of kept photos → only the PUT
reset(photoRoutes(["a", "b"]));
await dp.update({ resource: "products", id: "3", variables: { images: [{ key: "b", url: "x" }, { key: "a", url: "x" }] } });
assert.deepEqual(calls.filter((c) => c.method !== "GET").map((c) => [c.method, c.body]), [["PUT", { keys: ["b", "a"] }]]);
reset(photoRoutes(["a", "b"]));
await dp.update({ resource: "products", id: "3", variables: { images: [{ key: "a", url: "x" }, { key: "b", url: "x" }] } });
assert.ok(!calls.some((c) => c.method !== "GET"), "unchanged order sends nothing");
reset({ ...routes, "GET /api/v1/admin/catalog/products/3": withImgs });
await dp.updateMany!({ resource: "products", ids: ["3"], variables: { categoryId: "4" } });
assert.deepEqual(calls[0].body, { ids: [3], action: "set_category", category_id: 4 });

// --- stock: adjust + threshold
reset({ "POST /api/v1/admin/stock/3/adjust": { product_id: 3, sku: "S1", name: "Сыр", base_unit: "kg", quantity: "5", reserved: "1", available: "4", low_threshold: "2", is_low: false },
  "PUT /api/v1/admin/stock/3/threshold": { product_id: 3, sku: "S1", name: "Сыр", base_unit: "kg", quantity: "5", reserved: "1", available: "4", low_threshold: "3", is_low: false } });
const st = await dp.update({ resource: "stock", id: "3", variables: { delta: 2, reason: "receipt", comment: "Поставка" } });
assert.equal((st.data as any).quantity, 5);
await dp.update({ resource: "stock", id: "3", variables: { lowThreshold: 3 } });
assert.deepEqual(calls[1].body, { low_threshold: 3 });

// --- conditions: PUT needs the full body, UI type codes → backend enum
const cond = { id: 4, name: "5%", type: "discount_percent", scope: "customer", mode: null, customer_id: 5, value: "5.00", priority: 0, is_active: true,
  starts_at: null, ends_at: null, targets: [{ id: 1, target_type: "category", category_id: 2, product_id: null }], created_at: "x", updated_at: "x" };
reset({ "GET /api/v1/admin/pricing/conditions/4": cond, "PUT /api/v1/admin/pricing/conditions/4": { ...cond, is_active: false } });
const c = await dp.update({ resource: "conditions", id: "4", variables: { enabled: false } });
assert.equal((c.data as any).type, "discount");
assert.deepEqual(calls[1].body, { name: "5%", type: "discount_percent", scope: "customer", mode: null, customer_id: 5, value: 5, priority: 0, is_active: false, is_hot_deal: false,
  starts_at: null, ends_at: null, targets: [{ target_type: "category", category_id: 2, product_id: null }] });
// priority and extra targets survive a toggle
const cond2 = { ...cond, priority: 5, targets: [...cond.targets, { id: 2, target_type: "product", category_id: null, product_id: 9 }] };
reset({ "GET /api/v1/admin/pricing/conditions/4": cond2, "PUT /api/v1/admin/pricing/conditions/4": cond2 });
await dp.update({ resource: "conditions", id: "4", variables: { enabled: false } });
assert.deepEqual(calls[1].body, { name: "5%", type: "discount_percent", scope: "customer", mode: null, customer_id: 5, value: 5, priority: 5,
  is_active: false, is_hot_deal: false, starts_at: null, ends_at: null, targets: cond2.targets.map((x) => ({ target_type: x.target_type, category_id: x.category_id, product_id: x.product_id })) });

// --- settings: nested requisites merged, only touched keys sent
reset({ "GET /api/v1/admin/settings": { shop_requisites: { name: "ТОО", bin: "1", bik: "KZ" }, vat_rate: "12.00" }, "PUT /api/v1/admin/settings": { vat_rate: "16.00" } });
const s = await dp.getOne({ resource: "settings", id: "main" });
assert.equal((s.data as any).vatRate, 12);
await dp.update({ resource: "settings", id: "main", variables: { legalName: "ТОО Т", vatRate: 16, supportEmail: "" } });
assert.deepEqual(calls.at(-1)!.body, { vat_rate: 16, support_email: null, shop_requisites: { name: "ТОО Т", bin: "1", bik: "KZ" } });
assert.deepEqual((s.data as any).quickDays, []);
await dp.update({ resource: "settings", id: "main", variables: { slotDaysAhead: 30, quickDays: [7, 1] } });
assert.deepEqual(calls.at(-1)!.body, { slot_days_ahead: 30, delivery_quick_days: [1, 7] });
await dp.update({ resource: "settings", id: "main", variables: { quickDays: [] } });
assert.deepEqual(calls.at(-1)!.body, { delivery_quick_days: null });

// --- the rest: query mapping only
reset({ "GET /api/v1/admin/customers": page([]), "GET /api/v1/admin/customers/wholesale-requests": page([]), "GET /api/v1/admin/audit": page([]),
  "GET /api/v1/admin/catalog/categories": [], "GET /api/v1/admin/delivery/couriers": page([]), "POST /api/v1/admin/customers/5/block": { id: 5, is_active: false } });
await dp.getList({ resource: "customers", filters: [{ operator: "or", value: [{ field: "name", operator: "contains", value: "ер" }, { field: "phone", operator: "contains", value: "ер" }] }, { field: "blocked", operator: "eq", value: true }] });
assert.deepEqual(calls[0].query, { search: "ер", is_active: "false", page: "1", size: "10" });
await dp.getList({ resource: "wholesale_requests", filters: [{ field: "status", operator: "eq", value: "pending" }, { field: "customerId", operator: "eq", value: "5" }] });
await dp.getList({ resource: "audit_log", filters: [{ field: "resource", operator: "eq", value: "order" }, { field: "staffId", operator: "eq", value: 1 }] });
await dp.getList({ resource: "couriers", pagination: { mode: "off" }, filters: [{ field: "active", operator: "eq", value: true }] });
await dp.getList({ resource: "categories", pagination: { mode: "off" } });
assert.equal((await dp.update({ resource: "customers", id: "5", variables: { blocked: true } }) as any).data.blocked, true);

// --- suppliers & receipts (Приёмка)
const supplier = { id: 5, name: "ИП Касымов", phone: null, bin: "123456789012", comment: null, is_active: true, created_at: "2026-11-14T08:00:00Z" };
const receipt = {
  id: 12, supplier_id: 5, supplier_name: "ИП Касымов", doc_number: "Н-1", doc_date: "2026-11-14", status: "draft", staff_id: 1, comment: null,
  posted_at: null, created_at: "2026-11-14T08:00:00Z", total: "900.00",
  items: [{ id: 71, product_id: 3, product_name: "Сыр", sku: "S1", base_unit: "kg", pack_id: 10, pack_name: "1 кг", pack_qty: "2.000",
    qty_in_base: "1.000", unit_cost: "450.00", base_qty: "2.000", line_total: "900.00" }],
};
reset({ "GET /api/v1/admin/suppliers": page([supplier]), "POST /api/v1/admin/suppliers": supplier, "PATCH /api/v1/admin/suppliers/5": { ...supplier, is_active: false } });
const sl = await dp.getList({ resource: "suppliers", filters: [{ field: "name", operator: "contains", value: "ип" }, { field: "active", operator: "eq", value: true }] });
assert.deepEqual(calls[0].query, { q: "ип", is_active: "true", page: "1", size: "10" });
assert.equal((sl.data[0] as any).phone, "");
await dp.create({ resource: "suppliers", variables: { name: "ИП Касымов", phone: "", bin: "123456789012" } });
assert.deepEqual(calls[1].body, { name: "ИП Касымов", phone: null, bin: "123456789012" });
const deact = await dp.update({ resource: "suppliers", id: "5", variables: { active: false } });
assert.equal(`${calls[2].method} ${calls[2].path}`, "PATCH /api/v1/admin/suppliers/5");
assert.deepEqual(calls[2].body, { is_active: false });
assert.equal((deact.data as any).active, false);

reset({ "GET /api/v1/admin/receipts": page([receipt]), "POST /api/v1/admin/receipts": receipt, "GET /api/v1/admin/receipts/12": receipt,
  "POST /api/v1/admin/receipts/12/items": receipt, "PATCH /api/v1/admin/receipts/12/items/71": receipt, "DELETE /api/v1/admin/receipts/12/items/71": receipt,
  "POST /api/v1/admin/receipts/12/post": { ...receipt, status: "posted" }, "GET /api/v1/admin/receipts/defaults": { pack_id: 10, last_cost: { pack_id: 10, unit_cost: "450.00" } },
  "GET /api/v1/admin/catalog/products/by-barcode/4870001112223": { ...product, barcode: "4870001112223" } });
const rl = await dp.getList({ resource: "receipts", filters: [{ field: "supplierId", operator: "eq", value: "5" }, { field: "status", operator: "eq", value: "draft" },
  { field: "docDate", operator: "gte", value: "2026-11-01" }, { field: "docDate", operator: "lte", value: "2026-11-14" }] });
assert.deepEqual(calls[0].query, { supplier_id: "5", status: "draft", date_from: "2026-11-01", date_to: "2026-11-14", page: "1", size: "10" });
const r0 = rl.data[0] as any;
assert.equal(r0.total, 900); assert.equal(r0.items[0].packQty, 2); assert.equal(r0.items[0].baseQty, 2); assert.equal(r0.items[0].baseUnit, "кг");
await dp.create({ resource: "receipts", variables: { supplierId: "5", docNumber: "", docDate: "2026-11-14" } });
assert.deepEqual(calls[1].body, { supplier_id: 5, doc_number: null, doc_date: "2026-11-14" });
reset({ ...routes });
await receiptApi.addItem("12", { productId: "3", packId: "10", packQty: 1, unitCost: 450 });
assert.deepEqual(calls[0].body, { product_id: 3, pack_id: 10, pack_qty: "1", unit_cost: "450" });
const upd = await receiptApi.updateItem("12", "71", { packQty: 2 });
assert.deepEqual(calls[1].body, { pack_qty: "2" });
assert.equal(upd.items[0].lineTotal, 900);
await receiptApi.addItem("12", { productId: "3", packId: "10", packQty: 1 }); // unpriced line
assert.deepEqual(calls.at(-1)!.body, { product_id: 3, pack_id: 10, pack_qty: "1" });
calls.pop();
await receiptApi.updateItem("12", "71", { packId: "11", unitCost: 5000 }); // pack change carries the new pack's price
assert.deepEqual(calls.at(-1)!.body, { pack_id: 11, unit_cost: "5000" });
calls.pop(); // keep the path assertions below aligned
await receiptApi.removeItem("12", "71");
const posted = await receiptApi.post("12");
await receiptApi.get("12");
assert.deepEqual(calls.slice(2).map((c) => `${c.method} ${c.path}`), [
  "DELETE /api/v1/admin/receipts/12/items/71", "POST /api/v1/admin/receipts/12/post", "GET /api/v1/admin/receipts/12",
]);
assert.equal(posted.status, "posted");
reset({ ...routes });
const d = await receiptApi.defaults("3", "5");
assert.deepEqual(calls[0].query, { product_id: "3", supplier_id: "5" });
assert.equal(d.packId, "10"); assert.equal(d.lastCost?.unitCost, 450);
const bp = await receiptApi.byBarcode("4870001112223");
assert.equal(`${calls[1].method} ${calls[1].path}`, "GET /api/v1/admin/catalog/products/by-barcode/4870001112223");
assert.equal(bp.packs[0].id, "10");
reset({ "GET /api/v1/admin/stock/movements": page([{ id: 1, product_id: 3, delta: "2.000", reason: "receipt", balance_after: "7", order_id: null, staff_id: 1,
  comment: "Приёмка #12", receipt_id: 12, created_at: "2026-11-14T09:00:00Z" }]) });
const mv = (await dp.getList({ resource: "stock_movements" })).data[0] as any;
assert.equal(mv.receiptId, "12"); assert.equal(mv.reason, "Поставка");
// error codes survive into HttpError
reset({ "POST /api/v1/admin/receipts/12/post": { __status: 409, body: { error: { code: "receipt_posted", message: "Накладная уже проведена", details: {} } } } });
await assert.rejects(receiptApi.post("12"), (e: any) => e.code === "receipt_posted" && e.statusCode === 409);
reset({ "POST /api/v1/admin/receipts/12/post": { __status: 400, body: { error: { code: "pack_inactive", message: "Фасовка неактивна", details: { pack_id: 10, item_id: 71 } } } } });
await assert.rejects(receiptApi.post("12"), (e: any) => e.code === "pack_inactive" && e.errors.item_id === 71);

// header edit (PATCH /receipts/{id}); blank number → null; unpriced lines map to null money
reset({ "PATCH /api/v1/admin/receipts/12": { ...receipt, supplier_id: 6 }, "GET /api/v1/admin/receipts/12": { ...receipt,
  items: [{ ...receipt.items[0], unit_cost: null, line_total: null }] } });
await dp.update({ resource: "receipts", id: "12", variables: { supplierId: "6", docNumber: " ", docDate: "2026-11-15", comment: "Пересорт" } });
assert.equal(`${calls[0].method} ${calls[0].path}`, "PATCH /api/v1/admin/receipts/12");
assert.deepEqual(calls[0].body, { supplier_id: 6, doc_number: null, doc_date: "2026-11-15", comment: "Пересорт" });
const unpriced = await receiptApi.get("12");
assert.equal(unpriced.items[0].unitCost, null); assert.equal(unpriced.items[0].lineTotal, null);

// --- category photo: create then upload; clearing deletes
const cat = { id: 7, name: "X", parent_id: null, sort_order: 0, image_url: null, is_active: true };
const catPhoto = { ...cat, image_url: "http://h/categories/7/" + "a".repeat(32) + "/thumb.jpg" };
reset({ "POST /api/v1/admin/catalog/categories": cat, "POST /api/v1/admin/catalog/categories/7/image": catPhoto,
  "PATCH /api/v1/admin/catalog/categories/7": catPhoto, "DELETE /api/v1/admin/catalog/categories/7/image": cat });
const made = await dp.create({ resource: "categories", variables: { name: "X", parentId: null, imageUrl: new File([new Uint8Array(1)], "a.png", { type: "image/png" }) } });
assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), ["POST /api/v1/admin/catalog/categories", "POST /api/v1/admin/catalog/categories/7/image"]);
assert.ok(!("image_url" in (calls[0].body as object)));
assert.ok((made.data as any).imageUrl.endsWith("thumb.jpg"));
await dp.update({ resource: "categories", id: "7", variables: { name: "X", parentId: null, imageUrl: null } });
assert.equal(`${calls.at(-1)!.method} ${calls.at(-1)!.path}`, "DELETE /api/v1/admin/catalog/categories/7/image");

// --- category Артикул prefix: trimmed + uppercased; blank → null (clears, "" would be a 422); absent → untouched
reset({ "POST /api/v1/admin/catalog/categories": { ...cat, sku_prefix: "MLK" }, "PATCH /api/v1/admin/catalog/categories/7": { ...cat, sku_prefix: null } });
const pre = await dp.create({ resource: "categories", variables: { name: "X", parentId: null, skuPrefix: " mlk " } });
assert.equal((calls[0].body as any).sku_prefix, "MLK");
assert.equal((pre.data as any).skuPrefix, "MLK");
calls.length = 0;
for (const blank of [null, "", "  "]) await dp.update({ resource: "categories", id: "7", variables: { name: "X", skuPrefix: blank } });
assert.deepEqual(calls.map((c) => (c.body as any).sku_prefix), [null, null, null]);
calls.length = 0;
await dp.update({ resource: "categories", id: "7", variables: { name: "Y" } });
assert.ok(!("sku_prefix" in (calls[0].body as object)), "no skuPrefix → field kept on the server");

// --- app v2: banners, promo codes, collections, recipes, reviews, ETA, hot deals, express zones, nutrition, settings
const png = () => new File([new Uint8Array(1)], "a.png", { type: "image/png" });
const banner = { id: 3, texts: { ru: { title: "Скидки" } }, image_url: null, background: null, action: "deals", action_value: null, mode: null,
  starts_at: null, ends_at: null, sort_order: 0, is_active: true, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" };
reset({ "POST /api/v1/admin/settings/banners": banner, "POST /api/v1/admin/settings/banners/3/image": { ...banner, image_url: "http://h/b.jpg" },
  "PATCH /api/v1/admin/settings/banners/3": banner, "GET /api/v1/admin/settings/banners": [banner] });
const b = await dp.create({ resource: "banners", variables: { texts: { ru: { title: "Скидки", badge: "" }, kk: { title: "" } }, action: "deals", actionValue: "", imageUrl: png() } });
assert.deepEqual(calls[0].body, { texts: { ru: { title: "Скидки", badge: "" } }, action: "deals", action_value: null });
assert.equal(`${calls[1].method} ${calls[1].path}`, "POST /api/v1/admin/settings/banners/3/image");
assert.equal((b.data as any).imageUrl, "http://h/b.jpg");
await dp.update({ resource: "banners", id: "3", variables: { active: false, imageUrl: null } });
assert.deepEqual(calls.at(-1)!.body, { is_active: false, image_url: null });
await dp.getList({ resource: "banners", pagination: { mode: "off" } });

const promo = { id: 9, code: "SALE10", kind: "percent", value: "10.00", max_discount: "2000.00", min_order_amount: null, mode: null, first_order_only: false,
  max_uses: null, max_uses_per_customer: 1, starts_at: null, ends_at: null, is_active: true, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" };
reset({ "GET /api/v1/admin/pricing/promo-codes": page([promo]), "POST /api/v1/admin/pricing/promo-codes": promo, "PATCH /api/v1/admin/pricing/promo-codes/9": promo });
const pl = await dp.getList({ resource: "promo_codes", filters: [{ field: "code", operator: "contains", value: "sale" }, { field: "active", operator: "eq", value: true }] });
assert.deepEqual(calls[0].query, { q: "sale", is_active: "true", page: "1", size: "10" });
assert.equal((pl.data[0] as any).value, 10); assert.equal((pl.data[0] as any).maxDiscount, 2000);
await dp.create({ resource: "promo_codes", variables: { code: " sale10 ", kind: "percent", value: 10, maxDiscount: 2000, firstOrderOnly: false, active: true } });
assert.deepEqual(calls[1].body, { code: "SALE10", kind: "percent", value: 10, max_discount: 2000, first_order_only: false, is_active: true });
await dp.update({ resource: "promo_codes", id: "9", variables: { active: false } });
assert.deepEqual(calls[2].body, { is_active: false });

const coll = { id: 4, texts: { ru: { title: "Завтрак" } }, emoji: "🍳", mode: null, sort_order: 0, is_active: true, product_ids: [12, 40] };
reset({ "GET /api/v1/admin/catalog/collections": [coll], "POST /api/v1/admin/catalog/collections": { ...coll, product_ids: [] },
  "PATCH /api/v1/admin/catalog/collections/4": coll, "PUT /api/v1/admin/catalog/collections/4/products": { ...coll, product_ids: [40, 12] } });
const c1 = await dp.create({ resource: "collections", variables: { texts: { ru: { title: "Завтрак" } }, emoji: "🍳", productIds: ["40", "12"] } });
assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), ["POST /api/v1/admin/catalog/collections", "PUT /api/v1/admin/catalog/collections/4/products"]);
assert.deepEqual(calls[1].body, { product_ids: [40, 12] });
assert.deepEqual((c1.data as any).productIds, ["40", "12"]);
reset({ ...routes });
await dp.update({ resource: "collections", id: "4", variables: { active: false } });
assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), ["PATCH /api/v1/admin/catalog/collections/4"]);
assert.equal(((await dp.getOne({ resource: "collections", id: "4" })).data as any).emoji, "🍳");

const recipe = { id: 2, texts: { ru: { title: "Салат", description: null } }, image_url: null, minutes: 15, kcal: 320, sort_order: 0, is_active: true,
  items: [{ pack_id: 10, product_id: 3, product_name: "Сыр", pack_name: "1 кг", quantity: "1.000" }] };
reset({ "POST /api/v1/admin/catalog/recipes": recipe, "PATCH /api/v1/admin/catalog/recipes/2": { ...recipe, image_url: "http://h/r.jpg" },
  "DELETE /api/v1/admin/catalog/recipes/2/image": recipe, "GET /api/v1/admin/catalog/recipes": page([recipe]) });
const rc = await dp.create({ resource: "recipes", variables: { texts: { ru: { title: "Салат" } }, minutes: 15, kcal: 320, items: [{ packId: "10", productId: "3", quantity: 1 }] } });
assert.deepEqual(calls[0].body, { texts: { ru: { title: "Салат" } }, minutes: 15, kcal: 320, items: [{ pack_id: 10, quantity: "1" }] });
assert.equal((rc.data as any).items[0].quantity, 1); assert.equal((rc.data as any).items[0].packId, "10");
await dp.update({ resource: "recipes", id: "2", variables: { imageUrl: null } });
assert.deepEqual(calls.slice(1).map((c) => `${c.method} ${c.path}`), ["PATCH /api/v1/admin/catalog/recipes/2", "DELETE /api/v1/admin/catalog/recipes/2/image"]);
await dp.getList({ resource: "recipes", filters: [{ field: "active", operator: "eq", value: true }] });

const review = { id: 5, product_id: 3, customer_id: 8, order_id: 7, author_name: "Айгерим К.", rating: 4, text: "Свежий", status: "pending",
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" };
reset({ "GET /api/v1/admin/catalog/reviews": page([review]), "PATCH /api/v1/admin/catalog/reviews/5": { ...review, status: "published" } });
await dp.getList({ resource: "reviews", filters: [{ field: "status", operator: "eq", value: "pending" }, { field: "productId", operator: "eq", value: "3" }] });
assert.deepEqual(calls[0].query, { status: "pending", product_id: "3", page: "1", size: "10" });
assert.equal(((await dp.update({ resource: "reviews", id: "5", variables: { status: "published" } })).data as any).status, "published");
assert.deepEqual(calls[1].body, { status: "published" });

const tracked = { ...order, status: "in_delivery", eta_at: "2026-10-30T11:00:00Z", eta_minutes: 12, is_express: true, express_fee: "990.00", tip_amount: "500.00",
  promo_code: "SALE10", promo_discount: "1000.00", wallet_applied: "0.00", status_history: [{ status: "new", at: "2026-10-30T10:00:00Z" }],
  courier: { id: 2, name: "Нурлан", phone: "+77000000000", vehicle: "Toyota Camry" } };
reset({ "GET /api/v1/admin/orders/7": tracked, "POST /api/v1/admin/orders/7/eta": tracked });
const t = (await dp.getOne({ resource: "orders", id: "7" })).data as any;
assert.equal(t.etaMinutes, 12); assert.equal(t.tipAmount, 500); assert.equal(t.courierVehicle, "Toyota Camry"); assert.equal(t.statusHistory.length, 1);
await dp.update({ resource: "orders", id: "7", variables: { etaMinutes: 15 } });
assert.deepEqual(calls[1].body, { eta_minutes: 15 });

reset({ "POST /api/v1/admin/delivery/zones": { id: 1, name: "Центр", localities: [], fee: "500", express_enabled: true, express_fee: "990.00", express_eta_minutes: 30 },
  "POST /api/v1/admin/delivery/couriers": { id: 2, name: "Нурлан", phone: "+77000000000", vehicle: null, is_active: true } });
const z = await dp.create({ resource: "delivery_zones", variables: { name: "Центр", fee: 500, expressEnabled: true, expressFee: 990, expressEtaMinutes: 30 } });
assert.deepEqual(calls[0].body, { name: "Центр", fee: 500, express_enabled: true, express_fee: 990, express_eta_minutes: 30 });
assert.equal((z.data as any).expressFee, 990);
await dp.create({ resource: "couriers", variables: { name: "Нурлан", phone: "+77000000000", vehicle: " " } });
assert.deepEqual(calls[1].body, { name: "Нурлан", phone: "+77000000000", vehicle: null });

reset({ "GET /api/v1/admin/catalog/products/3": { ...product, nutrition: { kcal: "350.0", protein: null, fat: null, carbs: null, fiber: null } }, "PATCH /api/v1/admin/catalog/products/3": product });
await dp.update({ resource: "products", id: "3", variables: { nutrition: { kcal: null, protein: "" } } });
assert.deepEqual(calls[1].body, { nutrition: null });
assert.equal(((await dp.getOne({ resource: "products", id: "3" })).data as any).nutrition.kcal, 350);

reset({ "GET /api/v1/admin/settings": { tip_presets: [200, 500], reviews_premoderation: null, referral_reward_amount: "1000.00" }, "PUT /api/v1/admin/settings": {} });
const sv = (await dp.getOne({ resource: "settings", id: "main" })).data as any;
assert.deepEqual(sv.tipPresets, [200, 500]); assert.equal(sv.reviewsPremoderation, null); assert.equal(sv.referralRewardAmount, 1000);
await dp.update({ resource: "settings", id: "main", variables: { tipPresets: [300], tipMax: null } });
assert.deepEqual(calls.at(-1)!.body, { tip_presets: [300], tip_max: null });

// hot deal flag reaches the condition body (checked against ConditionIn)
reset({ "POST /api/v1/admin/pricing/conditions": { ...cond, is_hot_deal: true } });
const hd = await dp.create({ resource: "conditions", variables: { name: "−20%", type: "discount", value: 20, scope: "all", enabled: true, isHotDeal: true } });
assert.equal((calls[0].body as any).is_hot_deal, true); assert.equal((hd.data as any).isHotDeal, true);

// --- error envelope → HttpError
reset({});
await assert.rejects(dp.getOne({ resource: "orders", id: "999" }), (e: any) => e.statusCode === 404 && e.message === "Не найдено");

console.log("data.check: ok");
