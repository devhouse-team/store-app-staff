// DataProvider over the Tolyq admin API (/api/v1/admin/*, contract: backend/openapi.json).
// Each Refine resource maps to an endpoint plus a pair of mappers: backend JSON → page types
// (src/types.ts: string ids, numbers for decimals) and page values → request body.
// Sorting is server-defined (no sort params in the API); unsupported filters are ignored.
import type { BaseRecord, CrudFilter, DataProvider, LogicalFilter } from "@refinedev/core";
import dayjs from "dayjs";
import type { Condition, ConditionType, Order, Product, Receipt, ReceiptDefaults, Unit } from "../types";
import { API_URL, api, type Query } from "./api";

/* eslint-disable @typescript-eslint/no-explicit-any -- backend JSON is mapped field by field below */
type J = any;
type Vars = Record<string, any>;

const sid = (v: unknown) => (v == null ? null : String(v));
const iid = (v: unknown) => (v == null || v === "" ? null : Number(v));
const num = (v: unknown) => (v == null || v === "" ? null : Number(v));
const day = (v: unknown) => (v ? dayjs(String(v)).format("YYYY-MM-DD") : undefined);
/** Picks the keys present in `v` and renames them: { uiKey: [apiKey, convert?] }. */
const rename = (v: Vars, map: Record<string, [string, ((x: any) => unknown)?]>) =>
  Object.fromEntries(Object.entries(map).filter(([k]) => k in v).map(([k, [api, f]]) => [api, f ? f(v[k]) : v[k]]));

export const UNIT: Record<string, Unit> = { pcs: "шт", kg: "кг", l: "л" };
const UNIT_API: Record<string, string> = { шт: "pcs", кг: "kg", л: "l" };

// UI condition types predate the backend enum; the mapping lives here only.
const COND_TYPE: Record<ConditionType, string> = {
  discount: "discount_percent",
  free_delivery_from: "free_delivery_from",
  preorder_allowed: "preorder_allowed",
  min_order_amount: "min_order_amount",
  min_order_volume: "min_order_quantity",
  custom_delivery_price: "delivery_fee",
};
const COND_TYPE_UI = Object.fromEntries(Object.entries(COND_TYPE).map(([k, v]) => [v, k])) as Record<string, ConditionType>;

export const MOVEMENT_REASON: Record<string, string> = {
  receipt: "Поставка", adjustment: "Корректировка", write_off: "Списание", order: "Заказ", order_cancel: "Отмена заказа", import: "Импорт",
};

export const formatAddress = (a: J) =>
  a ? [a.city, a.street, a.house && `д. ${a.house}`, a.apartment && `кв. ${a.apartment}`].filter(Boolean).join(", ") || null : null;

const pack = (k: J) => ({
  id: String(k.id), label: k.name, baseQty: num(k.qty_in_base), retailPrice: num(k.retail_price), wholesalePrice: num(k.wholesale_price),
  wholesaleMinQty: num(k.wholesale_min_qty),
  visibility: k.visibility, step: num(k.step), minQty: num(k.min_qty),
});
const packApi = (k: Vars) => ({
  name: k.label, qty_in_base: k.baseQty, retail_price: k.retailPrice ?? null, wholesale_price: k.wholesalePrice ?? null,
  wholesale_min_qty: k.wholesaleMinQty ?? null,
  visibility: k.visibility, step: k.step, min_qty: k.minQty,
});
const PRODUCT_FIELDS: Record<string, [string, ((x: any) => unknown)?]> = {
  sku: ["sku"], name: ["name"], barcode: ["barcode", (x) => x || null], brand: ["brand"], categoryId: ["category_id", iid],
  description: ["description"], baseUnit: ["base_unit", (x) => UNIT_API[x] ?? x], isWeighed: ["is_weighted"], weightStep: ["weight_step"],
  isPerishable: ["is_perishable"], shelfLifeDays: ["shelf_life_days"], preorderAllowed: ["preorder_allowed"], hidden: ["is_active", (x) => !x],
  // all-empty nutrition → null (the card hides the block)
  nutrition: ["nutrition", (x) => (x && Object.values(x).some((n) => n != null && n !== "") ? x : null)],
};

// sku_prefix: "" is a 422 on the server, so blank → null (= inherit from the parent, else ART).
const CATEGORY_FIELDS: Record<string, [string, ((x: any) => unknown)?]> = {
  name: ["name"], parentId: ["parent_id", iid], skuPrefix: ["sku_prefix", (x) => (typeof x === "string" && x.trim() ? x.trim().toUpperCase() : null)],
};

const orderItem = (i: J) => ({
  id: String(i.id), productId: sid(i.product_id), packId: sid(i.pack_id), name: i.name, packLabel: i.pack_name,
  unit: i.estimated ? "кг" : "шт", qty: num(i.quantity), actualQty: num(i.actual_weight), unitPrice: num(i.unit_price),
  lineTotal: num(i.line_total), approximate: i.estimated, preorder: i.is_preorder,
});

type Res = {
  path: string;
  toUi: (r: J) => BaseRecord;
  toApi?: (v: Vars) => Vars;
  /** UI filter field → query param (or a function returning [param, value]). */
  filters?: Record<string, string | ((value: any, op: string) => [string, unknown])>;
  unpaged?: boolean; // endpoint returns a plain array
  updateMethod?: "PATCH" | "PUT";
  create?: (v: Vars) => Promise<J>;
  update?: (id: string, v: Vars) => Promise<J>;
  getOne?: (id: string) => Promise<J>;
};

const receiptItem = (i: J) => ({
  id: String(i.id), productId: String(i.product_id), productName: i.product_name, sku: i.sku, baseUnit: UNIT[i.base_unit] ?? i.base_unit,
  packId: sid(i.pack_id), packName: i.pack_name, packQty: num(i.pack_qty), unitCost: num(i.unit_cost),
  baseQty: num(i.base_qty), lineTotal: num(i.line_total),
});
const orNull = (x: unknown) => (typeof x === "string" ? x.trim() : x) || null;

// Settings keys added for app v2 (tips, express, loyalty, reviews, upsell): same name, camelCase in the UI.
const V2_SETTINGS: Record<string, [string]> = {
  courierEtaMinutes: ["courier_eta_minutes"], dealStockLeftThreshold: ["deal_stock_left_threshold"], reviewsPremoderation: ["reviews_premoderation"],
  upsellProductIds: ["upsell_product_ids"], tipPresets: ["tip_presets"], tipMax: ["tip_max"], expressHours: ["express_hours"],
  loyaltyPointsPerAmount: ["loyalty_points_per_amount"], loyaltyEarnModes: ["loyalty_earn_modes"], loyaltyTiers: ["loyalty_tiers"],
  referralRewardAmount: ["referral_reward_amount"], referralRefereeDiscount: ["referral_referee_discount"],
};

/** texts: { ru: {...}, kk: {...} } as the forms hold it; a locale with no filled field is dropped (kk falls back to ru). */
const texts = (t: Vars | undefined) =>
  t && Object.fromEntries(Object.entries(t).filter(([, x]) => x && Object.values(x).some((s) => typeof s === "string" && s.trim())));
const bannerApi = (v: Vars) => ({
  ...rename(v, {
    background: ["background", orNull], action: ["action"], actionValue: ["action_value", orNull], mode: ["mode"], startsAt: ["starts_at"],
    endsAt: ["ends_at"], sortOrder: ["sort_order"], active: ["is_active"],
  }),
  ...("texts" in v && { texts: texts(v.texts) }),
  ...("imageUrl" in v && !v.imageUrl && { image_url: null }), // cleared; a File goes through the upload endpoint
});
const collectionApi = (v: Vars) => ({
  ...rename(v, { emoji: ["emoji", orNull], mode: ["mode"], sortOrder: ["sort_order"], active: ["is_active"] }),
  ...("texts" in v && { texts: texts(v.texts) }),
});
const syncMembers = async (c: J, v: Vars) =>
  v.productIds ? api<J>("PUT", `/admin/catalog/collections/${c.id}/products`, { body: { product_ids: v.productIds.map(Number) } }) : c;
const recipeApi = (v: Vars) => ({
  ...rename(v, { minutes: ["minutes"], kcal: ["kcal"], sortOrder: ["sort_order"], active: ["is_active"] }),
  ...("texts" in v && { texts: texts(v.texts) }),
  ...(v.items && { items: v.items.map((i: Vars) => ({ pack_id: Number(i.packId), quantity: String(i.quantity) })) }),
});
/** POST <base>/<id>/image when the form picked a File; the endpoint returns the updated record. */
const uploadImage = async (base: string, rec: J, v: Vars) => {
  if (!(v.imageUrl instanceof File)) return rec;
  const form = new FormData();
  form.append("file", v.imageUrl);
  return api<J>("POST", `${base}/${rec.id}/image`, { body: form });
};

const resources: Record<string, Res> = {
  suppliers: {
    path: "/admin/suppliers",
    toUi: (s) => ({
      id: String(s.id), name: s.name, phone: s.phone ?? "", bin: s.bin ?? "", comment: s.comment ?? "", active: s.is_active, createdAt: s.created_at,
    }),
    toApi: (v) => rename(v, { name: ["name", (x) => x?.trim()], phone: ["phone", orNull], bin: ["bin", orNull], comment: ["comment", orNull], active: ["is_active"] }),
    filters: { name: "q", active: "is_active" },
  },
  receipts: {
    path: "/admin/receipts",
    toUi: (r): Receipt => ({
      id: String(r.id), supplierId: String(r.supplier_id), supplierName: r.supplier_name, docNumber: r.doc_number, docDate: r.doc_date,
      status: r.status, staffId: sid(r.staff_id), comment: r.comment, postedAt: r.posted_at, createdAt: r.created_at,
      total: num(r.total) ?? 0, items: (r.items ?? []).map(receiptItem),
    }),
    toApi: (v) => rename(v, { supplierId: ["supplier_id", iid], docNumber: ["doc_number", orNull], docDate: ["doc_date", day], comment: ["comment", orNull] }),
    filters: { supplierId: "supplier_id", status: "status", docDate: (v, op) => [op.startsWith("g") ? "date_from" : "date_to", day(v)] },
  },
  categories: {
    path: "/admin/catalog/categories",
    unpaged: true,
    toUi: (c) => ({ id: String(c.id), name: c.name, parentId: sid(c.parent_id), skuPrefix: c.sku_prefix ?? null, imageUrl: c.image_url ?? null, imageError: c.imageError }),
    toApi: (v) => rename(v, CATEGORY_FIELDS), // never image_url (contract)
    // No GET /categories/{id} in the API: read the row from the list.
    getOne: async (id) => (await api<J[]>("GET", "/admin/catalog/categories")).find((c) => String(c.id) === id) ?? null,
    create: async (v) => {
      const c = await api<J>("POST", "/admin/catalog/categories", { body: rename(v, CATEGORY_FIELDS) });
      // The category already exists: an upload failure must not fail the create (retrying would duplicate it).
      try {
        return await syncCategoryImage(c, v);
      } catch (e) {
        return { ...c, imageError: (e as { message?: string }).message ?? "Ошибка загрузки" };
      }
    },
    update: async (id, v) => {
      const c = await api<J>("PATCH", `/admin/catalog/categories/${id}`, { body: rename(v, CATEGORY_FIELDS) });
      return syncCategoryImage(c, v);
    },
  },
  products: {
    path: "/admin/catalog/products",
    toUi: (p) => ({
      id: String(p.id), sku: p.sku, barcode: p.barcode ?? "", name: p.name, brand: p.brand, categoryId: sid(p.category_id) ?? "",
      imageUrl: p.images?.[0]?.thumb ?? p.images?.[0]?.detail ?? null,
      images: (p.images ?? []).map((i: J) => ({ key: i.key, url: i.thumb ?? i.detail })),
      description: p.description, baseUnit: UNIT[p.base_unit] ?? p.base_unit, isWeighed: p.is_weighted, weightStep: num(p.weight_step),
      isPerishable: p.is_perishable, shelfLifeDays: p.shelf_life_days, preorderAllowed: p.preorder_allowed, hidden: !p.is_active,
      packs: (p.packs ?? []).filter((k: J) => k.is_active !== false).map(pack),
      nutrition: p.nutrition ? Object.fromEntries(Object.entries(p.nutrition).map(([k, x]) => [k, num(x)])) : null,
    }),
    filters: {
      name: "q", sku: "q", barcode: "q",
      categoryId: (v) => ["category_id", Array.isArray(v) ? v[0] : v],
      hidden: (v) => ["is_active", !v],
    },
    create: async (v) => {
      const p = await api<J>("POST", "/admin/catalog/products", { body: { ...rename(v, PRODUCT_FIELDS), packs: (v.packs ?? []).map(packApi) } });
      // The product already exists: an upload failure must not fail the create (retrying would duplicate it).
      try {
        return await syncImages(p, v);
      } catch (e) {
        return { ...p, imageError: (e as { message?: string }).message ?? "Ошибка загрузки" };
      }
    },
    update: async (id, v) => {
      const path = `/admin/catalog/products/${id}`;
      const before = await api<J>("GET", path);
      const fields = rename(v, PRODUCT_FIELDS);
      if (Object.keys(fields).length) await api("PATCH", path, { body: fields });
      if (v.packs) {
        const keep = new Set(v.packs.map((k: Vars) => k.id).filter(Boolean));
        for (const k of before.packs as J[]) if (!keep.has(String(k.id))) await api("DELETE", `/admin/catalog/packs/${k.id}`);
        for (const k of v.packs as Vars[])
          if (k.id) await api("PATCH", `/admin/catalog/packs/${k.id}`, { body: packApi(k) });
          else await api("POST", `${path}/packs`, { body: packApi(k) });
      }
      return syncImages(await api<J>("GET", path), v);
    },
  },
  stock: {
    path: "/admin/stock",
    toUi: (s) => ({
      id: String(s.product_id), productId: String(s.product_id), productName: s.name, sku: s.sku, unit: UNIT[s.base_unit] ?? s.base_unit,
      quantity: num(s.quantity), reserved: num(s.reserved), lowThreshold: num(s.low_threshold),
    }),
    filters: { productName: "q", low: "low_only" },
    // { lowThreshold } → threshold; { delta, reason, comment } → adjustment with a movement record.
    update: (id, v) =>
      "lowThreshold" in v
        ? api("PUT", `/admin/stock/${id}/threshold`, { body: { low_threshold: v.lowThreshold } })
        : api("POST", `/admin/stock/${id}/adjust`, { body: { delta: v.delta, reason: v.reason, comment: v.comment } }),
  },
  stock_movements: {
    path: "/admin/stock/movements",
    toUi: (m) => ({
      id: String(m.id), productId: String(m.product_id), delta: num(m.delta), orderId: sid(m.order_id), receiptId: sid(m.receipt_id),
      staffId: sid(m.staff_id), createdAt: m.created_at,
      // receipt movements carry «Приёмка #id» as the comment; the page renders that as a link instead
      reason: m.receipt_id ? (MOVEMENT_REASON[m.reason] ?? m.reason) : [MOVEMENT_REASON[m.reason] ?? m.reason, m.comment].filter(Boolean).join(": "),
    }),
    filters: { productId: "product_id", orderId: "order_id" },
  },
  orders: {
    path: "/admin/orders",
    toUi: (o): Order => ({
      id: String(o.id), number: o.number, customerId: sid(o.customer?.id) ?? "", customerName: o.contact_name ?? o.customer?.name ?? "—",
      customerPhone: o.contact_phone ?? o.customer?.phone ?? "", mode: o.mode, status: o.status, createdAt: o.created_at,
      items: (o.items ?? []).map(orderItem), subtotal: num(o.subtotal) ?? 0, discount: num(o.discount_total) ?? 0,
      deliveryFee: num(o.delivery_fee) ?? 0, total: num(o.total) ?? 0, approximate: o.is_estimated, paymentMethod: o.payment_method,
      paymentStatus: o.payment_status, fulfilment: o.delivery_type, address: formatAddress(o.delivery_address),
      slot: o.delivery_date ? dayjs(o.delivery_date).format("DD.MM.YYYY") : null, courierId: sid(o.courier?.id ?? o.courier_id),
      paymentId: sid(o.payment_id), expectedDate: o.expected_date, cancelReason: o.cancel_reason ?? null, comment: o.comment ?? null,
      invoiceId: sid(o.invoice?.id), invoiceNumber: o.invoice?.number ?? null, invoiceUrl: o.invoice?.url ?? null,
      etaAt: o.eta_at ?? null, etaMinutes: o.eta_minutes ?? null, isExpress: !!o.is_express, expressFee: num(o.express_fee) ?? 0,
      tipAmount: num(o.tip_amount) ?? 0, promoCode: o.promo_code ?? null, promoDiscount: num(o.promo_discount) ?? 0,
      walletApplied: num(o.wallet_applied) ?? 0, courierVehicle: o.courier?.vehicle ?? null,
      statusHistory: (o.status_history ?? []).map((e: J) => ({ status: e.status, at: e.at })),
    }),
    filters: {
      status: (v) => ["status", Array.isArray(v) ? v[0] : v],
      createdAt: (v, op) => [op.startsWith("g") ? "date_from" : "date_to", day(v)],
      mode: "mode", paymentStatus: "payment_status", paymentMethod: "payment_method", isNewCustomer: "new_customer", customerId: "customer_id",
    },
    // Staff edits are separate actions on the backend; the server recalculates totals.
    update: async (id, v) => {
      const path = `/admin/orders/${id}`;
      let out: J = null;
      if (v.items) out = await api("PATCH", `${path}/items`, { body: { items: v.items } });
      if ("expectedDate" in v && v.expectedDate) out = await api("POST", `${path}/expected-date`, { body: { expected_date: v.expectedDate } });
      if ("courierId" in v) out = await api("POST", `${path}/courier`, { body: { courier_id: iid(v.courierId) } });
      // exactly one of eta_minutes / eta_at; the server pushes the new ETA to the customer
      if (v.etaMinutes != null) out = await api("POST", `${path}/eta`, { body: { eta_minutes: v.etaMinutes } });
      else if (v.etaAt) out = await api("POST", `${path}/eta`, { body: { eta_at: v.etaAt } });
      if (v.status) out = await api("POST", `${path}/status`, { body: { status: v.status, reason: v.cancelReason ?? null } });
      if (v.paymentStatus) {
        const paymentId = v.paymentId ?? (await api<J>("GET", path)).payment_id;
        if (!paymentId) throw { message: "У заказа нет платежа", statusCode: 409 };
        await api("POST", `/admin/payments/${paymentId}/${v.paymentStatus === "refunded" ? "refund" : "confirm"}`, { body: {} });
        out = null; // payment endpoints return the payment, not the order
      }
      return out ?? api("GET", path);
    },
  },
  invoices: {
    path: "/admin/invoices",
    toUi: (i) => ({
      id: String(i.id), number: i.number, orderId: String(i.order_id), total: num(i.total), vat: num(i.vat_amount),
      vatRate: num(i.vat_rate), createdAt: i.issued_at, url: i.url ?? null,
    }),
    filters: { orderId: "order_id" },
    create: (v) => api("POST", `/admin/invoices/orders/${v.orderId}`),
  },
  customers: {
    path: "/admin/customers",
    toUi: (c) => ({
      id: String(c.id), name: c.name, phone: c.phone ?? "", email: c.email, mode: c.mode,
      wholesaleStatus: c.wholesale_request?.status ?? (c.wholesale_approved ? "approved" : null),
      orgName: c.wholesale_request?.org_name ?? null, bin: c.wholesale_request?.bin ?? null, ordersCount: c.orders_count ?? 0,
      isNew: !!c.is_new, blocked: !c.is_active, createdAt: c.created_at,
    }),
    filters: { name: "search", phone: "search", mode: "mode", isNew: "is_new", blocked: (v) => ["is_active", !v] },
    update: (id, v) => api("POST", `/admin/customers/${id}/${v.blocked ? "block" : "unblock"}`),
  },
  wholesale_requests: {
    path: "/admin/customers/wholesale-requests",
    toUi: (r) => ({
      id: String(r.id), customerId: String(r.customer_id), orgName: r.org_name, bin: r.bin, address: r.address ?? null,
      contactPerson: r.contact_name ?? null, phone: r.contact_phone ?? null, status: r.status,
      documents: (r.documents ?? []).map((d: J) => ({ id: String(d.id), name: d.file_name, sizeBytes: d.size, url: d.url })),
      commentToCustomer: r.admin_comment ?? null, internalNote: r.internal_note ?? null, submittedAt: r.created_at, reviewedAt: r.reviewed_at,
    }),
    filters: { status: (v) => ["status", Array.isArray(v) ? v[0] : v], customerId: "customer_id", orgName: "search" },
    toApi: (v) => rename(v, { status: ["status"], commentToCustomer: ["admin_comment"], internalNote: ["internal_note"] }),
  },
  conditions: {
    path: "/admin/pricing/conditions",
    toUi: (c): Condition => {
      const t = c.targets?.[0];
      return {
        id: String(c.id), name: c.name, type: COND_TYPE_UI[c.type] ?? c.type, value: num(c.value),
        target: t?.target_type ?? "all", targetId: sid(t?.category_id ?? t?.product_id), scope: c.scope, scopeMode: c.mode,
        scopeCustomerId: sid(c.customer_id), startsAt: c.starts_at, endsAt: c.ends_at, enabled: c.is_active,
        priority: c.priority, targets: c.targets, isHotDeal: !!c.is_hot_deal,
      };
    },
    toApi: (v) => {
      // UI edits only targets[0]; keep the stored list unless that first target changed
      const t = v.targets?.[0];
      const same = t && (t.target_type ?? "all") === (v.target ?? "all") && sid(t.category_id ?? t.product_id) === (v.targetId ?? null);
      return {
        name: v.name, type: COND_TYPE[v.type as ConditionType] ?? v.type, scope: v.scope, mode: v.scope === "mode" ? v.scopeMode : null,
        customer_id: v.scope === "customer" ? iid(v.scopeCustomerId) : null, value: v.value ?? null, priority: v.priority ?? 0,
        is_active: !!v.enabled, is_hot_deal: !!v.isHotDeal, starts_at: v.startsAt ?? null, ends_at: v.endsAt ?? null,
        targets: same
          ? v.targets.map((x: J) => ({ target_type: x.target_type, category_id: x.category_id, product_id: x.product_id }))
          : v.target && v.target !== "all" && v.targetId
            ? [{ target_type: v.target, [v.target === "category" ? "category_id" : "product_id"]: iid(v.targetId) }]
            : [{ target_type: "all" }],
      };
    },
    filters: {
      type: (v) => ["type", COND_TYPE[v as ConditionType] ?? v], scope: "scope", scopeCustomerId: "customer_id",
      enabled: (v) => ["is_active", String(v)],
    },
    updateMethod: "PUT",
  },
  delivery_zones: {
    path: "/admin/delivery/zones",
    toUi: (z) => ({
      id: String(z.id), name: z.name, localities: z.localities ?? [], fee: num(z.fee) ?? 0, freeFrom: num(z.free_from),
      minOrder: num(z.min_order_amount), active: z.is_active ?? true,
      expressEnabled: !!z.express_enabled, expressFee: num(z.express_fee), expressEtaMinutes: z.express_eta_minutes ?? null,
    }),
    toApi: (v) => rename(v, {
      name: ["name"], localities: ["localities"], fee: ["fee"], freeFrom: ["free_from"], minOrder: ["min_order_amount"], active: ["is_active"],
      expressEnabled: ["express_enabled"], expressFee: ["express_fee"], expressEtaMinutes: ["express_eta_minutes"],
    }),
  },
  delivery_slots: {
    path: "/admin/delivery/slots",
    toUi: (s) => ({
      id: String(s.id), weekday: s.weekday, from: String(s.start_time).slice(0, 5), to: String(s.end_time).slice(0, 5),
      limit: s.capacity ?? null, active: s.is_active ?? true,
    }),
    toApi: (v) => rename(v, { weekday: ["weekday"], from: ["start_time"], to: ["end_time"], limit: ["capacity"], active: ["is_active"] }),
  },
  couriers: {
    path: "/admin/delivery/couriers",
    toUi: (c) => ({ id: String(c.id), name: c.name, phone: c.phone, vehicle: c.vehicle ?? null, active: c.is_active ?? true }),
    toApi: (v) => rename(v, { name: ["name"], phone: ["phone"], vehicle: ["vehicle", orNull], active: ["is_active"] }),
    filters: { active: "is_active" },
  },
  banners: {
    path: "/admin/settings/banners",
    unpaged: true,
    toUi: (b) => ({
      id: String(b.id), texts: b.texts ?? {}, imageUrl: b.image_url ?? null, background: b.background ?? null, action: b.action,
      actionValue: b.action_value ?? null, mode: b.mode ?? null, startsAt: b.starts_at ?? null, endsAt: b.ends_at ?? null,
      sortOrder: b.sort_order ?? 0, active: b.is_active, imageError: b.imageError,
    }),
    getOne: (id) => api<J>("GET", `/admin/settings/banners/${id}`),
    create: async (v) => uploadImage("/admin/settings/banners", await api<J>("POST", "/admin/settings/banners", { body: bannerApi(v) }), v),
    update: async (id, v) => uploadImage("/admin/settings/banners", await api<J>("PATCH", `/admin/settings/banners/${id}`, { body: bannerApi(v) }), v),
  },
  promo_codes: {
    path: "/admin/pricing/promo-codes",
    toUi: (p) => ({
      id: String(p.id), code: p.code, kind: p.kind, value: num(p.value), maxDiscount: num(p.max_discount), minOrderAmount: num(p.min_order_amount),
      mode: p.mode ?? null, firstOrderOnly: p.first_order_only, maxUses: p.max_uses ?? null, maxUsesPerCustomer: p.max_uses_per_customer,
      startsAt: p.starts_at ?? null, endsAt: p.ends_at ?? null, active: p.is_active, createdAt: p.created_at,
    }),
    toApi: (v) => rename(v, {
      code: ["code", (x) => x?.trim().toUpperCase()], kind: ["kind"], value: ["value"], maxDiscount: ["max_discount"], minOrderAmount: ["min_order_amount"],
      mode: ["mode"], firstOrderOnly: ["first_order_only"], maxUses: ["max_uses"], maxUsesPerCustomer: ["max_uses_per_customer"],
      startsAt: ["starts_at"], endsAt: ["ends_at"], active: ["is_active"],
    }),
    filters: { code: "q", active: "is_active" },
  },
  collections: {
    path: "/admin/catalog/collections",
    unpaged: true,
    toUi: (c) => ({
      id: String(c.id), texts: c.texts ?? {}, emoji: c.emoji ?? null, mode: c.mode ?? null, sortOrder: c.sort_order ?? 0, active: c.is_active,
      productIds: (c.product_ids ?? []).map(String),
    }),
    // No GET /collections/{id}: read the row from the list.
    getOne: async (id) => (await api<J[]>("GET", "/admin/catalog/collections")).find((c) => String(c.id) === id) ?? null,
    // Fields and membership are separate endpoints; productIds (ordered) replaces the whole list.
    create: async (v) => syncMembers(await api<J>("POST", "/admin/catalog/collections", { body: collectionApi(v) }), v),
    update: async (id, v) => {
      const body = collectionApi(v);
      const c = Object.keys(body).length ? await api<J>("PATCH", `/admin/catalog/collections/${id}`, { body }) : { id };
      return syncMembers(c, v);
    },
  },
  recipes: {
    path: "/admin/catalog/recipes",
    toUi: (r) => ({
      id: String(r.id), texts: r.texts ?? {}, imageUrl: r.image_url ?? null, minutes: r.minutes, kcal: r.kcal, sortOrder: r.sort_order ?? 0,
      active: r.is_active, imageError: r.imageError,
      items: (r.items ?? []).map((i: J) => ({
        packId: String(i.pack_id), productId: String(i.product_id), productName: i.product_name, packName: i.pack_name, quantity: num(i.quantity),
      })),
    }),
    filters: { active: "is_active" },
    create: async (v) => {
      const r = await api<J>("POST", "/admin/catalog/recipes", { body: recipeApi(v) });
      try {
        return await uploadImage("/admin/catalog/recipes", r, v); // the recipe exists: an upload error must not fail the create
      } catch (e) {
        return { ...r, imageError: (e as { message?: string }).message ?? "Ошибка загрузки" };
      }
    },
    update: async (id, v) => {
      let r = await api<J>("PATCH", `/admin/catalog/recipes/${id}`, { body: recipeApi(v) });
      if ("imageUrl" in v && !v.imageUrl && r.image_url) r = await api<J>("DELETE", `/admin/catalog/recipes/${id}/image`);
      return uploadImage("/admin/catalog/recipes", r, v);
    },
  },
  reviews: {
    path: "/admin/catalog/reviews",
    toUi: (r) => ({
      id: String(r.id), productId: String(r.product_id), customerId: String(r.customer_id), orderId: sid(r.order_id), authorName: r.author_name,
      rating: r.rating, text: r.text ?? null, status: r.status, createdAt: r.created_at,
    }),
    toApi: (v) => rename(v, { status: ["status"] }),
    filters: { status: (v) => ["status", Array.isArray(v) ? v[0] : v], productId: "product_id" },
  },
  audit_log: {
    path: "/admin/audit",
    toUi: (a) => ({
      id: String(a.id), staff: a.staff_name ?? "—", staffId: sid(a.staff_id), resource: a.entity, recordId: a.entity_id,
      action: a.action, before: a.before, after: a.after, createdAt: a.created_at,
    }),
    filters: {
      resource: "entity", staffId: "staff_id", action: "action",
      createdAt: (v, op) => [op.startsWith("g") ? "date_from" : "date_to", v],
    },
  },
  imports: {
    path: "/admin/import/jobs",
    toUi: (j) => ({
      id: String(j.id), fileName: j.file_name, dryRun: j.dry_run, status: j.status, rows: j.total_rows, okRows: j.ok_rows,
      errorRows: j.error_rows, summary: j.summary ?? {}, createdAt: j.created_at,
      errors: (j.errors ?? []).map((e: J) => ({ row: e.row_number, level: e.level, message: e.message })),
    }),
  },
  settings: {
    path: "/admin/settings",
    toUi: (s) => ({
      id: "main", legalName: s.shop_requisites?.name ?? null, bin: s.shop_requisites?.bin ?? null,
      legalAddress: s.shop_requisites?.address ?? null, bank: s.shop_requisites?.bank ?? null, iban: s.shop_requisites?.iik ?? null,
      bik: s.shop_requisites?.bik ?? null, kbe: s.shop_requisites?.kbe ?? null, vatRate: num(s.vat_rate),
      transferRecipient: s.transfer_requisites?.recipient ?? null, kaspiPhone: s.transfer_requisites?.kaspi_phone ?? null,
      card: s.transfer_requisites?.card ?? null, pickupAddress: s.pickup_address ?? null, pickupHours: s.pickup_hours ?? null,
      supportPhone: s.support_phone ?? null, supportEmail: s.support_email ?? null, supportTelegram: s.support_telegram ?? null,
      slotDaysAhead: s.slot_days_ahead ?? null, quickDays: s.delivery_quick_days ?? [],
      ...Object.fromEntries(Object.entries(V2_SETTINGS).map(([ui, [key]]) => [ui, s[key] ?? null])),
      referralRewardAmount: num(s.referral_reward_amount), referralRefereeDiscount: num(s.referral_referee_discount),
    }),
    getOne: () => api("GET", "/admin/settings"),
    // PUT is partial by top-level key, but a nested object replaces the stored one → merge with the current value.
    update: async (_id, v) => {
      const cur = await api<J>("GET", "/admin/settings");
      const req = rename(v, { legalName: ["name"], bin: ["bin"], legalAddress: ["address"], bank: ["bank"], iban: ["iik"], bik: ["bik"], kbe: ["kbe"] });
      const tr = rename(v, { transferRecipient: ["recipient"], kaspiPhone: ["kaspi_phone"], card: ["card"] });
      const empty = (x: unknown) => (x === "" ? null : x);
      const body: Vars = rename(v, {
        vatRate: ["vat_rate"], pickupAddress: ["pickup_address", empty], pickupHours: ["pickup_hours", empty],
        supportPhone: ["support_phone", empty], supportEmail: ["support_email", empty], supportTelegram: ["support_telegram", empty],
        slotDaysAhead: ["slot_days_ahead"],
        ...V2_SETTINGS,
        // empty list → null = server default [1, 2, 7]
        quickDays: ["delivery_quick_days", (a?: number[]) => (a?.length ? [...a].sort((x, y) => x - y) : null)],
      });
      if (Object.keys(req).length) body.shop_requisites = { ...cur.shop_requisites, ...req };
      if (Object.keys(tr).length) body.transfer_requisites = { ...cur.transfer_requisites, ...tr };
      return api("PUT", "/admin/settings", { body });
    },
  },
};

// Receipt line actions: each returns the whole receipt (server-computed totals) → callers replace state with it.
const toReceipt = (r: J) => resources.receipts.toUi(r) as Receipt;
const dec = (x: unknown) => String(x); // decimals go to the API as strings
const rpath = (id: string) => `/admin/receipts/${id}`;
type Line = { packId: string; packQty: number; unitCost: number };
export const receiptApi = {
  get: (id: string) => api<J>("GET", rpath(id)).then(toReceipt),
  // unit_cost is optional: a scanned line is created at once and priced later
  addItem: (id: string, v: Omit<Line, "unitCost"> & { productId: string; unitCost?: number }) =>
    api<J>("POST", `${rpath(id)}/items`, {
      body: {
        product_id: Number(v.productId), pack_id: Number(v.packId), pack_qty: dec(v.packQty),
        ...(v.unitCost != null && { unit_cost: dec(v.unitCost) }),
      },
    }).then(toReceipt),
  updateItem: (id: string, itemId: string, v: Partial<Line>, keepalive = false) =>
    api<J>("PATCH", `${rpath(id)}/items/${itemId}`, {
      keepalive, body: rename(v, { packId: ["pack_id", iid], packQty: ["pack_qty", dec], unitCost: ["unit_cost", dec] }),
    }).then(toReceipt),
  removeItem: (id: string, itemId: string) => api<J>("DELETE", `${rpath(id)}/items/${itemId}`).then(toReceipt),
  post: (id: string) => api<J>("POST", `${rpath(id)}/post`).then(toReceipt),
  defaults: async (productId: string, supplierId: string): Promise<ReceiptDefaults> => {
    const d = await api<J>("GET", "/admin/receipts/defaults", { query: { product_id: productId, supplier_id: supplierId } });
    return { packId: sid(d.pack_id), lastCost: d.last_cost ? { packId: sid(d.last_cost.pack_id), unitCost: Number(d.last_cost.unit_cost) } : null };
  },
  byBarcode: (code: string) =>
    api<J>("GET", `/admin/catalog/products/by-barcode/${encodeURIComponent(code.trim())}`).then((p) => resources.products.toUi(p) as Product),
};

/** v.images: kept photos ({key}) and new Files, in the wanted order (first = cover).
 *  Deletes the dropped ones, uploads the Files (the server appends), then sets the order if it differs. */
// ponytail: a failed upload mid-list leaves the earlier ones saved and the retry re-uploads them.
const syncImages = async (p: J, v: Vars) => {
  if (!v.images) return p;
  const path = `/admin/catalog/products/${p.id}/images`;
  const keep = new Set(v.images.filter((i: unknown) => !(i instanceof File)).map((i: J) => i.key));
  for (const i of p.images ?? []) if (!keep.has(i.key)) p = await api<J>("DELETE", path, { query: { key: i.key } });
  const keys: string[] = [];
  for (const i of v.images)
    if (i instanceof File) {
      const form = new FormData();
      form.append("file", i);
      p = await api<J>("POST", path, { body: form });
      keys.push(p.images.at(-1).key);
    } else keys.push(i.key);
  if (keys.join("\n") !== (p.images ?? []).map((i: J) => i.key).join("\n"))
    p = await api<J>("PUT", `${path}/order`, { body: { keys } }); // 409 «Порядок фото устарел…» if someone else changed them
  return p;
};

/** Category has one photo slot: a picked File replaces it (server deletes the old one), null clears it. */
const syncCategoryImage = async (c: J, v: Vars) => {
  const path = `/admin/catalog/categories/${c.id}/image`;
  if (v.imageUrl instanceof File) {
    const form = new FormData();
    form.append("file", v.imageUrl);
    return api<J>("POST", path, { body: form });
  }
  if ("imageUrl" in v && !v.imageUrl && c.image_url) return api<J>("DELETE", path);
  return c;
};

const res = (name: string) => {
  const r = resources[name];
  if (!r) throw new Error(`Unknown resource: ${name}`);
  return r;
};

const toQuery = (r: Res, filters: CrudFilter[] = []): Query => {
  const q: Query = {};
  const add = (f: LogicalFilter) => {
    const { field, operator, value } = f;
    if (value == null || value === "" || (Array.isArray(value) && !value.length) || operator === "ne" || operator === "nin") return;
    const m = r.filters?.[field];
    if (!m) return;
    const [k, v] = typeof m === "string" ? [m, Array.isArray(value) ? value[0] : value] : m(value, operator);
    if (v != null && v !== "") q[k] = v as string;
  };
  for (const f of filters) {
    // "or" groups are search boxes over several fields → the backend's single search param.
    if (f.operator === "or" || f.operator === "and") f.value.forEach((x) => "field" in x && add(x));
    else add(f as LogicalFilter);
  }
  return q;
};

const PAGE_MAX = 100; // backend MAX_PAGE_SIZE

export const dataProvider: DataProvider = {
  getApiUrl: () => API_URL,
  getList: async ({ resource, pagination, filters }) => {
    const r = res(resource);
    const query = toQuery(r, filters);
    if (r.unpaged) {
      const rows = await api<J[]>("GET", r.path, { query });
      return { data: rows.map(r.toUi) as never[], total: rows.length };
    }
    const { currentPage = 1, pageSize = 10, mode = "server" } = pagination ?? {};
    if (mode !== "off") {
      const p = await api<J>("GET", r.path, { query: { ...query, page: currentPage, size: Math.min(pageSize, PAGE_MAX) } });
      return { data: p.items.map(r.toUi) as never[], total: p.total };
    }
    // ponytail: "all rows" = sequential 100-row pages; fine for this shop's catalogue size.
    const items: J[] = [];
    for (let page = 1; ; page++) {
      const p = await api<J>("GET", r.path, { query: { ...query, page, size: PAGE_MAX } });
      items.push(...p.items);
      if (items.length >= p.total || !p.items.length) break;
    }
    return { data: items.map(r.toUi) as never[], total: items.length };
  },
  getMany: async ({ resource, ids }) => {
    const r = res(resource);
    return { data: (await Promise.all(ids.map((id) => (r.getOne?.(String(id)) ?? api<J>("GET", `${r.path}/${id}`))))).map(r.toUi) as never[] };
  },
  getOne: async ({ resource, id }) => {
    const r = res(resource);
    const rec = await (r.getOne?.(String(id)) ?? api<J>("GET", `${r.path}/${id}`));
    if (!rec) throw { message: "Запись не найдена", statusCode: 404 };
    return { data: r.toUi(rec) as never };
  },
  create: async ({ resource, variables }) => {
    const r = res(resource);
    const v = variables as Vars;
    return { data: r.toUi(await (r.create?.(v) ?? api<J>("POST", r.path, { body: r.toApi ? r.toApi(v) : v }))) as never };
  },
  update: async ({ resource, id, variables }) => {
    const r = res(resource);
    let v = variables as Vars;
    if (r.update) return { data: r.toUi(await r.update(String(id), v)) as never };
    if (r.updateMethod === "PUT") v = { ...r.toUi(await api<J>("GET", `${r.path}/${id}`)), ...v }; // PUT needs the full body
    return { data: r.toUi(await api<J>(r.updateMethod ?? "PATCH", `${r.path}/${id}`, { body: r.toApi ? r.toApi(v) : v })) as never };
  },
  updateMany: async ({ resource, ids, variables }) => {
    const v = variables as Vars;
    if (resource === "products") {
      const action = "categoryId" in v ? "set_category" : v.hidden ? "hide" : "show";
      await api("POST", "/admin/catalog/products/bulk", { body: { ids: ids.map(Number), action, category_id: iid(v.categoryId) } });
      return { data: ids.map((id) => ({ id })) as never[] };
    }
    const out = await Promise.all(ids.map((id) => dataProvider.update({ resource, id, variables })));
    return { data: out.map((x) => x.data) as never[] };
  },
  deleteOne: async ({ resource, id }) => {
    await api("DELETE", `${res(resource).path}/${id}`);
    return { data: { id } as never };
  },
  // One-off actions: preview, analytics, picking list, import upload, invoice regenerate…
  // `url` is relative to /api/v1 (e.g. "/admin/pricing/preview").
  custom: async ({ url, method, payload, query }) => ({
    data: (await api(method.toUpperCase(), url, { query: query as Query, body: payload })) as never,
  }),
};
