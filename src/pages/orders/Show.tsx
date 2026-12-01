import { DeleteOutlined, FilePdfOutlined, PrinterOutlined, SwapOutlined } from "@ant-design/icons";
import { Show, useSelect } from "@refinedev/antd";
import { useCreate, useCustom, useList, useNotification, useOne, useShow, useUpdate, useWarnAboutChange } from "@refinedev/core";
import {
  Alert, Button, Card, Checkbox, Col, DatePicker, Descriptions, Input, InputNumber, Modal, Popconfirm, Row, Select, Space,
  Spin, Table, Tag, Timeline, Tooltip, Typography,
} from "antd";
import dayjs from "dayjs";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { MODE, ORDER_NEXT, ORDER_STATUS, PAYMENT_METHOD, PAYMENT_STATUS, date, dateTime, qty, tenge } from "../../lib/format";
import { formatAddress } from "../../providers/data";
import type { Invoice, Order, OrderItem, OrderStatus, Product, Settings } from "../../types";
import { useOpenInvoice } from "../invoices";
import { PrintModal } from "./PrintModal";

const EDITABLE: OrderStatus[] = ["new", "preorder", "confirmed", "assembling"];
const INVOICE_READY: OrderStatus[] = ["in_delivery", "ready_for_pickup", "completed"];
const NOTIFY = "Клиент получит уведомление об изменении";
// Spec §4: staff may set the ETA only in these statuses (else 409).
const ETA_STATUSES: OrderStatus[] = ["confirmed", "assembling", "in_delivery"];

const STATUS_ACTION: Partial<Record<OrderStatus, string>> = {
  confirmed: "Подтвердить",
  preorder: "В предзаказ",
  assembling: "Начать сборку",
  in_delivery: "Передать в доставку",
  ready_for_pickup: "Готов к выдаче",
  completed: "Завершить заказ",
};

export const OrderShow = () => {
  const { result: order, query } = useShow<Order>();
  const { mutateAsync } = useUpdate<Order>();
  const [isPending, setPending] = useState(false); // ponytail: local flag, mutation result types lack isPending here
  const { mutateAsync: create } = useCreate<Invoice>();
  const { open } = useNotification();
  const { setWarnWhen } = useWarnAboutChange();

  const [draft, setDraft] = useState<OrderItem[] | null>(null);
  const [expectedDate, setExpectedDate] = useState<string | null>(null);
  const [nextStatus, setNextStatus] = useState<OrderStatus>();
  const [cancelReason, setCancelReason] = useState("");
  const [replacing, setReplacing] = useState<OrderItem | null>(null);
  const [replaceWith, setReplaceWith] = useState<string>();
  const [print, setPrint] = useState(false);
  const [eta, setEta] = useState<number | null>(null);
  const { openPdf, busy: invoiceBusy } = useOpenInvoice();

  useEffect(() => setWarnWhen(!!draft), [draft, setWarnWhen]);
  useEffect(() => setExpectedDate(order?.expectedDate ?? null), [order?.expectedDate]);

  const { result: products } = useList<Product>({ resource: "products", pagination: { mode: "off" } });
  const { result: settings } = useOne<Settings>({ resource: "settings", id: "main" });
  const { selectProps: courierSelect } = useSelect({
    resource: "couriers",
    optionLabel: "name",
    filters: [{ field: "active", operator: "eq", value: true }],
    pagination: { mode: "off" },
  });

  const packOptions = useMemo(
    () =>
      (products?.data ?? []).flatMap((p) =>
        p.packs
          .filter((k) => k.visibility === "both" || k.visibility === order?.mode)
          .map((k) => ({ p, k, price: order?.mode === "wholesale" ? k.wholesalePrice : k.retailPrice }))
          .filter((x) => x.price != null)
          .map(({ p, k, price }) => ({ value: `${p.id}|${k.id}`, label: `${p.name} · ${k.label} — ${tenge(price)}` })),
      ),
    [products, order?.mode],
  );

  if (query.isLoading) return <Show isLoading />;
  if (!order) return <Show title="Заказ"><Alert type="error" message="Заказ не найден" /></Show>;

  const items = draft ?? order.items;
  const editable = EDITABLE.includes(order.status);
  // Prices and totals come only from the server; edited lines show "—" until saved.
  const changed = (i: OrderItem) => {
    const o = order.items.find((x) => x.id === i.id);
    return !o || o.packId !== i.packId || o.qty !== i.qty || o.actualQty !== i.actualQty;
  };
  const anyPreorder = items.some((i) => i.preorder);
  const next = ORDER_NEXT[order.status].filter(
    (s) => !(s === "in_delivery" && order.fulfilment === "pickup") && !(s === "ready_for_pickup" && order.fulfilment === "delivery"),
  );

  const save = (values: Partial<Order>, message = NOTIFY) => {
    setPending(true);
    return mutateAsync({ resource: "orders", id: order.id, values, successNotification: false })
      .then(() => open?.({ type: "success", message: "Сохранено", description: message }))
      .finally(() => setPending(false));
  };

  const patchItem = (id: string, p: Partial<OrderItem>) => setDraft(items.map((i) => (i.id === id ? { ...i, ...p } : i)));

  const saveItems = async () => {
    if (anyPreorder && !expectedDate) {
      open?.({ type: "error", message: "Укажите ожидаемую дату для предзаказа" });
      return;
    }
    // ItemsEditIn: only changed lines; dropped lines are sent with remove: true.
    const edits = order.items.flatMap((o) => {
      const d = items.find((x) => x.id === o.id);
      if (!d) return [{ id: Number(o.id), remove: true }];
      const e: Record<string, number | null> = {};
      if (d.packId !== o.packId) e.pack_id = Number(d.packId);
      if (d.qty !== o.qty) e.quantity = d.qty;
      if (d.actualQty !== o.actualQty) e.actual_weight = d.actualQty;
      return Object.keys(e).length ? [{ id: Number(o.id), ...e }] : [];
    });
    await save({
      ...(edits.length ? { items: edits as never } : {}),
      ...(anyPreorder && expectedDate !== order.expectedDate ? { expectedDate } : {}),
    });
    setDraft(null);
  };

  const applyReplace = () => {
    const [pid, kid] = replaceWith?.split("|") ?? [];
    const p = products?.data.find((x) => x.id === pid);
    const k = p?.packs.find((x) => x.id === kid);
    if (!replacing || !p || !k) return;
    patchItem(replacing.id, { productId: p.id, packId: k.id, name: p.name, packLabel: k.label, actualQty: null, approximate: p.isWeighed });
    setReplacing(null);
    setReplaceWith(undefined);
  };

  const changeStatus = async (to: OrderStatus) => {
    if (to === "cancelled" && !cancelReason.trim()) return;
    await save({ status: to, ...(to === "cancelled" ? { cancelReason: cancelReason.trim() } : {}) });
    setNextStatus(undefined);
    setCancelReason("");
  };

  // Number, VAT and the PDF are produced by the server (POST /admin/invoices/orders/{id}).
  const createInvoice = async () => {
    const { data } = await create({ resource: "invoices", values: { orderId: order.id }, successNotification: false });
    open?.({ type: "success", message: `Накладная ${data.number} сформирована` });
    await query.refetch();
  };

  const statusTag = (s: OrderStatus) => <Tag color={ORDER_STATUS[s].color}>{ORDER_STATUS[s].label}</Tag>;

  return (
    <Show
      title={
        <Space wrap size={8}>
          <span>Заказ № {order.number}</span>
          {statusTag(order.status)}
          <Tag color={MODE[order.mode].color}>{MODE[order.mode].label}</Tag>
          {order.isExpress && <Tag color="red">Экспресс</Tag>}
        </Space>
      }
      canEdit={false}
      headerButtons={<Button icon={<PrinterOutlined />} onClick={() => setPrint(true)}>Печать сборочного листа</Button>}
    >
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={16}>
          <Space direction="vertical" size={16} style={{ width: "100%" }}>
            {next.length > 0 && (
              <Card size="small" title="Статус">
                {/* One button per allowed transition: the main next step is primary, cancel is separate. */}
                <Space wrap>
                  {next.filter((s) => s !== "cancelled").map((s, i) => (
                    <Button key={s} type={i === 0 ? "primary" : "default"} disabled={!!draft} loading={isPending} onClick={() => changeStatus(s)}>
                      {STATUS_ACTION[s]}
                    </Button>
                  ))}
                  {next.includes("cancelled") && (
                    <Button danger type={nextStatus === "cancelled" ? "primary" : "default"} onClick={() => setNextStatus(nextStatus === "cancelled" ? undefined : "cancelled")}>
                      Отменить заказ…
                    </Button>
                  )}
                </Space>
                {nextStatus === "cancelled" && (
                  <Space.Compact block style={{ marginTop: 8 }}>
                    <Input
                      autoFocus
                      placeholder="Причина отмены (видна клиенту)"
                      aria-label="Причина отмены"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                    />
                    <Popconfirm title="Отменить заказ?" okText="Отменить заказ" cancelText="Нет" onConfirm={() => changeStatus("cancelled")} disabled={!cancelReason.trim()}>
                      <Button danger type="primary" disabled={!cancelReason.trim()} loading={isPending}>Подтвердить отмену</Button>
                    </Popconfirm>
                  </Space.Compact>
                )}
                {draft && <Typography.Text type="secondary" style={{ display: "block", marginTop: 8 }}>Сначала сохраните состав заказа.</Typography.Text>}
              </Card>
            )}

            <Card
              size="small"
              title="Состав заказа"
              extra={
                draft && (
                  <Space>
                    <Button size="small" onClick={() => setDraft(null)}>Сбросить</Button>
                    <Button size="small" type="primary" loading={isPending} onClick={saveItems}>Сохранить</Button>
                  </Space>
                )
              }
            >
              <Table<OrderItem> dataSource={items} rowKey="id" size="small" pagination={false} scroll={{ x: true }}>
                <Table.Column<OrderItem>
                  title="Товар"
                  render={(_, i) => (
                    <>
                      {i.name}
                      <br />
                      <Typography.Text type="secondary">{i.packLabel}</Typography.Text>
                    </>
                  )}
                />
                <Table.Column<OrderItem>
                  title="Кол-во"
                  render={(_, i) =>
                    editable ? (
                      <InputNumber min={0.01} step={i.unit === "кг" ? 0.1 : 1} value={i.qty} aria-label={`Количество: ${i.name}`}
                        onChange={(v) => v && patchItem(i.id, { qty: v })} style={{ width: 90 }} />
                    ) : (
                      qty(i.qty, i.unit)
                    )
                  }
                />
                <Table.Column<OrderItem>
                  title="Факт. вес"
                  render={(_, i) =>
                    !i.approximate ? "—" : editable ? (
                      <InputNumber min={0} step={0.01} value={i.actualQty} placeholder="взвесить" aria-label={`Фактический вес: ${i.name}`}
                        onChange={(v) => patchItem(i.id, { actualQty: v ?? null })} style={{ width: 100 }} />
                    ) : i.actualQty != null ? qty(i.actualQty, i.unit) : "—"
                  }
                />
                <Table.Column<OrderItem> title="Цена" align="right" render={(_, i) => (changed(i) ? "—" : tenge(i.unitPrice))} />
                <Table.Column<OrderItem>
                  title="Сумма"
                  align="right"
                  render={(_, i) => (changed(i) ? "—" : tenge(i.lineTotal, i.approximate && i.actualQty == null))}
                />
                <Table.Column<OrderItem>
                  title="Предзаказ"
                  render={(_, i) => <Checkbox checked={i.preorder} disabled aria-label={`Предзаказ: ${i.name}`} />}
                />
                {editable && (
                  <Table.Column<OrderItem>
                    key="actions"
                    render={(_, i) => (
                      <Space size={4}>
                        <Tooltip title="Заменить">
                          <Button size="small" icon={<SwapOutlined />} aria-label={`Заменить ${i.name}`} onClick={() => setReplacing(i)} />
                        </Tooltip>
                        <Popconfirm title="Убрать позицию из заказа?" okText="Убрать" cancelText="Нет" disabled={items.length < 2}
                          onConfirm={() => setDraft(items.filter((x) => x.id !== i.id))}>
                          <Tooltip title={items.length < 2 ? "Нельзя убрать последнюю позицию — отмените заказ" : "Убрать"}>
                            <Button size="small" danger icon={<DeleteOutlined />} aria-label={`Убрать ${i.name}`} disabled={items.length < 2} />
                          </Tooltip>
                        </Popconfirm>
                      </Space>
                    )}
                  />
                )}
              </Table>
              {(anyPreorder || order.expectedDate) && (
                <Space wrap style={{ marginTop: 12 }}>
                  <span>Ожидаемая дата предзаказа:</span>
                  <DatePicker
                    format="DD.MM.YYYY"
                    disabled={!editable}
                    value={expectedDate ? dayjs(expectedDate) : null}
                    disabledDate={(d) => d.isBefore(dayjs(), "day")}
                    onChange={(d) => {
                      setExpectedDate(d ? d.format("YYYY-MM-DD") : null);
                      if (!draft) setDraft(items);
                    }}
                  />
                </Space>
              )}
              <Descriptions size="small" column={1} style={{ marginTop: 12, maxWidth: 360, marginLeft: "auto" }} className="num">
                <Descriptions.Item label="Товары">{tenge(order.subtotal)}</Descriptions.Item>
                {!!order.discount && <Descriptions.Item label="Скидка">−{tenge(order.discount)}</Descriptions.Item>}
                {!!order.promoDiscount && (
                  <Descriptions.Item label={`Промокод ${order.promoCode ?? ""}`}>−{tenge(order.promoDiscount)}</Descriptions.Item>
                )}
                <Descriptions.Item label="Доставка">{tenge(order.deliveryFee)}</Descriptions.Item>
                {!!order.expressFee && <Descriptions.Item label="в т. ч. экспресс">{tenge(order.expressFee)}</Descriptions.Item>}
                {!!order.tipAmount && <Descriptions.Item label="Чаевые курьеру">{tenge(order.tipAmount)}</Descriptions.Item>}
                {!!order.walletApplied && <Descriptions.Item label="С кошелька">−{tenge(order.walletApplied)}</Descriptions.Item>}
                <Descriptions.Item label="Итого"><b>{tenge(order.total, order.approximate)}</b></Descriptions.Item>
              </Descriptions>
              {draft && <Typography.Text type="secondary" style={{ display: "block", textAlign: "right" }}>Итоги пересчитает сервер после сохранения.</Typography.Text>}
            </Card>
          </Space>
        </Col>

        <Col xs={24} xl={8}>
          <Space direction="vertical" size={16} style={{ width: "100%" }}>
            <Card size="small" title="Клиент и получение">
              <Descriptions size="small" column={1}>
                <Descriptions.Item label="Клиент">
                  <Space size={4} wrap>
                    <Link to={`/customers/${order.customerId}`}>{order.customerName}</Link>
                    {order.isNewCustomer && <Tag color="blue">новый клиент</Tag>}
                  </Space>
                </Descriptions.Item>
                <Descriptions.Item label="Телефон">
                  {order.customerPhone ? <a href={`tel:${order.customerPhone.replace(/\s/g, "")}`}>{order.customerPhone}</a> : "—"}
                </Descriptions.Item>
                <Descriptions.Item label="Создан">{dateTime(order.createdAt)}</Descriptions.Item>
                {order.fulfilment === "delivery" ? (
                  <>
                    <Descriptions.Item label="Доставка">{order.address ?? "—"}</Descriptions.Item>
                    <Descriptions.Item label="Дата доставки">{order.slot ?? "—"}</Descriptions.Item>
                    <Descriptions.Item label="Прибытие">
                      {order.etaMinutes != null ? `≈ ${order.etaMinutes} мин` : "—"}
                      {order.etaAt && order.etaMinutes != null && <Typography.Text type="secondary"> (к {dayjs(order.etaAt).format("HH:mm")})</Typography.Text>}
                    </Descriptions.Item>
                  </>
                ) : (
                  <Descriptions.Item label="Самовывоз">{settings ? `${settings.pickupAddress}, ${settings.pickupHours}` : "—"}</Descriptions.Item>
                )}
                {order.expectedDate && <Descriptions.Item label="Предзаказ к">{date(order.expectedDate)}</Descriptions.Item>}
                <Descriptions.Item label="Комментарий">{order.comment ?? "—"}</Descriptions.Item>
                {order.cancelReason && <Descriptions.Item label="Причина отмены">{order.cancelReason}</Descriptions.Item>}
              </Descriptions>
              {order.fulfilment === "delivery" && <Typography.Text strong style={{ display: "block", margin: "8px 0 4px" }}>Курьер</Typography.Text>}
              {order.fulfilment === "delivery" && (
                <Select<string>
                  options={courierSelect.options as { value: string; label: string }[]}
                  loading={courierSelect.loading}
                  allowClear
                  placeholder="Назначить курьера"
                  aria-label="Курьер"
                  style={{ width: "100%", marginTop: 8 }}
                  value={order.courierId ?? undefined}
                  disabled={order.status === "completed" || order.status === "cancelled"}
                  onChange={(v) => save({ courierId: v ?? null }, v ? "Курьер назначен" : "Курьер снят")}
                />
              )}
              {order.fulfilment === "delivery" && order.courierVehicle && (
                <Typography.Text type="secondary" style={{ display: "block", marginTop: 4 }}>Машина: {order.courierVehicle}</Typography.Text>
              )}
              {order.fulfilment === "delivery" && ETA_STATUSES.includes(order.status) && (
                <>
                  <Typography.Text strong style={{ display: "block", margin: "12px 0 4px" }}>Указать время прибытия</Typography.Text>
                  <Space.Compact block>
                    <InputNumber
                      min={0}
                      max={1440}
                      precision={0}
                      value={eta}
                      onChange={setEta}
                      placeholder="через, мин"
                      aria-label="Время прибытия, минут"
                      addonAfter="мин"
                      style={{ width: "100%" }}
                    />
                    <Button
                      type="primary"
                      disabled={eta == null}
                      loading={isPending}
                      onClick={() => save({ etaMinutes: eta }, "Клиент получит уведомление с новым временем").then(() => setEta(null))}
                    >
                      Сохранить
                    </Button>
                  </Space.Compact>
                </>
              )}
            </Card>

            {order.statusHistory.length > 0 && (
              <Card size="small" title="История статусов">
                <Timeline
                  style={{ marginTop: 8 }}
                  items={order.statusHistory.map((e) => ({
                    color: e.status === "cancelled" ? "red" : e.status === "completed" ? "green" : "blue",
                    children: (
                      <>
                        {ORDER_STATUS[e.status]?.label ?? e.status}
                        <Typography.Text type="secondary" style={{ display: "block", fontSize: 12 }}>{dateTime(e.at)}</Typography.Text>
                      </>
                    ),
                  }))}
                />
              </Card>
            )}

            <Card size="small" title="Оплата">
              <Space direction="vertical" style={{ width: "100%" }}>
                <Space wrap>
                  <span>{PAYMENT_METHOD[order.paymentMethod]}</span>
                  <Tag color={PAYMENT_STATUS[order.paymentStatus].color}>{PAYMENT_STATUS[order.paymentStatus].label}</Tag>
                </Space>
                <Space wrap>
                  {order.paymentStatus === "pending" && order.paymentMethod === "transfer" && (
                    <Button type="primary" size="small" onClick={() => save({ paymentStatus: "confirmed" }, "Клиент получит push")}>
                      Подтвердить перевод
                    </Button>
                  )}
                  {order.paymentStatus === "confirmed" && (
                    <Popconfirm title="Отметить возврат денег клиенту?" okText="Да, возврат" cancelText="Нет"
                      onConfirm={() => save({ paymentStatus: "refunded" })}>
                      <Button size="small" danger>Отметить возврат</Button>
                    </Popconfirm>
                  )}
                </Space>
              </Space>
            </Card>

            {order.mode === "wholesale" && (
              <Card size="small" title="Накладная">
                {order.invoiceId ? (
                  <Space wrap>
                    <span>{order.invoiceNumber}</span>
                    <Button size="small" icon={<FilePdfOutlined />} loading={invoiceBusy === order.invoiceId} onClick={() => openPdf(order.invoiceId!)}>Открыть PDF</Button>
                    <Link to="/invoices">Все накладные</Link>
                  </Space>
                ) : INVOICE_READY.includes(order.status) ? (
                  <Button onClick={createInvoice}>Сформировать накладную</Button>
                ) : (
                  <Typography.Text type="secondary">Доступна после передачи в доставку или готовности к выдаче.</Typography.Text>
                )}
              </Card>
            )}
          </Space>
        </Col>
      </Row>

      <Modal
        open={!!replacing}
        title={`Замена: ${replacing?.name ?? ""} · ${replacing?.packLabel ?? ""}`}
        okText="Заменить"
        cancelText="Отмена"
        okButtonProps={{ disabled: !replaceWith }}
        onOk={applyReplace}
        onCancel={() => setReplacing(null)}
      >
        <Select
          showSearch
          optionFilterProp="label"
          placeholder="Товар и фасовка"
          aria-label="Новый товар"
          style={{ width: "100%" }}
          loading={!products}
          value={replaceWith}
          onChange={setReplaceWith}
          options={packOptions}
        />
        <Typography.Text type="secondary" style={{ display: "block", marginTop: 8 }}>
          Количество сохранится, цена — по прайсу режима «{MODE[order.mode].label}».
        </Typography.Text>
      </Modal>

      <PrintModal open={print} title="Сборочный лист" onClose={() => setPrint(false)}>
        <AssemblySheet orderId={order.id} pickup={settings?.pickupAddress} />
      </PrintModal>
    </Show>
  );
};

const td: React.CSSProperties = { border: "1px solid currentColor", padding: "6px 8px", textAlign: "left" };

type PickingList = {
  number: string; customer_name: string; contact_phone: string | null; delivery_type: "delivery" | "pickup";
  delivery_address: Record<string, string> | null; delivery_date: string | null; comment: string | null;
  items: { sku: string | null; name: string; pack_name: string; quantity: string; estimated: boolean; actual_weight: string | null }[];
};

/** GET /admin/orders/{id}/picking-list rendered for print. */
const AssemblySheet = ({ orderId, pickup }: { orderId: string; pickup?: string | null }) => {
  const { result, query } = useCustom<PickingList>({ url: `/admin/orders/${orderId}/picking-list`, method: "get" });
  const p = result?.data;
  if (query.isLoading) return <Spin />;
  if (!p) return <Alert type="error" message="Не удалось загрузить сборочный лист" />;
  return (
    <div className="num" style={{ fontSize: 13 }}>
      <h2 style={{ margin: "0 0 8px" }}>Сборочный лист · заказ № {p.number}</h2>
      <p style={{ margin: "0 0 12px" }}>
        <b>Клиент:</b> {p.customer_name}{p.contact_phone ? `, ${p.contact_phone}` : ""}
        <br />
        {p.delivery_type === "delivery" ? (
          <>
            <b>Адрес:</b> {formatAddress(p.delivery_address) ?? "—"} · <b>Дата:</b> {date(p.delivery_date)}
          </>
        ) : (
          <>
            <b>Самовывоз:</b> {pickup ?? "—"}
          </>
        )}
        {p.comment && (
          <>
            <br />
            <b>Комментарий:</b> {p.comment}
          </>
        )}
      </p>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={td}>✓</th>
            <th style={td}>Товар</th>
            <th style={td}>Фасовка</th>
            <th style={{ ...td, textAlign: "right" }}>Кол-во</th>
            <th style={td}>Факт. вес</th>
          </tr>
        </thead>
        <tbody>
          {p.items.map((i, n) => (
            <tr key={n}>
              <td style={{ ...td, width: 32 }}>☐</td>
              <td style={td}>
                {i.name}
                {i.sku && <small> · {i.sku}</small>}
              </td>
              <td style={td}>{i.pack_name}</td>
              <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>{Number(i.quantity)}</td>
              <td style={{ ...td, width: 100 }}>{i.estimated ? (i.actual_weight != null ? qty(Number(i.actual_weight), "кг") : "") : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
