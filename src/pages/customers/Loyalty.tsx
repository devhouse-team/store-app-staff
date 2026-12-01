import { useCustom, useCustomMutation, type HttpError } from "@refinedev/core";
import { Alert, Button, Card, Descriptions, Form, Input, InputNumber, Modal, Space, Tag, Typography } from "antd";
import { useState } from "react";
import type { Customer } from "../../types";
import { tenge } from "../../lib/format";

type Tier = { code: string; name: string; min_points: number };
type LoyaltyOut = {
  points: number;
  tier: Tier;
  next_tier: Tier | null;
  points_to_next_tier: number | null;
  savings_total: string;
  orders_count: number;
  wallet_balance: string;
  referral: { code: string; reward_amount: string; referee_discount: string };
};

type Kind = "points" | "wallet";
type Values = { delta: number; comment?: string };

const AdjustModal = ({ kind, customerId, balance, onClose, onDone }: {
  kind: Kind; customerId: string; balance: number; onClose: () => void; onDone: () => void;
}) => {
  const [form] = Form.useForm<Values>();
  const { mutate, mutation } = useCustomMutation<LoyaltyOut>();
  const points = kind === "points";

  const submit = ({ delta, comment }: Values) =>
    mutate(
      {
        url: `/admin/loyalty/customers/${customerId}/${kind}`,
        method: "post",
        values: points ? { points: delta, comment: comment?.trim() || null } : { amount: delta.toFixed(2), comment: comment?.trim() || null },
        successNotification: { type: "success", message: points ? "Баллы изменены" : "Баланс кошелька изменён" },
        errorNotification: (e?: HttpError) =>
          e?.code === "wallet_insufficient" ? false : { type: "error", message: "Не удалось сохранить", description: e?.message },
      },
      {
        onSuccess: () => { onDone(); onClose(); },
        onError: (e) => {
          if (e.code === "wallet_insufficient") form.setFields([{ name: "delta", errors: [`На кошельке только ${tenge(balance)}: списать больше нельзя`] }]);
        },
      },
    );

  return (
    <Modal open title={points ? "Начислить или списать баллы" : "Пополнить или списать кошелёк"} okText="Сохранить" cancelText="Отмена"
      onCancel={onClose} onOk={() => form.submit()} confirmLoading={mutation.isPending} destroyOnHidden>
      <Form form={form} layout="vertical" onFinish={submit}>
        <Form.Item name="delta" label={points ? "Баллы" : "Сумма"}
          extra={points ? `Сейчас ${balance}. Минус — списание.` : `Сейчас ${tenge(balance)}. Минус — списание, ниже нуля нельзя.`}
          rules={[
            { required: true, message: points ? "Укажите количество баллов" : "Укажите сумму" },
            { type: "number", min: -1_000_000, max: 1_000_000, message: "Не больше 1 000 000 по модулю" },
            { validator: (_, v: number | null) => (v === 0 ? Promise.reject(new Error("Не может быть нулём")) : Promise.resolve()) },
          ]}>
          <InputNumber precision={points ? 0 : 2} step={points ? 50 : 500} addonAfter={points ? "баллов" : "₸"} style={{ width: 220 }} autoFocus />
        </Form.Item>
        <Form.Item name="comment" label="Комментарий" extra="Попадёт в журнал действий.">
          <Input.TextArea rows={2} maxLength={1000} placeholder={points ? "Например: компенсация за опоздание" : "Например: возврат за недовес"} />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export const LoyaltyCard = ({ c }: { c: Customer }) => {
  const { query } = useCustom<LoyaltyOut>({
    url: `/admin/loyalty/customers/${c.id}`,
    method: "get",
    errorNotification: false, // shown in the card
  });
  const l = query.data?.data;
  const [open, setOpen] = useState<Kind | null>(null);
  const err = query.error as HttpError | null;

  return (
    <Card size="small" title="Лояльность" loading={query.isLoading} extra={l && (
      <Space wrap>
        <Button size="small" onClick={() => setOpen("points")}>Начислить/списать баллы</Button>
        <Button size="small" onClick={() => setOpen("wallet")}>Пополнить/списать кошелёк</Button>
      </Space>
    )}>
      {err ? (
        <Typography.Text type="secondary">
          {err.statusCode === 403 ? "Нет доступа: нужно право «loyalty.read»." : `Не удалось загрузить: ${err.message}`}
        </Typography.Text>
      ) : l && (
        <Space direction="vertical" style={{ width: "100%" }}>
          {c.mode === "wholesale" && (
            <Alert type="info" showIcon
              message="Опт-клиент: по умолчанию баллы начисляются только за розничные заказы, а кошелёк при оптовом заказе не списывается." />
          )}
          <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }}>
            <Descriptions.Item label="Баллы">
              <Space size={4} wrap>
                <span className="num">{l.points}</span>
                <Tag color="gold">{l.tier.name}</Tag>
                {l.next_tier && <Typography.Text type="secondary">до «{l.next_tier.name}» — {l.points_to_next_tier}</Typography.Text>}
              </Space>
            </Descriptions.Item>
            <Descriptions.Item label="Кошелёк"><span className="num">{tenge(Number(l.wallet_balance))}</span></Descriptions.Item>
            <Descriptions.Item label="Сэкономлено">{tenge(Number(l.savings_total))}</Descriptions.Item>
            <Descriptions.Item label="Реферальный код"><Typography.Text code copyable>{l.referral.code}</Typography.Text></Descriptions.Item>
            <Descriptions.Item label="Бонус за друга">
              пригласившему {tenge(Number(l.referral.reward_amount))} на кошелёк, новому клиенту −{tenge(Number(l.referral.referee_discount))} на первый заказ
            </Descriptions.Item>
          </Descriptions>
        </Space>
      )}
      {open && l && (
        <AdjustModal kind={open} customerId={c.id} balance={open === "points" ? l.points : Number(l.wallet_balance)}
          onClose={() => setOpen(null)} onDone={() => query.refetch()} />
      )}
    </Card>
  );
};
