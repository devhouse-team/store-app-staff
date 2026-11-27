import { useForm } from "@refinedev/antd";
import { Button, Card, Col, Form, Input, InputNumber, Row, Select } from "antd";
import type { Settings } from "../../types";
import { PHONE_RULE } from "../couriers";

const DAY_NAMES: Record<number, string> = { 0: "сегодня", 1: "завтра", 2: "послезавтра", 7: "через неделю", 14: "через 2 недели" };
const DAY_OPTIONS = Array.from({ length: 60 }, (_, d) => ({ value: d, label: DAY_NAMES[d] ? `${d} — ${DAY_NAMES[d]}` : String(d) }));

const req = (message: string) => ({ required: true, whitespace: true, message });

export const SettingsPage = () => {
  const { formProps, saveButtonProps, form } = useForm<Settings>({ resource: "settings", id: "main", action: "edit", redirect: false });
  const horizon = Form.useWatch("slotDaysAhead", form) ?? 30;
  const tooFar = (Form.useWatch("quickDays", form) ?? []).filter((d: number) => d >= horizon);
  return (
    <Form {...formProps} layout="vertical">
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
      <Button type="primary" {...saveButtonProps} style={{ marginTop: 16 }}>Сохранить</Button>
    </Form>
  );
};
