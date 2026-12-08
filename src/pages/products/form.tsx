import { Create, Edit, useForm } from "@refinedev/antd";
import { useList, useWarnAboutChange, type HttpError } from "@refinedev/core";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import {
  App,
  Button,
  Card,
  Checkbox,
  Col,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
  Space,
  Tooltip,
  TreeSelect,
  Typography,
} from "antd";
import type { FormInstance, FormProps } from "antd";
import { ImagesField } from "../../components/ImagesField";
import type { Category, Pack, Product, ProductImage } from "../../types";
import { categoryTreeData, skuPrefixOf } from "../categories/tree";
import { UNITS, VISIBILITY, emptyPack, hasRetail, hasWholesale, normalizePacks } from "./packs";

type PackValues = Omit<Pack, "id"> & { id?: string };
// images: kept photos and newly picked Files (uploaded by the data provider after save); dropped ones get deleted.
// sku: optional on create only (blank → the server generates PREFIX-00001).
type Values = Omit<Product, "id" | "sku" | "packs" | "imageUrl" | "images"> & { sku?: string; packs: PackValues[]; images: (ProductImage | File)[] };

// Spec §13: per 100 g, one decimal, kcal ≤ 900, grams ≤ 100.
const NUTRITION = [
  ["kcal", "Ккал", 900],
  ["protein", "Белки, г", 100],
  ["fat", "Жиры, г", 100],
  ["carbs", "Углеводы, г", 100],
  ["fiber", "Клетчатка, г", 100],
] as const;

const PacksField =({ form }: { form: FormInstance<Values> }) => (
  <Form.List
    name="packs"
    rules={[
      {
        validator: async (_, packs?: PackValues[]) => {
          if (!packs?.length) throw new Error("Добавьте хотя бы одну фасовку");
        },
      },
    ]}
  >
    {(fields, { add, remove }, { errors }) => (
      <Space direction="vertical" style={{ width: "100%" }}>
        {fields.map(({ key, name }, i) => {
          const at = (f: keyof PackValues) => ["packs", name, f] as never;
          const vis = () => form.getFieldValue(at("visibility")) as Pack["visibility"];
          return (
            <Card
              key={key}
              size="small"
              title={`Фасовка ${i + 1}`}
              extra={
                <Tooltip title="Удалить фасовку">
                  <Button size="small" danger icon={<DeleteOutlined />} aria-label="Удалить фасовку" onClick={() => remove(name)} />
                </Tooltip>
              }
            >
              <Form.Item name={[name, "id"]} hidden>
                <Input />
              </Form.Item>
              <Row gutter={12}>
                <Col xs={24} sm={12} md={6}>
                  <Form.Item label="Название фасовки" name={[name, "label"]} rules={[{ required: true, whitespace: true, message: "Например, «10 кг»" }]}>
                    <Input placeholder="10 кг" />
                  </Form.Item>
                </Col>
                <Col xs={12} sm={6} md={4}>
                  <Form.Item
                    label="В базовой ед."
                    tooltip="Сколько базовых единиц в фасовке, например 10 для «10 кг»"
                    name={[name, "baseQty"]}
                    rules={[{ required: true, message: "Укажите" }, { type: "number", min: 0.001, message: "Больше 0" }]}
                  >
                    <InputNumber min={0} style={{ width: "100%" }} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} md={5}>
                  <Form.Item label="Видимость" name={[name, "visibility"]} rules={[{ required: true, message: "Выберите" }]}>
                    <Select options={Object.entries(VISIBILITY).map(([value, label]) => ({ value, label }))} />
                  </Form.Item>
                </Col>
                <Col xs={12} sm={6} md={3}>
                  <Form.Item
                    label="Шаг"
                    name={[name, "step"]}
                    rules={[{ required: true, message: "Укажите" }, { type: "number", min: 0.001, message: "Больше 0" }]}
                  >
                    <InputNumber min={0} style={{ width: "100%" }} />
                  </Form.Item>
                </Col>
                <Col xs={12} sm={6} md={3}>
                  <Form.Item
                    label="Минимум"
                    name={[name, "minQty"]}
                    dependencies={[at("step")]}
                    rules={[
                      { required: true, message: "Укажите" },
                      {
                        validator: async (_, v?: number) => {
                          const step = form.getFieldValue(at("step"));
                          if (v != null && step != null && v < step) throw new Error("Не меньше шага");
                        },
                      },
                    ]}
                  >
                    <InputNumber min={0} style={{ width: "100%" }} />
                  </Form.Item>
                </Col>
                <Form.Item noStyle dependencies={[at("visibility")]}>
                  {() => (
                    <>
                      <Col xs={12} sm={12} md={6}>
                        <Form.Item
                          label="Розничная цена, ₸"
                          name={[name, "retailPrice"]}
                          dependencies={[at("visibility")]}
                          rules={[{ required: hasRetail(vis()), message: "Укажите розничную цену" }]}
                        >
                          <InputNumber min={0} precision={0} disabled={!hasRetail(vis())} style={{ width: "100%" }} />
                        </Form.Item>
                      </Col>
                      <Col xs={12} sm={12} md={6}>
                        <Form.Item
                          label="Оптовая цена, ₸"
                          name={[name, "wholesalePrice"]}
                          dependencies={[at("visibility"), at("wholesaleMinQty")]}
                          rules={[
                            { required: hasWholesale(vis()), message: "Укажите оптовую цену" },
                            {
                              validator: async (_, v?: number | null) => {
                                if (v == null && form.getFieldValue(at("wholesaleMinQty")) != null) throw new Error("Укажите оптовую цену");
                              },
                            },
                          ]}
                        >
                          <InputNumber min={0} precision={0} disabled={!hasWholesale(vis())} style={{ width: "100%" }} />
                        </Form.Item>
                      </Col>
                      <Col xs={12} sm={12} md={6}>
                        <Form.Item
                          label="Опт от, шт"
                          name={[name, "wholesaleMinQty"]}
                          extra="Пусто — оптовая цена только для одобренных оптовиков"
                          rules={[{ type: "number", min: 0.001, message: "Больше 0" }]}
                        >
                          <InputNumber min={0} disabled={!hasWholesale(vis())} style={{ width: "100%" }} />
                        </Form.Item>
                      </Col>
                    </>
                  )}
                </Form.Item>
              </Row>
            </Card>
          );
        })}
        <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ ...emptyPack })} block>
          Добавить фасовку
        </Button>
        <Form.ErrorList errors={errors} />
      </Space>
    )}
  </Form.List>
);

const ProductForm = ({
  formProps,
  form,
  onSubmit,
  focusSku,
  create,
}: {
  formProps: FormProps<Values>;
  form: FormInstance<Values>;
  onSubmit: (v: Values) => void;
  focusSku?: boolean;
  create?: boolean;
}) => {
  const { result } = useList<Category>({ resource: "categories", pagination: { mode: "off" } });
  const isWeighed = Form.useWatch("isWeighed", form);
  const sku = Form.useWatch("sku", form);
  const categoryId = Form.useWatch("categoryId", form);
  const isPerishable = Form.useWatch("isPerishable", form);
  return (
    <Form {...formProps} layout="vertical" onFinish={onSubmit} scrollToFirstError>
      <Row gutter={16}>
        <Col xs={24} md={12}>
          <Form.Item label="Название" name="name" rules={[{ required: true, whitespace: true, message: "Введите название" }]}>
            <Input maxLength={200} />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Form.Item
            label="Артикул"
            name="sku"
            rules={create ? [] : [{ required: true, whitespace: true, message: "Введите артикул" }]}
            // the number is the server's (computing it here would race other creates)
            extra={create && !sku?.trim() ? `Авто: ${skuPrefixOf(result.data, categoryId)}-…` : undefined}
          >
            <Input autoFocus={focusSku} placeholder={create ? "Авто" : undefined} />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Form.Item label="Штрихкод" name="barcode" rules={[{ pattern: /^\d{8,14}$/, message: "8–14 цифр" }]}>
            <Input inputMode="numeric" />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Form.Item label="Бренд" name="brand">
            <Input />
          </Form.Item>
        </Col>
        <Col xs={12} sm={6} md={3}>
          <Form.Item label="Базовая ед." name="baseUnit" rules={[{ required: true, message: "Выберите" }]} tooltip="В ней считаются остаток и «кол-во в базовой ед.» фасовок">
            <Select options={UNITS.map((u) => ({ value: u, label: u }))} />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Form.Item label="Категория" name="categoryId" rules={[{ required: true, message: "Выберите категорию" }]}>
            <TreeSelect treeData={categoryTreeData(result.data)} treeDefaultExpandAll showSearch treeNodeFilterProp="title" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item label="Фото" name="images">
            <ImagesField maxMb={10} alt="Фото товара" hint="Квадратные фото 1:1, от 800×800 px, JPEG, PNG или WebP, до 10 МБ. Первое — обложка в приложении, порядок меняется перетаскиванием. Сохраняются вместе с товаром." />
          </Form.Item>
        </Col>
        <Col xs={24}>
          <Form.Item label="Описание" name="description">
            <Input.TextArea rows={3} maxLength={2000} />
          </Form.Item>
        </Col>
      </Row>

      <Typography.Title level={5}>Признаки</Typography.Title>
      <Row gutter={16}>
        <Col xs={24} sm={12} md={6}>
          <Form.Item name="isWeighed" valuePropName="checked">
            <Checkbox>Весовой товар</Checkbox>
          </Form.Item>
          {isWeighed ? (
            <Form.Item
              label="Шаг веса, кг"
              name="weightStep"
              rules={[{ required: true, message: "Укажите шаг" }, { type: "number", min: 0.001, message: "Больше 0" }]}
            >
              <InputNumber min={0} step={0.1} style={{ width: "100%" }} />
            </Form.Item>
          ) : null}
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Form.Item name="isPerishable" valuePropName="checked">
            <Checkbox>Скоропортящийся</Checkbox>
          </Form.Item>
          {isPerishable ? (
            <Form.Item label="Срок годности, дней" name="shelfLifeDays" rules={[{ required: true, message: "Укажите срок" }]}>
              <InputNumber min={1} precision={0} style={{ width: "100%" }} />
            </Form.Item>
          ) : null}
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Form.Item name="preorderAllowed" valuePropName="checked">
            <Checkbox>Предзаказ разрешён</Checkbox>
          </Form.Item>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Form.Item name="hidden" valuePropName="checked">
            <Checkbox>Скрыт из приложения</Checkbox>
          </Form.Item>
        </Col>
      </Row>

      <Typography.Title level={5}>Пищевая ценность на 100 г</Typography.Title>
      <Typography.Paragraph type="secondary">Для жидкостей — на 100 мл. Можно заполнить не всё; пустой блок в приложении не показывается.</Typography.Paragraph>
      <Row gutter={16}>
        {NUTRITION.map(([key, label, max]) => (
          <Col key={key} xs={12} sm={8} md={4}>
            <Form.Item label={label} name={["nutrition", key]} rules={[{ type: "number", min: 0, max, message: `От 0 до ${max}` }]}>
              <InputNumber min={0} max={max} precision={1} style={{ width: "100%" }} />
            </Form.Item>
          </Col>
        ))}
      </Row>

      <Typography.Title level={5}>Фасовки и цены</Typography.Title>
      <PacksField form={form} />
    </Form>
  );
};

const toProduct = (v: Values): Values => ({
  ...v,
  name: v.name.trim(),
  sku: v.sku?.trim() || undefined, // blank on create → left out, the server generates it
  barcode: v.barcode?.trim() ?? "",
  brand: v.brand?.trim() || null,
  description: v.description?.trim() || null,
  images: v.images ?? [],
  isWeighed: !!v.isWeighed,
  weightStep: v.isWeighed ? (v.weightStep ?? null) : null,
  isPerishable: !!v.isPerishable,
  shelfLifeDays: v.isPerishable ? (v.shelfLifeDays ?? null) : null,
  preorderAllowed: !!v.preorderAllowed,
  hidden: !!v.hidden,
  packs: normalizePacks(v.packs),
});

// Duplicate sku / barcode are rejected by the server (409) and shown as a notification.
export const ProductCreate = () => {
  const { message } = App.useApp();
  const { formProps, saveButtonProps, form, onFinish } = useForm<Product, HttpError, Values>({
    action: "create",
    successNotification: (res) => ({ type: "success", message: `Товар создан, артикул ${res?.data.sku}` }),
    onMutationSuccess: ({ data }) => {
      const err = (data as { imageError?: string }).imageError;
      if (err) message.warning(`Товар создан, но фото не загружены: ${err}`);
    },
  });
  // Quick-create row on the list opens /products/create?name=…&category=…: prefill, then drop the query
  // (replace) so reload/Back don't repeat it; the values live in the form from here on.
  const [params, setParams] = useSearchParams();
  const [prefill] = useState(() => ({ name: params.get("name")?.trim() || undefined, category: params.get("category") ?? undefined }));
  const { setWarnWhen } = useWarnAboutChange();
  const { result: cats } = useList<Category>({ resource: "categories", pagination: { mode: "off" } }); // same query as the form's
  useEffect(() => {
    if (!prefill.name && !prefill.category) return;
    setParams({}, { replace: true });
    if (prefill.name) setWarnWhen(true); // the name counts as an unsaved change
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival
  const catKnown = !!prefill.category && cats.data.some((c) => c.id === prefill.category); // unknown id → ignored silently
  useEffect(() => {
    if (catKnown) form.setFieldValue("categoryId", prefill.category);
  }, [catKnown, prefill.category, form]); // once, when the categories arrive
  return (
    <Create saveButtonProps={{ ...saveButtonProps, children: "Сохранить" }} title="Новый товар">
      <ProductForm
        formProps={{
          ...formProps,
          initialValues: { name: prefill.name, baseUnit: "шт", isWeighed: false, isPerishable: false, preorderAllowed: false, hidden: false, packs: [{ ...emptyPack }], images: [] },
        }}
        form={form}
        onSubmit={(v) => onFinish(toProduct(v))}
        focusSku={!!prefill.name} // name is there: next field
        create
      />
    </Create>
  );
};

export const ProductEdit = () => {
  const { formProps, saveButtonProps, form, onFinish } = useForm<Product, HttpError, Values>({ action: "edit" });
  return (
    <Edit saveButtonProps={{ ...saveButtonProps, children: "Сохранить" }} title="Изменить товар">
      <ProductForm formProps={formProps} form={form} onSubmit={(v) => onFinish(toProduct(v))} />
    </Edit>
  );
};
