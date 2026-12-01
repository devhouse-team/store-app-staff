import { useCustom, useShow, useUpdate, type HttpError } from "@refinedev/core";
import { CreateButton, DeleteButton, List, Show, useModalForm, useTable } from "@refinedev/antd";
import { Button, Card, Checkbox, DatePicker, Descriptions, Empty, Form, Input, InputNumber, Modal, Radio, Select, Space, Switch, Table, Tag, Typography, type FormInstance } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useState } from "react";
import { Link } from "react-router";
import type { CustomerMode } from "../../types";
import { MODE, dateTime, options, tenge } from "../../lib/format";
import { period } from "../conditions/period";

type PromoKind = "percent" | "fixed" | "free_delivery";

interface PromoCode {
  id: string;
  code: string;
  kind: PromoKind;
  value: number | null;
  maxDiscount: number | null;
  minOrderAmount: number | null;
  mode: CustomerMode | null;
  firstOrderOnly: boolean;
  maxUses: number | null;
  maxUsesPerCustomer: number;
  startsAt: string | null;
  endsAt: string | null;
  active: boolean;
  createdAt: string;
}

type Values = Omit<PromoCode, "id" | "createdAt" | "startsAt" | "endsAt"> & { period?: [Dayjs | null, Dayjs | null] | null };
type Search = { code?: string; active?: string };

const KIND: Record<PromoKind, string> = { percent: "Скидка, %", fixed: "Скидка, ₸", free_delivery: "Бесплатная доставка" };

const discount = (p: Pick<PromoCode, "kind" | "value" | "maxDiscount">) =>
  p.kind === "free_delivery" ? "Бесплатная доставка"
    : p.kind === "percent" ? `−${p.value}\u00a0%${p.maxDiscount ? `, до ${tenge(p.maxDiscount)}` : ""}`
    : `−${tenge(p.value)}`;

const limits = (p: PromoCode) => `${p.maxUses ?? "без лимита"} всего · ${p.maxUsesPerCustomer} на клиента`;

const toForm = (p: PromoCode): Values & { id: string } => ({
  ...p,
  period: p.startsAt || p.endsAt ? [p.startsAt ? dayjs(p.startsAt) : null, p.endsAt ? dayjs(p.endsAt) : null] : null,
});

// Every field is sent: PATCH merges, so a kind switch must null value / maxDiscount explicitly.
const fromForm = ({ period: range, ...v }: Values) => ({
  code: v.code,
  kind: v.kind,
  value: v.kind === "free_delivery" ? null : (v.value ?? null),
  maxDiscount: v.kind === "percent" ? (v.maxDiscount ?? null) : null,
  minOrderAmount: v.minOrderAmount ?? null,
  mode: v.mode ?? null,
  firstOrderOnly: !!v.firstOrderOnly,
  maxUses: v.maxUses ?? null,
  maxUsesPerCustomer: v.maxUsesPerCustomer ?? 1,
  startsAt: range?.[0]?.startOf("day").toISOString() ?? null,
  endsAt: range?.[1]?.endOf("day").toISOString() ?? null,
  active: !!v.active,
});

const PromoFields = ({ form }: { form: FormInstance<Values> }) => {
  const kind = Form.useWatch("kind", form);
  return (
    <>
      <Form.Item name="code" label="Код" normalize={(v: string) => v.toUpperCase().replace(/\s/g, "")}
        rules={[{ required: true, message: "Введите код" }, { max: 32, message: "Не длиннее 32 символов" }]}
        extra="Клиент вводит его при оформлении заказа, регистр не важен.">
        <Input autoComplete="off" placeholder="WINTER30" />
      </Form.Item>
      <Form.Item name="kind" label="Тип" rules={[{ required: true }]}>
        <Radio.Group optionType="button" options={options(KIND)} />
      </Form.Item>
      {kind === "percent" && (
        <Space wrap align="start">
          <Form.Item name="value" label="Скидка" rules={[{ required: true, type: "number", min: 1, max: 100, message: "От 1 до 100 %" }]}>
            <InputNumber min={1} max={100} precision={0} addonAfter="%" style={{ width: 140 }} />
          </Form.Item>
          <Form.Item name="maxDiscount" label="Не больше" rules={[{ type: "number", min: 1, message: "Больше нуля" }]} extra="Пусто — без потолка.">
            <InputNumber min={1} step={500} precision={0} addonAfter="₸" style={{ width: 180 }} />
          </Form.Item>
        </Space>
      )}
      {kind === "fixed" && (
        <Form.Item name="value" label="Скидка" rules={[{ required: true, type: "number", min: 1, message: "Укажите сумму в тенге" }]}
          extra="Не больше суммы товаров в заказе.">
          <InputNumber min={1} step={500} precision={0} addonAfter="₸" style={{ width: 180 }} />
        </Form.Item>
      )}
      <Form.Item name="minOrderAmount" label="Минимальная сумма товаров" rules={[{ type: "number", min: 1, message: "Больше нуля" }]} extra="Пусто — без минимума.">
        <InputNumber min={1} step={500} precision={0} addonAfter="₸" style={{ width: 180 }} />
      </Form.Item>
      <Form.Item name="mode" label="Режим">
        <Select allowClear placeholder="Розница и опт" options={options(MODE)} style={{ width: 200 }} />
      </Form.Item>
      <Space wrap align="start">
        <Form.Item name="maxUses" label="Всего использований" rules={[{ type: "number", min: 1, message: "От 1" }]} extra="Пусто — без лимита.">
          <InputNumber min={1} precision={0} style={{ width: 160 }} />
        </Form.Item>
        <Form.Item name="maxUsesPerCustomer" label="На одного клиента" rules={[{ required: true, type: "number", min: 1, message: "От 1" }]}>
          <InputNumber min={1} precision={0} style={{ width: 160 }} />
        </Form.Item>
      </Space>
      <Form.Item name="firstOrderOnly" valuePropName="checked">
        <Checkbox>Только на первый заказ</Checkbox>
      </Form.Item>
      <Form.Item name="period" label="Период действия" extra="Оставьте пустым — код действует бессрочно."
        rules={[{ validator: (_, r: Values["period"]) =>
          r?.[0] && r[1] && r[1].isBefore(r[0], "day") ? Promise.reject(new Error("Конец раньше начала")) : Promise.resolve() }]}>
        <DatePicker.RangePicker allowEmpty={[true, true]} format="DD.MM.YYYY" placeholder={["С", "По (бессрочно)"]} />
      </Form.Item>
      <Form.Item name="active" label="Активен" valuePropName="checked">
        <Switch />
      </Form.Item>
    </>
  );
};

const usePromoModal = (action: "create" | "edit") => {
  const m = useModalForm<PromoCode, HttpError, Values, Values & { id: string }>({
    resource: "promo_codes",
    action,
    syncWithLocation: false,
    disableServerSideValidation: true, // 409 details are {code}, not field errors
    queryOptions: { select: ({ data }) => ({ data: toForm(data) }) },
    errorNotification: (e) =>
      e?.code === "promo_code_exists" ? false : { type: "error", message: "Не удалось сохранить промокод", description: e?.message },
    onMutationError: (e) => {
      if (e.code === "promo_code_exists") m.form.setFields([{ name: "code", errors: ["Такой код уже есть (или это реферальный код клиента)"] }]);
    },
  });
  return { ...m, formProps: { ...m.formProps, onFinish: (v: Values) => m.formProps.onFinish?.(fromForm(v) as never) } };
};

export const PromoCodeList = () => {
  const { tableProps, searchFormProps } = useTable<PromoCode, HttpError, Search>({
    syncWithLocation: false,
    onSearch: (v) => [
      { field: "code", operator: "contains", value: v.code?.trim() || undefined },
      { field: "active", operator: "eq", value: v.active },
    ],
  });
  const { mutate: update, mutation: { isPending, variables } } = useUpdate<PromoCode>();
  const create = usePromoModal("create");
  const edit = usePromoModal("edit");

  return (
    <List headerButtons={<CreateButton onClick={() => create.show()}>Новый промокод</CreateButton>}>
      <Form {...searchFormProps} layout="inline" onValuesChange={() => searchFormProps.form?.submit()} style={{ marginBottom: 16, rowGap: 8 }}>
        <Form.Item name="code" label="Поиск">
          <Input allowClear placeholder="Код" style={{ width: 200 }} />
        </Form.Item>
        <Form.Item name="active" label="Статус">
          <Select allowClear placeholder="Все" style={{ width: 140 }}
            options={[{ value: "true", label: "Активные" }, { value: "false", label: "Выключенные" }]} />
        </Form.Item>
      </Form>
      <Table {...tableProps} rowKey="id" size="small" scroll={{ x: true }} locale={{ emptyText: <Empty description="Промокодов пока нет" /> }}>
        <Table.Column<PromoCode> dataIndex="code" title="Код" render={(v: string, p) => (
          <Space size={4}>
            <Link to={`/promo-codes/${p.id}`}><Typography.Text code>{v}</Typography.Text></Link>
            <Typography.Text copyable={{ text: v, tooltips: ["Скопировать", "Скопировано"] }} />
            {p.firstOrderOnly && <Tag>первый заказ</Tag>}
          </Space>
        )} />
        <Table.Column<PromoCode> title="Скидка" render={(_, p) => <span style={{ whiteSpace: "nowrap" }}>{discount(p)}</span>} />
        <Table.Column<PromoCode> dataIndex="minOrderAmount" title="От суммы" align="right" render={(v: number | null) => (v ? tenge(v) : "—")} />
        <Table.Column<PromoCode> dataIndex="mode" title="Режим" render={(v: CustomerMode | null) =>
          v ? <Tag color={MODE[v].color}>{MODE[v].label}</Tag> : "Все"} />
        <Table.Column<PromoCode> title="Лимиты" render={(_, p) => limits(p)} />
        <Table.Column<PromoCode> title="Период" render={(_, p) => period(p)} />
        <Table.Column<PromoCode> dataIndex="active" title="Активен" render={(v: boolean, p) => (
          <Switch
            size="small"
            checked={v}
            aria-label={`${v ? "Выключить" : "Включить"} ${p.code}`}
            loading={isPending && variables?.id === p.id}
            onChange={(active) => update({ resource: "promo_codes", id: p.id, values: { active } })}
          />
        )} />
        <Table.Column<PromoCode> title="Действия" render={(_, p) => (
          <Space>
            <Button size="small" onClick={() => edit.show(p.id)}>Изменить</Button>
            {/* backend: a code that was ever redeemed is only deactivated, its redemptions stay */}
            <DeleteButton size="small" recordItemId={p.id}
              confirmTitle={`Удалить ${p.code}? Если код уже применяли, он только выключится — история сохранится.`}
              confirmOkText="Удалить" confirmCancelText="Отмена">
              Удалить
            </DeleteButton>
          </Space>
        )} />
      </Table>
      <Modal {...create.modalProps} title="Новый промокод">
        <Form {...create.formProps} layout="vertical" initialValues={{ kind: "percent", maxUsesPerCustomer: 1, active: true }}>
          <PromoFields form={create.form} />
        </Form>
      </Modal>
      <Modal {...edit.modalProps} title="Промокод">
        <Form {...edit.formProps} layout="vertical">
          <PromoFields form={edit.form} />
        </Form>
      </Modal>
    </List>
  );
};

type Redemption = { id: number; customer_id: number; order_id: number; code: string; discount: string; created_at: string };

export const PromoCodeShow = () => {
  const { result: p, query } = useShow<PromoCode>();
  const [page, setPage] = useState(1);
  const size = 20;
  const { query: red } = useCustom<{ items: Redemption[]; total: number }>({
    url: `/admin/pricing/promo-codes/${p?.id}/redemptions`,
    method: "get",
    config: { query: { page, size } },
    queryOptions: { enabled: !!p?.id },
  });
  const rows = red.data?.data;

  return (
    <Show isLoading={query.isLoading} title={p ? `Промокод ${p.code}` : "Промокод"} canEdit={false}>
      {p && (
        <Space direction="vertical" size="middle" style={{ width: "100%" }}>
          <Card size="small" title={<Space>Условия {p.active ? <Tag color="green">Активен</Tag> : <Tag>Выключен</Tag>}</Space>}>
            <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }}>
              <Descriptions.Item label="Код"><Typography.Text code copyable>{p.code}</Typography.Text></Descriptions.Item>
              <Descriptions.Item label="Скидка">{discount(p)}</Descriptions.Item>
              <Descriptions.Item label="От суммы товаров">{p.minOrderAmount ? tenge(p.minOrderAmount) : "—"}</Descriptions.Item>
              <Descriptions.Item label="Режим">{p.mode ? MODE[p.mode].label : "Розница и опт"}</Descriptions.Item>
              <Descriptions.Item label="Лимиты">{limits(p)}</Descriptions.Item>
              <Descriptions.Item label="Только первый заказ">{p.firstOrderOnly ? "Да" : "Нет"}</Descriptions.Item>
              <Descriptions.Item label="Период">{period(p)}</Descriptions.Item>
              <Descriptions.Item label="Создан">{dateTime(p.createdAt)}</Descriptions.Item>
            </Descriptions>
          </Card>
          <Card size="small" title={`Применения${rows ? ` · ${rows.total}` : ""}`}>
            <Table<Redemption> dataSource={rows?.items} loading={red.isLoading} rowKey="id" size="small" scroll={{ x: true }}
              locale={{ emptyText: <Empty description="Код ещё не применяли" /> }}
              pagination={{ current: page, pageSize: size, total: rows?.total, hideOnSinglePage: true, showSizeChanger: false, onChange: setPage }}>
              <Table.Column<Redemption> dataIndex="created_at" title="Дата" render={dateTime} />
              <Table.Column<Redemption> dataIndex="order_id" title="Заказ" render={(v: number) => <Link to={`/orders/${v}`}>Открыть заказ</Link>} />
              <Table.Column<Redemption> dataIndex="customer_id" title="Клиент" render={(v: number) => <Link to={`/customers/${v}`}>Клиент #{v}</Link>} />
              <Table.Column<Redemption> dataIndex="discount" title="Скидка" align="right" render={(v: string) => tenge(Number(v))} />
            </Table>
            <Typography.Text type="secondary">Применения в отменённых заказах остаются в списке, но не занимают лимит.</Typography.Text>
          </Card>
        </Space>
      )}
    </Show>
  );
};
