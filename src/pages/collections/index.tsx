import { Create, DeleteButton, Edit, EditButton, List, useForm, useSelect, useTable } from "@refinedev/antd";
import { useMany, useUpdate, type HttpError } from "@refinedev/core";
import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined } from "@ant-design/icons";
import { Button, Col, Form, Input, InputNumber, List as AntList, Row, Select, Space, Switch, Table, Tag, Typography } from "antd";
import type { FormProps } from "antd";
import { useState } from "react";
import { MODE, options } from "../../lib/format";
import type { CustomerMode, Product } from "../../types";

// Spec §14: ru title 1..40 (required), kk optional (same limit), emoji ≤ 16, ≤ 500 distinct products.
const MAX_PRODUCTS = 500;

type Collection = {
  id: string;
  texts: { ru?: { title?: string }; kk?: { title?: string } };
  emoji: string | null;
  mode: CustomerMode | null;
  sortOrder: number;
  active: boolean;
  productIds: string[];
};
type Values = Omit<Collection, "id">;

const title = (c: Collection) => c.texts.ru?.title ?? `#${c.id}`;

export const CollectionList = () => {
  const { tableProps } = useTable<Collection>({ syncWithLocation: false, pagination: { mode: "off" } });
  const { mutate: update } = useUpdate();
  return (
    <List createButtonProps={{ children: "Добавить подборку" }}>
      <Typography.Paragraph type="secondary">
        Подборки — чипы на главной в приложении («Завтрак», «Веган»…). Клиент видит активную подборку, только если в ней есть доступный ему товар.
      </Typography.Paragraph>
      <Table {...tableProps} rowKey="id" size="small" scroll={{ x: true }} pagination={false}>
        <Table.Column<Collection> title="Подборка" render={(_, r) => `${r.emoji ? `${r.emoji} ` : ""}${title(r)}`} />
        <Table.Column<Collection>
          dataIndex="mode"
          title="Режим"
          render={(m: CustomerMode | null) => (m ? <Tag color={MODE[m].color}>{MODE[m].label}</Tag> : <Tag>Оба</Tag>)}
        />
        <Table.Column<Collection> title="Товаров" align="right" render={(_, r) => r.productIds.length} />
        <Table.Column<Collection> dataIndex="sortOrder" title="Порядок" align="right" />
        <Table.Column<Collection>
          dataIndex="active"
          title="Активна"
          render={(v: boolean, r) => (
            <Switch size="small" checked={v} aria-label={`Активна: ${title(r)}`}
              onChange={(active) => update({ resource: "collections", id: r.id, values: { active } })} />
          )}
        />
        <Table.Column<Collection>
          title=""
          render={(_, r) => (
            <Space>
              <EditButton size="small" recordItemId={r.id}>Изменить</EditButton>
              <DeleteButton size="small" recordItemId={r.id} hideText confirmTitle={`Удалить подборку «${title(r)}»?`} confirmOkText="Удалить" confirmCancelText="Отмена" />
            </Space>
          )}
        />
      </Table>
    </List>
  );
};

/** Ordered product ids: add by search, move up/down, remove. */
const ProductsField = ({ value = [], onChange, initialIds }: { value?: string[]; onChange?: (v: string[]) => void; initialIds: string[] }) => {
  // Saved members' names are fetched once (ids fixed); added ones take the search option's label.
  // ponytail: getMany is one GET per product; a big collection (hundreds) loads slowly. Upgrade: product_names in CollectionAdmin.
  const { result } = useMany<Product>({ resource: "products", ids: initialIds, queryOptions: { enabled: initialIds.length > 0 } });
  const [picked, setPicked] = useState<Record<string, string>>({});
  const { selectProps } = useSelect<Product>({ resource: "products", optionLabel: "name", searchField: "name", pagination: { pageSize: 20 } });
  const move = (i: number, d: number) => {
    const next = [...value];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange?.(next);
  };
  const full = value.length >= MAX_PRODUCTS;
  return (
    <Space direction="vertical" style={{ width: "100%" }}>
      <Select
        {...selectProps}
        value={null}
        placeholder={full ? `Не больше ${MAX_PRODUCTS} товаров` : "Найти товар по названию и добавить"}
        aria-label="Добавить товар"
        disabled={full}
        style={{ width: "100%" }}
        options={(selectProps.options ?? []).map((o) => ({ ...o, disabled: value.includes(String(o.value)) }))}
        onSelect={(v, o) => {
          const id = String(v);
          setPicked((m) => ({ ...m, [id]: String(o.label) }));
          onChange?.([...value, id]);
        }}
      />
      <AntList
        size="small"
        bordered
        dataSource={value}
        locale={{ emptyText: "Товары не добавлены" }}
        renderItem={(id, i) => {
          const p = result?.data?.find((x) => x.id === id);
          const name = picked[id] ?? p?.name ?? `Товар #${id}`;
          return (
            <AntList.Item
              actions={[
                <Button key="up" size="small" icon={<ArrowUpOutlined />} aria-label={`Выше: ${name}`} disabled={i === 0} onClick={() => move(i, -1)} />,
                <Button key="down" size="small" icon={<ArrowDownOutlined />} aria-label={`Ниже: ${name}`} disabled={i === value.length - 1} onClick={() => move(i, 1)} />,
                <Button key="rm" size="small" danger icon={<DeleteOutlined />} aria-label={`Убрать: ${name}`} onClick={() => onChange?.(value.filter((x) => x !== id))} />,
              ]}
            >
              <Space size={6}>
                <Typography.Text type="secondary">{i + 1}.</Typography.Text>
                {name}
                {p?.hidden && <Tag>скрыт</Tag>}
              </Space>
            </AntList.Item>
          );
        }}
      />
      <Typography.Text type="secondary">
        {value.length} из {MAX_PRODUCTS}. Порядок здесь — порядок товаров в подборке в приложении. Скрытые товары остаются в подборке, но клиенту не видны.
      </Typography.Text>
    </Space>
  );
};

const CollectionForm = ({ formProps, onSubmit, initialIds }: { formProps: FormProps<Values>; onSubmit: (v: Values) => void; initialIds: string[] }) => (
  <Form {...formProps} layout="vertical" onFinish={onSubmit} scrollToFirstError>
    <Row gutter={16}>
      <Col xs={24} md={10}>
        <Form.Item label="Название (рус.)" name={["texts", "ru", "title"]} rules={[{ required: true, whitespace: true, message: "Введите название" }]}>
          <Input maxLength={40} showCount placeholder="Завтрак" />
        </Form.Item>
      </Col>
      <Col xs={24} md={10}>
        <Form.Item label="Название (каз.)" name={["texts", "kk", "title"]} extra="Пусто — покажем русское">
          <Input maxLength={40} showCount placeholder="Таңғы ас" />
        </Form.Item>
      </Col>
      <Col xs={12} md={4}>
        <Form.Item label="Эмодзи" name="emoji">
          <Input maxLength={16} placeholder="🥣" />
        </Form.Item>
      </Col>
      <Col xs={12} sm={8}>
        <Form.Item label="Режим" name="mode">
          <Select allowClear placeholder="Оба режима" options={options(MODE)} />
        </Form.Item>
      </Col>
      <Col xs={12} sm={8}>
        <Form.Item label="Порядок" name="sortOrder" tooltip="Меньше — левее в ленте подборок">
          <InputNumber precision={0} style={{ width: "100%" }} />
        </Form.Item>
      </Col>
      <Col xs={12} sm={8}>
        <Form.Item label="Активна" name="active" valuePropName="checked">
          <Switch />
        </Form.Item>
      </Col>
    </Row>
    <Typography.Title level={5}>Товары</Typography.Title>
    <Form.Item name="productIds">
      <ProductsField initialIds={initialIds} />
    </Form.Item>
  </Form>
);

const toCollection = (v: Values): Values => ({
  ...v,
  texts: { ru: { title: v.texts.ru?.title?.trim() }, kk: { title: v.texts.kk?.title?.trim() || undefined } },
  mode: v.mode ?? null,
  sortOrder: v.sortOrder ?? 0,
  active: !!v.active,
  productIds: v.productIds ?? [],
});

export const CollectionCreate = () => {
  const { formProps, saveButtonProps, onFinish } = useForm<Collection, HttpError, Values>({ action: "create" });
  return (
    <Create saveButtonProps={{ ...saveButtonProps, children: "Сохранить" }} title="Новая подборка">
      <CollectionForm
        formProps={{ ...formProps, initialValues: { mode: null, sortOrder: 0, active: true, productIds: [] } }}
        initialIds={[]}
        onSubmit={(v) => onFinish(toCollection(v))}
      />
    </Create>
  );
};

export const CollectionEdit = () => {
  const { formProps, saveButtonProps, onFinish, query } = useForm<Collection, HttpError, Values>({ action: "edit" });
  return (
    <Edit saveButtonProps={{ ...saveButtonProps, children: "Сохранить" }} title="Изменить подборку">
      <CollectionForm formProps={formProps} initialIds={query?.data?.data.productIds ?? []} onSubmit={(v) => onFinish(toCollection(v))} />
    </Edit>
  );
};
