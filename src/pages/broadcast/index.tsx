import { useCustomMutation } from "@refinedev/core";
import { App, Button, Card, Form, Input, Radio } from "antd";

type Segment = "all" | "retail" | "wholesale";
type Values = { title: string; body: string; segment: Segment };

const SEGMENT: Record<Segment, string> = { all: "всем покупателям", retail: "розничным покупателям", wholesale: "оптовым покупателям" };

// POST /admin/notifications/broadcast → 202: the worker stores an inbox entry and pushes to each active customer of the segment.
export const BroadcastPage = () => {
  const [form] = Form.useForm<Values>();
  const { modal } = App.useApp();
  const { mutate, mutation } = useCustomMutation();

  const send = (values: Values) =>
    modal.confirm({
      title: `Отправить рассылку ${SEGMENT[values.segment]}?`,
      content: "Уведомление придёт сразу, отменить нельзя.",
      okText: "Отправить",
      cancelText: "Отмена",
      onOk: () =>
        mutate(
          {
            url: "/admin/notifications/broadcast", method: "post", values,
            successNotification: { type: "success", message: "Рассылка поставлена в очередь" },
          },
          { onSuccess: () => form.resetFields() },
        ),
    });

  return (
    <Card title="Рассылка" style={{ maxWidth: 640 }}>
      <Form form={form} layout="vertical" initialValues={{ segment: "all" }} onFinish={send}>
        <Form.Item label="Заголовок" name="title" rules={[{ required: true, whitespace: true, message: "Введите заголовок" }]}>
          <Input maxLength={200} showCount />
        </Form.Item>
        <Form.Item label="Текст" name="body" rules={[{ required: true, whitespace: true, message: "Введите текст" }]}>
          <Input.TextArea maxLength={2000} showCount autoSize={{ minRows: 4, maxRows: 12 }} />
        </Form.Item>
        <Form.Item label="Кому" name="segment">
          <Radio.Group optionType="button" options={[
            { value: "all", label: "Всем" }, { value: "retail", label: "Розница" }, { value: "wholesale", label: "Опт" },
          ]} />
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={mutation.isPending}>Отправить</Button>
      </Form>
    </Card>
  );
};
