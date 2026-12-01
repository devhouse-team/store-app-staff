import { useForm, useSelect } from "@refinedev/antd";
import { MinusCircleOutlined, PlusOutlined } from "@ant-design/icons";
import { Button, Card, Col, Form, Input, InputNumber, Row, Select, Space, Switch, TimePicker } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import type { CustomerMode, Product, Settings } from "../../types";
import { PHONE_RULE } from "../couriers";

const DAY_NAMES: Record<number, string> = { 0: "сегодня", 1: "завтра", 2: "послезавтра", 7: "через неделю", 14: "через 2 недели" };
const DAY_OPTIONS = Array.from({ length: 60 }, (_, d) => ({ value: d, label: DAY_NAMES[d] ? `${d} — ${DAY_NAMES[d]}` : String(d) }));

const req = (message: string) => ({ required: true, whitespace: true, message });

type Tier = { code: string; name: string; min_points: number };
// app v2 keys (data.ts passes them as-is); null = server default.
type SettingsV2 = Settings & {
  courierEtaMinutes: number | null; dealStockLeftThreshold: number | null; reviewsPremoderation: boolean | null;
  upsellProductIds: number[] | null; tipPresets: number[] | null; tipMax: number | null; expressHours: { from: string; to: string } | null;
  loyaltyPointsPerAmount: number | null; loyaltyEarnModes: CustomerMode[] | null; loyaltyTiers: Tier[] | null;
  referralRewardAmount: number | null; referralRefereeDiscount: number | null;
};
const orNull = <T,>(a?: T[] | null) => (a?.length ? a : null);
const toApi = (v: SettingsV2): SettingsV2 => ({
  ...v,
  tipPresets: orNull(v.tipPresets && [...v.tipPresets].sort((a, b) => a - b)),
  expressHours: v.expressHours?.from && v.expressHours.to ? v.expressHours : null,
  loyaltyEarnModes: orNull(v.loyaltyEarnModes),
  loyaltyTiers: orNull(v.loyaltyTiers && [...v.loyaltyTiers].sort((a, b) => a.min_points - b.min_points)),
});
// "HH:mm" in the form store, Dayjs in the picker.
const time = {
  getValueProps: (v?: string) => ({ value: v ? dayjs(`2000-01-01T${v}`) : null }),
  normalize: (d: Dayjs | null) => d?.format("HH:mm") ?? null,
};
const TIME_RULE = ({ getFieldValue }: { getFieldValue: (n: string[]) => unknown }) => ({
  validator: () => (!getFieldValue(["expressHours", "from"]) === !getFieldValue(["expressHours", "to"])
    ? Promise.resolve() : Promise.reject(new Error("Укажите оба времени или ни одного"))),
});

export const SettingsPage = () => {
  const { formProps, saveButtonProps, form, query } = useForm<SettingsV2>({ resource: "settings", id: "main", action: "edit", redirect: false });
  const { selectProps: productSelect } = useSelect<Product>({
    resource: "products", optionLabel: "name", searchField: "name",
    defaultValue: query?.data?.data.upsellProductIds?.map(String) ?? undefined,
  });
  const horizon = Form.useWatch("slotDaysAhead", form) ?? 30;
  const tooFar = (Form.useWatch("quickDays", form) ?? []).filter((d: number) => d >= horizon);
  return (
    <Form {...formProps} layout="vertical" onFinish={(v) => formProps.onFinish?.(toApi(v as SettingsV2))}>
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card size="small" title="Реквизиты (для накладных)">
            <Form.Item label="Наименование" name="legalName" rules={[req("Укажите наименование")]}><Input /></Form.Item>
            <Form.Item label="БИН / ИИН" name="bin" rules={[{ required: true, message: "Укажите БИН" }, { pattern: /^\d{12}$/, message: "12 цифр" }]}>
              <Input inputMode="numeric" maxLength={12} />
            </Form.Item>
            <Form.Item label="Юридический адрес" name="legalAddress" rules={[req("Укажите адрес")]}><Input /></Form.Item>
            <Form.Item label="Банк" name="bank" rules={[req("Укажите банк")]}><Input /></Form.Item>
            <Form.Item label="ИИК (IBAN)" name="iban" rules={[req("Укажите ИИК")]}><Input /></Form.Item>
            <Row gutter={12}>
              <Col span={12}><Form.Item label="БИК" name="bik"><Input /></Form.Item></Col>
              <Col span={12}><Form.Item label="КБе" name="kbe"><Input /></Form.Item></Col>
            </Row>
            <Form.Item label="НДС, %" name="vatRate" rules={[{ required: true, message: "Укажите ставку" }]}>
              <InputNumber min={0} max={100} precision={2} />
            </Form.Item>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title="Оплата переводом">
            <Form.Item label="Получатель" name="transferRecipient" rules={[req("Укажите получателя")]}><Input /></Form.Item>
            <Form.Item label="Телефон Kaspi" name="kaspiPhone" rules={[{ required: true, message: "Укажите телефон" }, PHONE_RULE]}>
              <Input inputMode="tel" />
            </Form.Item>
            <Form.Item label="Номер карты" name="card"><Input /></Form.Item>
          </Card>
          <Card size="small" title="Контакты поддержки (видны клиентам)" style={{ marginTop: 16 }}>
            <Form.Item label="Телефон" name="supportPhone" rules={[{ required: true, message: "Укажите телефон" }, PHONE_RULE]}>
              <Input inputMode="tel" />
            </Form.Item>
            <Form.Item label="Email" name="supportEmail" rules={[{ type: "email", message: "Неверный email" }]}>
              <Input inputMode="email" />
            </Form.Item>
            <Form.Item label="Telegram" name="supportTelegram">
              <Input placeholder="@tolyq_support" />
            </Form.Item>
          </Card>
          <Card size="small" title="Дата доставки" style={{ marginTop: 16 }}>
            <Form.Item label="Сколько дней вперёд можно выбрать дату доставки" name="slotDaysAhead"
              extra="Включая сегодня. Пусто — 30 дней.">
              <InputNumber min={1} max={60} precision={0} placeholder="30" />
            </Form.Item>
            <Form.Item label="Быстрые варианты даты" name="quickDays"
              extra={`В днях от сегодня: 1 = завтра, 7 = через неделю. До 6 вариантов. Пусто — 1, 2, 7.${
                tooFar.length ? ` Не будут показаны (дальше ${horizon} дн.): ${tooFar.join(", ")}.` : ""}`}
              validateStatus={tooFar.length ? "warning" : undefined}>
              <Select mode="multiple" maxCount={6} options={DAY_OPTIONS} placeholder="1, 2, 7" />
            </Form.Item>
          </Card>
        </Col>
      </Row>
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={12}>
          <Card size="small" title="Чаевые и экспресс">
            <Form.Item label="Варианты чаевых, ₸" name="tipPresets" extra="До 5 сумм. Пусто — 500, 1000, 1500."
              normalize={(v: (string | number)[]) => v.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 1_000_000)}>
              <Select mode="tags" maxCount={5} open={false} suffixIcon={null} placeholder="500, 1000, 1500" />
            </Form.Item>
            <Form.Item label="Максимум чаевых, ₸" name="tipMax" extra="Пусто — 10 000.">
              <InputNumber min={0} max={1_000_000} precision={0} step={500} placeholder="10000" style={{ width: 200 }} />
            </Form.Item>
            <Form.Item label="Часы экспресс-доставки" extra="Время магазина. Пусто — 09:00–21:00." style={{ marginBottom: 0 }}>
              <Space wrap>
                <Form.Item name={["expressHours", "from"]} {...time} dependencies={[["expressHours", "to"]]} rules={[TIME_RULE]}>
                  <TimePicker format="HH:mm" minuteStep={5} placeholder="09:00" needConfirm={false} />
                </Form.Item>
                <Form.Item name={["expressHours", "to"]} {...time}>
                  <TimePicker format="HH:mm" minuteStep={5} placeholder="21:00" needConfirm={false} />
                </Form.Item>
              </Space>
            </Form.Item>
            <Form.Item label="Время в пути курьера, мин" name="courierEtaMinutes"
              extra="Ожидаемое время прибытия, если курьер не указал своё. Пусто — 30.">
              <InputNumber min={1} max={1440} precision={0} placeholder="30" style={{ width: 200 }} />
            </Form.Item>
          </Card>
          <Card size="small" title="Каталог" style={{ marginTop: 16 }}>
            <Form.Item label="«Осталось N шт» в акциях" name="dealStockLeftThreshold" extra="Показывать остаток, когда он не больше N. Пусто — 20.">
              <InputNumber min={0} max={100000} precision={0} placeholder="20" style={{ width: 200 }} />
            </Form.Item>
            <Form.Item label="Премодерация отзывов" name="reviewsPremoderation" valuePropName="checked"
              extra="Новые отзывы публикуются после проверки. Выключено по умолчанию.">
              <Switch />
            </Form.Item>
            <Form.Item label="Рекомендуемые товары" name="upsellProductIds" extra="Дополняют рекомендации в корзине, по порядку. До 50."
              getValueProps={(v?: number[] | null) => ({ value: v?.map(String) })} normalize={(v: string[]) => v.map(Number)}>
              <Select {...productSelect} mode="multiple" maxCount={50} placeholder="Поиск по названию" />
            </Form.Item>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title="Лояльность">
            <Form.Item label="1 балл за каждые, ₸" name="loyaltyPointsPerAmount" extra="От суммы товаров за вычетом промокода. Пусто — 100.">
              <InputNumber min={1} max={1_000_000} precision={0} placeholder="100" style={{ width: 200 }} />
            </Form.Item>
            <Form.Item label="Баллы начисляются за заказы" name="loyaltyEarnModes" extra="Пусто — только розница.">
              <Select mode="multiple" options={[{ value: "retail", label: "Розница" }, { value: "wholesale", label: "Опт" }]} placeholder="Розница" />
            </Form.Item>
            <Form.Item label="Уровни" extra="Код — латиницей (bronze). Пусто — Бронза 0, Серебро 1000, Золото 1500." style={{ marginBottom: 8 }}>
              <Form.List name="loyaltyTiers">
                {(fields, { add, remove }) => (
                  <>
                    {fields.map(({ key, name }) => (
                      <Space key={key} align="start" wrap>
                        <Form.Item name={[name, "code"]} rules={[{ required: true, message: "Код" }, { pattern: /^[a-z0-9_]{1,32}$/, message: "a–z, 0–9, _" }]}>
                          <Input placeholder="Код" style={{ width: 110 }} />
                        </Form.Item>
                        <Form.Item name={[name, "name"]} rules={[req("Название")]}>
                          <Input placeholder="Название" maxLength={50} style={{ width: 140 }} />
                        </Form.Item>
                        <Form.Item name={[name, "min_points"]} rules={[{ required: true, message: "Баллы" }]}>
                          <InputNumber min={0} max={100_000_000} precision={0} placeholder="От баллов" style={{ width: 120 }} />
                        </Form.Item>
                        <Button type="text" icon={<MinusCircleOutlined />} aria-label="Удалить уровень" onClick={() => remove(name)} />
                      </Space>
                    ))}
                    {fields.length < 10 && (
                      <Button icon={<PlusOutlined />} onClick={() => add()}>Добавить уровень</Button>
                    )}
                  </>
                )}
              </Form.List>
            </Form.Item>
            <Form.Item label="Бонус за приглашённого друга, ₸" name="referralRewardAmount" extra="На кошелёк пригласившего. Пусто — 2 500.">
              <InputNumber min={0} max={1_000_000} precision={0} placeholder="2500" style={{ width: 200 }} />
            </Form.Item>
            <Form.Item label="Скидка другу на первый заказ, ₸" name="referralRefereeDiscount" extra="Пусто — 1 000.">
              <InputNumber min={0} max={1_000_000} precision={0} placeholder="1000" style={{ width: 200 }} />
            </Form.Item>
          </Card>
        </Col>
      </Row>
      <Button type="primary" {...saveButtonProps} style={{ marginTop: 16 }}>Сохранить</Button>
    </Form>
  );
};
