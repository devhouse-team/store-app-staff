import { Create, DeleteButton, Edit, EditButton, List, useForm, useSelect, useTable } from "@refinedev/antd";
import { useOne, useUpdate, type HttpError } from "@refinedev/core";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { App, Button, Card, Col, Form, Image, Input, InputNumber, Row, Select, Space, Switch, Table, Tooltip, Typography } from "antd";
import type { FormInstance, FormProps } from "antd";
import { ImageField } from "../../components/ImageField";
import { plural } from "../../lib/format";
import type { Product } from "../../types";

// Spec §15: ru title 1..80 required, description ≤ 500, minutes 1..600, kcal 0..5000,
// items 1..30 with distinct packs, quantity ≥ pack.min_qty and a multiple of pack.step; image ≤ 10 MB.
const MAX_ITEMS = 30;

type Text = { title?: string; description?: string };
type Item = { packId: string; productId: string; productName: string; packName: string; quantity: number };
type Recipe = {
  id: string;
  texts: { ru?: Text; kk?: Text };
  imageUrl: string | null;
  minutes: number;
  kcal: number;
  sortOrder: number;
  active: boolean;
  imageError?: string;
  items: Item[];
};
type ItemValues = { productId?: string; packId?: string; quantity?: number; productName?: string; packName?: string };
type Values = Omit<Recipe, "id" | "imageUrl" | "imageError" | "items"> & { imageUrl: string | File | null; items: ItemValues[] };

const title = (r: Recipe) => r.texts.ru?.title ?? `#${r.id}`;

export const RecipeList = () => {
  const { tableProps } = useTable<Recipe>({ syncWithLocation: false, pagination: { pageSize: 20 } });
  const { mutate: update } = useUpdate();
  return (
    <List createButtonProps={{ children: "Добавить рецепт" }}>
      <Table {...tableProps} rowKey="id" size="small" scroll={{ x: true }}>
        <Table.Column<Recipe>
          dataIndex="imageUrl"
          title="Фото"
          render={(v: string | null, r) => (v ? <Image src={v} width={48} height={48} style={{ objectFit: "cover" }} alt={title(r)} /> : "—")}
        />
        <Table.Column<Recipe> title="Рецепт" render={(_, r) => title(r)} />
        <Table.Column<Recipe> dataIndex="minutes" title="Время" align="right" render={(v: number) => `${v} мин`} />
        <Table.Column<Recipe> dataIndex="kcal" title="Ккал" align="right" />
        <Table.Column<Recipe>
          title="Ингредиенты"
          align="right"
          render={(_, r) => `${r.items.length} ${plural(r.items.length, "товар", "товара", "товаров")}`}
        />
        <Table.Column<Recipe>
          dataIndex="active"
          title="Активен"
          render={(v: boolean, r) => (
            <Switch size="small" checked={v} aria-label={`Активен: ${title(r)}`}
              onChange={(active) => update({ resource: "recipes", id: r.id, values: { active } })} />
          )}
        />
        <Table.Column<Recipe>
          title=""
          render={(_, r) => (
            <Space>
              <EditButton size="small" recordItemId={r.id}>Изменить</EditButton>
              <DeleteButton size="small" recordItemId={r.id} hideText confirmTitle={`Удалить рецепт «${title(r)}»?`} confirmOkText="Удалить" confirmCancelText="Отмена" />
            </Space>
          )}
        />
      </Table>
    </List>
  );
};

const fmt = (n: number) => new Intl.NumberFormat("ru-RU").format(n);

/** One ingredient line: product (search) → its pack → quantity. */
const ItemRow = ({ form, name, onRemove }: { form: FormInstance<Values>; name: number; onRemove: () => void }) => {
  const at = (f: keyof ItemValues) => ["items", name, f] as never;
  const productId = Form.useWatch(at("productId"), form) as string | undefined;
  const packId = Form.useWatch(at("packId"), form) as string | undefined;
  const saved = form.getFieldValue(["items", name]) as ItemValues | undefined; // productName/packName from the loaded recipe
  const { selectProps } = useSelect<Product>({ resource: "products", optionLabel: "name", searchField: "name", pagination: { pageSize: 20 } });
  const { result: product } = useOne<Product>({ resource: "products", id: productId ?? "", queryOptions: { enabled: !!productId } });
  const packs = product?.id === productId ? (product?.packs ?? []) : [];
  const pack = packs.find((k) => k.id === packId);

  const productOptions = [...(selectProps.options ?? [])];
  if (saved?.productId && saved.productName && !productOptions.some((o) => String(o.value) === saved.productId))
    productOptions.unshift({ value: saved.productId, label: saved.productName });
  const packOptions = packs.map((k) => ({ value: k.id, label: `${k.label} · мин. ${fmt(k.minQty)}, шаг ${fmt(k.step)}` }));
  // inactive packs aren't in the product payload: keep the saved line's label
  if (packId && saved?.packName && !packOptions.some((o) => o.value === packId)) packOptions.unshift({ value: packId, label: saved.packName });

  return (
    <Row gutter={8} align="top">
      <Col xs={24} md={10}>
        <Form.Item name={[name, "productId"]} rules={[{ required: true, message: "Выберите товар" }]}>
          <Select
            {...selectProps}
            options={productOptions}
            placeholder="Товар"
            aria-label={`Товар, строка ${name + 1}`}
            onChange={(_, o) =>
              // keep the picked label (search results change); the old pack doesn't belong to the new product
              form.setFieldValue(["items", name], { ...form.getFieldValue(["items", name]), packId: undefined, packName: undefined, productName: (o as { label?: string })?.label })
            }
          />
        </Form.Item>
      </Col>
      <Col xs={14} md={8}>
        <Form.Item name={[name, "packId"]} rules={[{ required: true, message: "Выберите фасовку" }]}>
          <Select options={packOptions} placeholder="Фасовка" disabled={!productId} aria-label={`Фасовка, строка ${name + 1}`} />
        </Form.Item>
      </Col>
      <Col xs={7} md={4}>
        <Form.Item
          name={[name, "quantity"]}
          dependencies={[at("packId")]}
          rules={[
            { required: true, message: "Укажите" },
            {
              validator: async (_, q?: number) => {
                if (q == null || !pack) return; // the server checks lines it can't see here
                if (q < pack.minQty) throw new Error(`Не меньше ${fmt(pack.minQty)}`);
                const n = q / pack.step;
                if (Math.abs(n - Math.round(n)) > 1e-6) throw new Error(`Кратно ${fmt(pack.step)}`);
              },
            },
          ]}
        >
          <InputNumber min={0} step={pack?.step ?? 1} placeholder="Кол-во" aria-label={`Количество, строка ${name + 1}`} style={{ width: "100%" }} />
        </Form.Item>
      </Col>
      <Col xs={3} md={2}>
        <Tooltip title="Убрать ингредиент">
          <Button danger icon={<DeleteOutlined />} aria-label={`Убрать строку ${name + 1}`} onClick={onRemove} />
        </Tooltip>
      </Col>
    </Row>
  );
};

const ItemsField = ({ form }: { form: FormInstance<Values> }) => (
  <Form.List
    name="items"
    rules={[
      {
        validator: async (_, items?: ItemValues[]) => {
          if (!items?.length) throw new Error("Добавьте хотя бы один ингредиент");
          const ids = items.map((i) => i?.packId).filter(Boolean);
          if (new Set(ids).size !== ids.length) throw new Error("Одна фасовка указана дважды — объедините строки");
        },
      },
    ]}
  >
    {(fields, { add, remove }, { errors }) => (
      <>
        {fields.map(({ key, name }) => (
          <ItemRow key={key} form={form} name={name} onRemove={() => remove(name)} />
        ))}
        <Button type="dashed" icon={<PlusOutlined />} block disabled={fields.length >= MAX_ITEMS} onClick={() => add({ quantity: 1 })}>
          {fields.length >= MAX_ITEMS ? `Не больше ${MAX_ITEMS} ингредиентов` : "Добавить ингредиент"}
        </Button>
        <Form.ErrorList errors={errors} />
        <Typography.Text type="secondary" style={{ display: "block", marginTop: 8 }}>
          Количество — в фасовках, как строка корзины: «Добавить всё» в приложении кладёт ровно эти строки.
        </Typography.Text>
      </>
    )}
  </Form.List>
);

const RecipeForm = ({ formProps, form, onSubmit }: { formProps: FormProps<Values>; form: FormInstance<Values>; onSubmit: (v: Values) => void }) => (
  <Form {...formProps} layout="vertical" onFinish={onSubmit} scrollToFirstError>
    <Row gutter={16}>
      <Col xs={24} md={12}>
        <Card size="small" title="Русский">
          <Form.Item label="Название" name={["texts", "ru", "title"]} rules={[{ required: true, whitespace: true, message: "Введите название" }]}>
            <Input maxLength={80} showCount placeholder="Салат с авокадо" />
          </Form.Item>
          <Form.Item label="Описание" name={["texts", "ru", "description"]}>
            <Input.TextArea rows={3} maxLength={500} showCount />
          </Form.Item>
        </Card>
      </Col>
      <Col xs={24} md={12}>
        <Card size="small" title="Казахский" extra={<Typography.Text type="secondary">пусто — покажем русский</Typography.Text>}>
          <Form.Item label="Название" name={["texts", "kk", "title"]}>
            <Input maxLength={80} showCount />
          </Form.Item>
          <Form.Item label="Описание" name={["texts", "kk", "description"]}>
            <Input.TextArea rows={3} maxLength={500} showCount />
          </Form.Item>
        </Card>
      </Col>
      <Col xs={12} sm={6} style={{ marginTop: 16 }}>
        <Form.Item label="Время, мин" name="minutes" rules={[{ required: true, message: "Укажите время" }]}>
          <InputNumber min={1} max={600} precision={0} style={{ width: "100%" }} />
        </Form.Item>
      </Col>
      <Col xs={12} sm={6} style={{ marginTop: 16 }}>
        <Form.Item label="Ккал на порцию" name="kcal" rules={[{ required: true, message: "Укажите калорийность" }]}>
          <InputNumber min={0} max={5000} precision={0} style={{ width: "100%" }} />
        </Form.Item>
      </Col>
      <Col xs={12} sm={6} style={{ marginTop: 16 }}>
        <Form.Item label="Порядок" name="sortOrder" tooltip="Меньше — выше в списке рецептов">
          <InputNumber precision={0} style={{ width: "100%" }} />
        </Form.Item>
      </Col>
      <Col xs={12} sm={6} style={{ marginTop: 16 }}>
        <Form.Item label="Активен" name="active" valuePropName="checked">
          <Switch />
        </Form.Item>
      </Col>
      <Col xs={24}>
        <Form.Item label="Фото" name="imageUrl">
          <ImageField maxMb={10} alt="Фото рецепта" hint="JPEG, PNG или WebP, до 10 МБ. Сохраняется вместе с рецептом." />
        </Form.Item>
      </Col>
    </Row>
    <Typography.Title level={5}>Ингредиенты</Typography.Title>
    <ItemsField form={form} />
  </Form>
);

const toRecipe = (v: Values): Values => {
  const t = (x?: Text) => ({ title: x?.title?.trim() || undefined, description: x?.description?.trim() || undefined });
  return {
    ...v,
    texts: { ru: t(v.texts.ru), kk: t(v.texts.kk) },
    sortOrder: v.sortOrder ?? 0,
    active: !!v.active,
    imageUrl: v.imageUrl ?? null,
    items: v.items.map(({ packId, quantity }) => ({ packId, quantity })),
  };
};

/** 422 from the server: details.items[i] is the message for line i (or null). */
const showLineErrors = (form: FormInstance<Values>, e: HttpError) => {
  const lines = (e.errors as { items?: (string | null)[] } | undefined)?.items;
  if (Array.isArray(lines))
    form.setFields(lines.flatMap((m, i) => (m ? [{ name: ["items", i, "quantity"] as never, errors: [m] }] : [])));
};

export const RecipeCreate = () => {
  const { message } = App.useApp();
  const { formProps, saveButtonProps, form, onFinish } = useForm<Recipe, HttpError, Values>({
    action: "create",
    disableServerSideValidation: true,
    onMutationError: (e) => showLineErrors(form, e),
    onMutationSuccess: ({ data }) => {
      if (data.imageError) message.warning(`Рецепт создан, но фото не загружено: ${data.imageError}`);
    },
  });
  return (
    <Create saveButtonProps={{ ...saveButtonProps, children: "Сохранить" }} title="Новый рецепт">
      <RecipeForm
        formProps={{ ...formProps, initialValues: { sortOrder: 0, active: true, imageUrl: null, items: [{ quantity: 1 }] } }}
        form={form}
        onSubmit={(v) => onFinish(toRecipe(v))}
      />
    </Create>
  );
};

export const RecipeEdit = () => {
  const { formProps, saveButtonProps, form, onFinish } = useForm<Recipe, HttpError, Values>({
    action: "edit",
    disableServerSideValidation: true,
    onMutationError: (e) => showLineErrors(form, e),
  });
  return (
    <Edit saveButtonProps={{ ...saveButtonProps, children: "Сохранить" }} title="Изменить рецепт">
      <RecipeForm formProps={formProps} form={form} onSubmit={(v) => onFinish(toRecipe(v))} />
    </Edit>
  );
};
