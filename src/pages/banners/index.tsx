import { CreateButton, DeleteButton, List, useModalForm, useSelect, useTable } from "@refinedev/antd";
import { useList, useMany, useUpdate } from "@refinedev/core";
import { PictureOutlined } from "@ant-design/icons";
import { App, Avatar, Button, ColorPicker, DatePicker, Form, Input, InputNumber, Modal, Select, Space, Switch, Table, Tabs, Tag, TreeSelect } from "antd";
import type { ColorPickerProps, FormProps, ModalProps } from "antd";
import dayjs from "dayjs";
import { ImageField } from "../../components/ImageField";
import { dateTime, MODE } from "../../lib/format";
import type { Category, CustomerMode, Product } from "../../types";
import { categoryTreeData } from "../categories/tree";

type Action = "none" | "category" | "product" | "deals" | "promo_code" | "url";
type BannerText = { title?: string; subtitle?: string; badge?: string; cta?: string };
type Banner = {
  id: string;
  texts: Partial<Record<"ru" | "kk", BannerText>>;
  imageUrl: string | File | null;
  background: string | null;
  action: Action;
  actionValue: string | null;
  mode: CustomerMode | null;
  startsAt: string | null;
  endsAt: string | null;
  sortOrder: number;
  active: boolean;
  imageError?: string;
};
type Color = Parameters<NonNullable<ColorPickerProps["onChange"]>>[0];

const ACTION: Record<Action, string> = {
  none: "Без перехода", category: "Категория", product: "Товар", deals: "Горящие предложения", promo_code: "Промокод", url: "Ссылка",
};
const ACTION_OPTIONS = Object.entries(ACTION).map(([value, label]) => ({ value, label }));
const MODE_OPTIONS = [{ value: "", label: "Все" }, { value: "retail", label: "Розница" }, { value: "wholesale", label: "Опт" }];

const TextFields = ({ lang }: { lang: "ru" | "kk" }) => (
  <>
    <Form.Item label="Заголовок" name={["texts", lang, "title"]}
      rules={lang === "ru" ? [{ required: true, whitespace: true, message: "Введите заголовок" }] : undefined}
      extra={lang === "kk" ? "Пустые поля на казахском берутся из русского." : undefined}>
      <Input maxLength={120} showCount />
    </Form.Item>
    <Form.Item label="Подзаголовок" name={["texts", lang, "subtitle"]}><Input maxLength={200} /></Form.Item>
    <Space wrap>
      <Form.Item label="Бейдж" name={["texts", lang, "badge"]}><Input maxLength={30} placeholder="−30%" /></Form.Item>
      <Form.Item label="Кнопка" name={["texts", lang, "cta"]}><Input maxLength={40} placeholder="Забрать" /></Form.Item>
    </Space>
  </>
);

const BannerModal = ({ modalProps, formProps, title }: { modalProps: ModalProps; formProps: FormProps<Banner>; title: string }) => {
  const form = formProps.form!;
  const action = Form.useWatch("action", form) as Action | undefined;
  const actionValue = Form.useWatch("actionValue", form) as string | null | undefined;
  const startsAt = Form.useWatch("startsAt", form) as string | null | undefined;
  const endsAt = Form.useWatch("endsAt", form) as string | null | undefined;
  const { result: cats } = useList<Category>({ resource: "categories", pagination: { mode: "off" } });
  const { selectProps: productSelect } = useSelect<Product>({
    resource: "products", optionLabel: "name", searchField: "name",
    defaultValue: action === "product" && actionValue ? actionValue : undefined,
  });

  return (
    <Modal {...modalProps} title={title} okText="Сохранить" cancelText="Отмена" width={640}>
      <Form {...formProps} layout="vertical">
        <Tabs items={[
          { key: "ru", label: "Русский", forceRender: true, children: <TextFields lang="ru" /> },
          { key: "kk", label: "Қазақша", forceRender: true, children: <TextFields lang="kk" /> },
        ]} />
        <Form.Item label="Картинка" name="imageUrl">
          <ImageField maxMb={2} alt="Картинка баннера" hint="PNG, JPEG или WebP, до 2 МБ. Сохраняется вместе с баннером." />
        </Form.Item>
        <Form.Item label="Цвет фона" name="background" extra="Пусто — цвет по умолчанию."
          getValueFromEvent={(c: Color) => (c.cleared ? null : c.toHexString().toUpperCase())}>
          <ColorPicker allowClear disabledAlpha showText format="hex" />
        </Form.Item>
        <Space wrap align="start">
          <Form.Item label="Действие по нажатию" name="action" initialValue="none">
            <Select options={ACTION_OPTIONS} style={{ width: 220 }} onChange={() => form.setFieldValue("actionValue", null)} />
          </Form.Item>
          {action === "category" && (
            <Form.Item label="Категория" name="actionValue" rules={[{ required: true, message: "Выберите категорию" }]}>
              <TreeSelect treeData={categoryTreeData(cats.data)} treeDefaultExpandAll showSearch treeNodeFilterProp="title" style={{ width: 280 }} />
            </Form.Item>
          )}
          {action === "product" && (
            <Form.Item label="Товар" name="actionValue" rules={[{ required: true, message: "Выберите товар" }]}>
              <Select {...productSelect} placeholder="Поиск по названию" style={{ width: 280 }} />
            </Form.Item>
          )}
          {action === "promo_code" && (
            <Form.Item label="Промокод" name="actionValue" normalize={(v: string) => v.toUpperCase()}
              rules={[{ required: true, whitespace: true, message: "Введите промокод" }]}>
              <Input maxLength={64} style={{ width: 200 }} />
            </Form.Item>
          )}
          {action === "url" && (
            <Form.Item label="Ссылка" name="actionValue"
              rules={[{ required: true, message: "Введите ссылку" }, { pattern: /^https:\/\/[^\s/]+/, message: "Только https://" }]}>
              <Input inputMode="url" maxLength={500} placeholder="https://" style={{ width: 280 }} />
            </Form.Item>
          )}
        </Space>
        <Space wrap align="start">
          <Form.Item label="Покупатели" name="mode" initialValue={null}
            getValueProps={(v: string | null) => ({ value: v ?? "" })} normalize={(v: string) => v || null}>
            <Select options={MODE_OPTIONS} style={{ width: 160 }} />
          </Form.Item>
          <Form.Item label="Порядок" name="sortOrder" initialValue={0} extra="Меньше — раньше." rules={[{ required: true, message: "Укажите порядок" }]}>
            <InputNumber precision={0} style={{ width: 100 }} />
          </Form.Item>
          <Form.Item label="Активен" name="active" valuePropName="checked" initialValue>
            <Switch />
          </Form.Item>
        </Space>
        <Form.Item name="startsAt" hidden initialValue={null} />
        <Form.Item name="endsAt" hidden initialValue={null} />
        <Form.Item label="Период показа" extra="Пусто — без ограничений.">
          <DatePicker.RangePicker
            showTime={{ format: "HH:mm" }} format="DD.MM.YYYY HH:mm" allowEmpty={[true, true]} placeholder={["С", "По"]}
            value={[startsAt ? dayjs(startsAt) : null, endsAt ? dayjs(endsAt) : null]}
            onChange={(v) => form.setFieldsValue({ startsAt: v?.[0]?.toISOString() ?? null, endsAt: v?.[1]?.toISOString() ?? null })}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export const BannerList = () => {
  const { message } = App.useApp();
  const { tableProps } = useTable<Banner>({ syncWithLocation: false, pagination: { mode: "off" } });
  const { mutate: update } = useUpdate();
  const rows = [...(tableProps.dataSource ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const { result: cats } = useList<Category>({ resource: "categories", pagination: { mode: "off" } });
  const productIds = rows.filter((b) => b.action === "product" && b.actionValue).map((b) => b.actionValue!);
  const { result: prods } = useMany<Product>({ resource: "products", ids: productIds, queryOptions: { enabled: productIds.length > 0 } });

  const onSaved = ({ data }: { data: Banner }) => {
    if (data.imageError) message.warning(`Баннер сохранён, но картинка не загружена: ${data.imageError}`);
  };
  const create = useModalForm<Banner, never, Banner>({ action: "create", syncWithLocation: false, onMutationSuccess: onSaved });
  const edit = useModalForm<Banner, never, Banner>({ action: "edit", syncWithLocation: false, onMutationSuccess: onSaved });

  const target = (b: Banner) => {
    const v = b.actionValue;
    if (b.action === "category") return cats.data.find((c) => c.id === v)?.name ?? v;
    if (b.action === "product") return prods?.data.find((p) => p.id === v)?.name ?? v;
    return v;
  };

  return (
    <List headerButtons={<CreateButton onClick={() => create.show()}>Добавить баннер</CreateButton>}>
      <Table {...tableProps} dataSource={rows} rowKey="id" size="small" scroll={{ x: true }} pagination={false}>
        <Table.Column<Banner> dataIndex="sortOrder" title="№" width={48} />
        <Table.Column<Banner>
          dataIndex="imageUrl"
          title="Картинка"
          render={(v: string | null, r) => (
            <Avatar shape="square" size={48} src={v ?? undefined} icon={<PictureOutlined />} style={{ background: r.background ?? undefined }} />
          )}
        />
        <Table.Column<Banner> title="Заголовок" render={(_, r) => r.texts.ru?.title ?? "—"} />
        <Table.Column<Banner>
          dataIndex="action"
          title="Действие"
          render={(v: Action, r) => (
            <>
              {ACTION[v] ?? v}
              {r.actionValue ? `: ${target(r)}` : null}
            </>
          )}
        />
        <Table.Column<Banner>
          dataIndex="mode"
          title="Покупатели"
          render={(v: CustomerMode | null) => (v ? <Tag color={MODE[v].color}>{MODE[v].label}</Tag> : "Все")}
        />
        <Table.Column<Banner>
          title="Период"
          render={(_, r) => (r.startsAt || r.endsAt ? `${dateTime(r.startsAt)} – ${dateTime(r.endsAt)}` : "Всегда")}
        />
        <Table.Column<Banner>
          dataIndex="active"
          title="Активен"
          render={(v: boolean, r) => (
            <Switch size="small" checked={v} aria-label={`Активен: ${r.texts.ru?.title ?? r.id}`}
              onChange={(active) => update({ resource: "banners", id: r.id, values: { active } })} />
          )}
        />
        <Table.Column<Banner>
          title="Действия"
          render={(_, r) => (
            <Space>
              <Button size="small" onClick={() => edit.show(r.id)}>Изменить</Button>
              <DeleteButton size="small" recordItemId={r.id} confirmTitle={`Удалить баннер «${r.texts.ru?.title ?? ""}»?`}
                confirmOkText="Удалить" confirmCancelText="Отмена">
                Удалить
              </DeleteButton>
            </Space>
          )}
        />
      </Table>
      <BannerModal modalProps={create.modalProps} formProps={create.formProps} title="Новый баннер" />
      <BannerModal modalProps={edit.modalProps} formProps={edit.formProps} title="Баннер" />
    </List>
  );
};
