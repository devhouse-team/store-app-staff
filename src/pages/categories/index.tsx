import { DeleteButton, List, useModalForm } from "@refinedev/antd";
import { useList } from "@refinedev/core";
import { DeleteOutlined, EditOutlined, PictureOutlined, PlusOutlined } from "@ant-design/icons";
import { Link } from "react-router";
import { App, Avatar, Button, Form, Input, Modal, Space, Table, Tooltip, TreeSelect, Typography } from "antd";
import type { FormProps, ModalProps } from "antd";
import { ImageField } from "../../components/ImageField";
import type { Category, Product } from "../../types";
import { MAX_DEPTH, buildTree, depthOf, descendantIds, heightOf } from "./tree";

type Values = { name: string; parentId?: string | null; skuPrefix?: string | null; imageUrl?: string | File | null };

const CategoryModal = ({
  modalProps,
  formProps,
  cats,
  editingId,
  title,
  formName,
}: {
  title: string;
  formName: string;
  modalProps: ModalProps;
  formProps: FormProps<Values>;
  cats: Category[];
  editingId?: string;
}) => {
  const own = editingId ? descendantIds(cats, editingId) : [];
  const height = editingId ? heightOf(cats, editingId) : 1;
  const treeData = buildTree(cats, (c) => ({
    value: c.id,
    title: c.name,
    // A parent can't be the category itself / its subtree, and the result must fit in MAX_DEPTH levels.
    disabled: own.includes(c.id) || depthOf(cats, c.id) + height > MAX_DEPTH,
  }));
  return (
    <Modal {...modalProps} title={title} okText={editingId ? "Сохранить" : "Создать"} cancelText="Отмена">
      <Form
        {...formProps}
        name={formName} // both modals stay mounted: distinct field ids keep labels on their own inputs
        layout="vertical"
        onFinish={(v) => formProps.onFinish?.({ name: v.name.trim(), parentId: v.parentId ?? null, skuPrefix: v.skuPrefix?.trim() || null, imageUrl: v.imageUrl ?? null })}
      >
        <Form.Item label="Название" name="name" rules={[{ required: true, whitespace: true, message: "Введите название" }]}>
          <Input maxLength={80} />
        </Form.Item>
        <Form.Item
          label="Родительская категория"
          name="parentId"
          extra={`Не более ${MAX_DEPTH} уровней вложенности. Пусто — категория верхнего уровня.`}
        >
          <TreeSelect treeData={treeData} allowClear treeDefaultExpandAll placeholder="Верхний уровень" />
        </Form.Item>
        <Form.Item
          label="Префикс артикула"
          name="skuPrefix"
          normalize={(v?: string) => v?.toUpperCase()}
          rules={[{ pattern: /^\s*[A-Z0-9]{2,6}\s*$/, message: "Префикс: 2–6 латинских букв или цифр" }]}
          extra="2–6 латинских букв или цифр. Пусто — как у родительской категории, иначе ART"
        >
          <Input placeholder="MLK" maxLength={6} style={{ width: 140 }} autoComplete="off" />
        </Form.Item>
        <Form.Item label="Фото" name="imageUrl">
          <ImageField maxMb={10} alt="Фото категории" hint="JPEG, PNG или WebP, до 10 МБ. Показывается на плитке каталога в приложении. Сохраняется вместе с категорией." />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export const CategoryList = () => {
  const { result: catRes, query } = useList<Category>({ resource: "categories", pagination: { mode: "off" } });
  // ponytail: product counts computed client-side; backend should return productsCount per category.
  const { result: prodRes } = useList<Product>({ resource: "products", pagination: { mode: "off" } });
  const cats = catRes.data;
  const counts = new Map<string, number>();
  prodRes.data.forEach((p) => counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1));

  const { message } = App.useApp();
  const create = useModalForm<Category, never, Values>({
    resource: "categories",
    action: "create",
    syncWithLocation: false,
    onMutationSuccess: ({ data }) => {
      const err = (data as { imageError?: string }).imageError;
      if (err) message.warning(`Категория создана, но фото не загружено: ${err}`);
    },
  });
  const edit = useModalForm<Category, never, Values>({
    resource: "categories",
    action: "edit",
    syncWithLocation: false,
  });

  const rows = buildTree(cats, (c) => ({ ...c, key: c.id }));

  return (
    <List
      headerButtons={
        <Button type="primary" icon={<PlusOutlined />} onClick={() => create.show()}>
          Добавить категорию
        </Button>
      }
    >
      <Table
        key={cats.length} // remount once data arrives so defaultExpandAllRows applies
        dataSource={rows}
        loading={query.isLoading}
        rowKey="id"
        size="small"
        pagination={false}
        scroll={{ x: true }}
        expandable={{ defaultExpandAllRows: true, indentSize: 28 }}
        locale={{ emptyText: "Категорий пока нет" }}
        columns={[
          {
            // First column: the tree's expand icon and indent land here, so photo + name step right per level.
            title: "Название",
            dataIndex: "name",
            render: (name, c) => (
              <Space size={8}>
                <Avatar shape="square" size={c.parentId ? 24 : 32} src={c.imageUrl ?? undefined} icon={<PictureOutlined />} alt="" />
                <Link to={`/products?categoryId=${c.id}`} style={c.parentId ? undefined : { fontWeight: 600 }}>
                  {name}
                </Link>
              </Space>
            ),
          },
          {
            title: "Префикс",
            key: "skuPrefix",
            width: 90,
            render: (_, c) => (c.skuPrefix ? <Typography.Text code>{c.skuPrefix}</Typography.Text> : <Typography.Text type="secondary">—</Typography.Text>),
          },
          { title: "Уровень", key: "depth", width: 90, render: (_, c) => depthOf(cats, c.id) },
          { title: "Товаров", key: "count", width: 90, align: "right", render: (_, c) => <Link to={`/products?categoryId=${c.id}`}>{counts.get(c.id) ?? 0}</Link> },
          {
            title: "Действия",
            key: "actions",
            width: 110,
            render: (_, c) => {
              const hasChildren = cats.some((x) => x.parentId === c.id);
              const n = counts.get(c.id) ?? 0;
              const blocked = hasChildren
                ? "Нельзя удалить: есть подкатегории"
                : n
                  ? `Нельзя удалить: в категории товаров — ${n}. Перенесите их в другую категорию.`
                  : null;
              return (
                <Space>
                  <Tooltip title="Изменить">
                    <Button size="small" icon={<EditOutlined />} aria-label="Изменить" onClick={() => edit.show(c.id)} />
                  </Tooltip>
                  {blocked ? (
                    <Tooltip title={blocked}>
                      <Button size="small" icon={<DeleteOutlined />} aria-label={blocked} disabled />
                    </Tooltip>
                  ) : (
                    <Tooltip title="Удалить">
                      <DeleteButton
                        resource="categories"
                        recordItemId={c.id}
                        size="small"
                        hideText
                        aria-label="Удалить"
                        confirmTitle={`Удалить категорию «${c.name}»?`}
                        confirmOkText="Удалить"
                        confirmCancelText="Отмена"
                      />
                    </Tooltip>
                  )}
                </Space>
              );
            },
          },
        ]}
      />
      <CategoryModal title="Новая категория" formName="category-create" modalProps={create.modalProps} formProps={create.formProps} cats={cats} />
      <CategoryModal
        title="Изменить категорию"
        formName="category-edit"
        modalProps={edit.modalProps}
        formProps={edit.formProps}
        cats={cats}
        editingId={edit.id ? String(edit.id) : undefined}
      />
    </List>
  );
};
