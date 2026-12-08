import { DeleteButton, EditButton, List, useTable } from "@refinedev/antd";
import { useCreate, useList, useUpdateMany, type CrudFilter, type HttpError } from "@refinedev/core";
import { EyeInvisibleOutlined, EyeOutlined, FolderOutlined } from "@ant-design/icons";
import { Button, Form, Input, Modal, Select, Space, Table, Tag, Tooltip, TreeSelect, Typography, type InputRef } from "antd";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useCan } from "../../providers/auth";
import type { Category, Product } from "../../types";
import { tenge } from "../../lib/format";
import { catPath, categoryTreeData } from "../categories/tree";
import { VISIBILITY } from "./packs";

type Hidden = "all" | "visible" | "hidden";

// Empty row under the filtered list: name + артикул, Enter creates the product in the filtered category.
// No packs → no price → created hidden; the app's catalog skips it anyway, but its product card needs a pack.
const QuickAdd = ({ categoryId }: { categoryId: string }) => {
  const { mutate, mutation } = useCreate<Product>();
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<Product[]>([]);
  const nameRef = useRef<InputRef>(null);
  const submit = () => {
    if (mutation.isPending) return;
    if (!name.trim() || !sku.trim()) return setError("Укажите название и артикул");
    setError(null);
    mutate(
      {
        resource: "products",
        values: { name: name.trim(), sku: sku.trim(), categoryId, hidden: true, packs: [] },
        successNotification: false,
        errorNotification: false,
      },
      {
        onSuccess: ({ data }) => (setMade((m) => [data, ...m]), setName(""), setSku(""), nameRef.current?.focus()),
        onError: (e: HttpError) => setError(e.message), // e.g. 409 «Артикул, штрихкод или внешний код уже заняты»
      },
    );
  };
  const onKeyDown = (e: React.KeyboardEvent) => e.key === "Enter" && submit();
  return (
    <Space direction="vertical" size={4} style={{ width: "100%" }}>
      <Space wrap>
        <Input ref={nameRef} aria-label="Название нового товара" placeholder="Новый товар: название" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={onKeyDown} maxLength={200} style={{ width: 280, maxWidth: "100%" }} status={error ? "error" : undefined} />
        <Input aria-label="Артикул нового товара" placeholder="Артикул" value={sku} onChange={(e) => setSku(e.target.value)} onKeyDown={onKeyDown} maxLength={64} style={{ width: 140 }} status={error ? "error" : undefined} />
        <Button onClick={submit} loading={mutation.isPending}>Добавить</Button>
        <Typography.Text type="secondary">Enter — добавить. Товар создаётся скрытым, без цены.</Typography.Text>
      </Space>
      {error && <Typography.Text type="danger" role="alert">{error}</Typography.Text>}
      {made.length > 0 && (
        <Typography.Text type="secondary">
          Добавлены, нужна цена:{" "}
          {made.map((p, i) => (
            <span key={p.id}>{i > 0 && ", "}<Link to={`/products/${p.id}/edit`}>{p.name}</Link></span>
          ))}
        </Typography.Text>
      )}
    </Space>
  );
};

export const ProductList = () => {
  const { result: catRes } = useList<Category>({ resource: "categories", pagination: { mode: "off" } });
  const cats = catRes.data;
  // Category filter lives in the URL (?categoryId=) so the categories page can link here and Back keeps it.
  const [params, setParams] = useSearchParams();
  const categoryId = params.get("categoryId") ?? undefined;
  const { tableProps, setFilters } = useTable<Product>({
    syncWithLocation: false,
    pagination: { pageSize: 20 },
    filters: { initial: categoryId ? [{ field: "categoryId", operator: "eq", value: categoryId }] : [] },
  });
  const [q, setQ] = useState("");
  const [hidden, setHidden] = useState<Hidden>("all");
  const [selected, setSelected] = useState<React.Key[]>([]);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTo, setMoveTo] = useState<string>();
  const { mutate: updateMany, mutation: bulk } = useUpdateMany<Product>();
  const canWrite = useCan("catalog.write");
  const navigate = useNavigate();
  // No mouse (touch screens): dblclick is unreliable there, so a single tap opens the product.
  const touch = window.matchMedia("(hover: none)").matches;
  const openProduct = (id: string, newTab = false) => {
    const url = `/products/${id}/edit`;
    window.getSelection()?.removeAllRanges(); // drop the word the double click selected
    if (newTab) window.open(url, "_blank");
    else navigate(url);
  };

  const apply = (next: { q?: string; categoryId?: string | null; hidden?: Hidden }) => {
    const s = { q, categoryId, hidden, ...next };
    const f: CrudFilter[] = [];
    if (s.q?.trim())
      f.push({
        operator: "or",
        value: ["name", "sku", "barcode"].map((field) => ({ field, operator: "contains" as const, value: s.q!.trim() })),
      });
    if (s.categoryId) f.push({ field: "categoryId", operator: "eq", value: s.categoryId }); // server includes subcategories
    if (s.hidden !== "all") f.push({ field: "hidden", operator: "eq", value: s.hidden === "hidden" });
    setFilters(f, "replace");
  };
  // Also covers in-app navigation that only changes ?categoryId= (the page stays mounted).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => apply({ categoryId }), [categoryId]);
  const setCategoryId = (v?: string) =>
    setParams((p) => (v ? p.set("categoryId", v) : p.delete("categoryId"), p), { replace: true });

  const bulkUpdate = (values: Partial<Product>, done?: () => void) =>
    updateMany(
      { resource: "products", ids: selected as string[], values, successNotification: { type: "success", message: `Обновлено товаров: ${selected.length}` } },
      { onSuccess: () => (setSelected([]), done?.()) },
    );

  return (
    <List createButtonProps={{ children: "Добавить товар" }}>
      <Space wrap style={{ marginBottom: 12 }}>
        <Input.Search
          aria-label="Поиск по названию, артикулу или штрихкоду"
          placeholder="Название, артикул, штрихкод"
          allowClear
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onSearch={(v) => apply({ q: v })}
          style={{ width: 280, maxWidth: "100%" }}
        />
        <TreeSelect
          aria-label="Категория"
          placeholder="Все категории"
          allowClear
          treeDefaultExpandAll
          treeData={categoryTreeData(cats)}
          value={categoryId}
          onChange={(v) => setCategoryId(v)}
          style={{ width: 220, maxWidth: "100%" }}
        />
        <Select<Hidden>
          aria-label="Видимость"
          value={hidden}
          onChange={(v) => (setHidden(v), apply({ hidden: v }))}
          style={{ width: 160 }}
          options={[
            { value: "all", label: "Все товары" },
            { value: "visible", label: "Видимые" },
            { value: "hidden", label: "Скрытые" },
          ]}
        />
      </Space>

      {selected.length > 0 && (
        <Space wrap style={{ marginBottom: 12 }}>
          <Typography.Text>Выбрано: {selected.length}</Typography.Text>
          <Button icon={<EyeInvisibleOutlined />} loading={bulk.isPending} onClick={() => bulkUpdate({ hidden: true })}>
            Скрыть
          </Button>
          <Button icon={<EyeOutlined />} loading={bulk.isPending} onClick={() => bulkUpdate({ hidden: false })}>
            Показать
          </Button>
          <Button icon={<FolderOutlined />} onClick={() => setMoveOpen(true)}>
            Изменить категорию
          </Button>
          <Button type="link" onClick={() => setSelected([])}>
            Снять выбор
          </Button>
        </Space>
      )}

      <Table
        {...tableProps}
        rowKey="id"
        size="small"
        scroll={{ x: true }}
        rowSelection={{ selectedRowKeys: selected, onChange: setSelected, preserveSelectedRowKeys: true }}
        locale={{ emptyText: "Товары не найдены" }}
        summary={() =>
          categoryId && canWrite ? (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0} colSpan={6}>
                <QuickAdd key={categoryId} categoryId={categoryId} />
              </Table.Summary.Cell>
            </Table.Summary.Row>
          ) : null
        }
        columns={[
          {
            title: "Товар",
            dataIndex: "name",
            // Double click (Ctrl/Cmd: new tab), Enter when focused, or a tap on touch screens opens the product.
            // A single mouse click does nothing, so the name and артикул stay selectable.
            onCell: (p) => ({
              tabIndex: 0,
              title: "Двойной клик — открыть товар",
              style: { cursor: "pointer" },
              onDoubleClick: (e) => openProduct(p.id, e.ctrlKey || e.metaKey),
              onClick: touch ? () => openProduct(p.id) : undefined,
              onKeyDown: (e) => e.key === "Enter" && e.target === e.currentTarget && openProduct(p.id),
            }),
            render: (name, p) => (
              <Space direction="vertical" size={0}>
                <Typography.Text strong>{name}</Typography.Text>
                <Typography.Text type="secondary" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                  {[p.sku, p.barcode, p.brand].filter(Boolean).join(" · ")}
                </Typography.Text>
              </Space>
            ),
          },
          {
            title: "Категория",
            dataIndex: "categoryId",
            render: (id) => {
              const path = catPath(cats, id);
              return path ? <Tooltip title={path}><span style={{ whiteSpace: "nowrap" }}>{path.split(" / ").pop()}</span></Tooltip> : "—";
            },
          },
          {
            title: "Фасовки",
            dataIndex: "packs",
            render: (packs: Product["packs"]) => (
              <Space direction="vertical" size={0}>
                {!packs.length && <Tag color="red">нет цены</Tag>}
                {packs.map((p) => (
                  <span key={p.id} style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                    {p.label} · {p.retailPrice != null && `розн. ${tenge(p.retailPrice)}`}
                    {p.retailPrice != null && p.wholesalePrice != null && " · "}
                    {p.wholesalePrice != null && `опт ${tenge(p.wholesalePrice)}`}{" "}
                    <Tag bordered={false}>{VISIBILITY[p.visibility]}</Tag>
                  </span>
                ))}
              </Space>
            ),
          },
          {
            title: "Признаки",
            key: "flags",
            render: (_, p) => (
              <Space size={[0, 4]} wrap>
                {p.isWeighed && <Tag color="blue">весовой</Tag>}
                {p.isPerishable && <Tag color="orange">скоропорт</Tag>}
                {p.preorderAllowed && <Tag color="gold">предзаказ</Tag>}
                {p.hidden && <Tag icon={<EyeInvisibleOutlined />}>скрыт</Tag>}
              </Space>
            ),
          },
          {
            title: "Действия",
            key: "actions",
            fixed: "right",
            render: (_, p) => (
              <Space>
                <Tooltip title="Изменить">
                  <EditButton hideText size="small" recordItemId={p.id} aria-label="Изменить" />
                </Tooltip>
                <Tooltip title="Удалить">
                  <DeleteButton
                    hideText
                    size="small"
                    recordItemId={p.id}
                    aria-label="Удалить"
                    confirmTitle={`Удалить «${p.name}»?`}
                    confirmOkText="Удалить"
                    confirmCancelText="Отмена"
                  />
                </Tooltip>
              </Space>
            ),
          },
        ]}
      />

      <Modal
        title={`Изменить категорию (${selected.length})`}
        open={moveOpen}
        okText="Перенести"
        cancelText="Отмена"
        okButtonProps={{ disabled: !moveTo, loading: bulk.isPending }}
        onCancel={() => setMoveOpen(false)}
        onOk={() => bulkUpdate({ categoryId: moveTo }, () => (setMoveOpen(false), setMoveTo(undefined)))}
      >
        <Form layout="vertical">
          <Form.Item label="Новая категория" required>
            <TreeSelect treeData={categoryTreeData(cats)} treeDefaultExpandAll value={moveTo} onChange={setMoveTo} />
          </Form.Item>
        </Form>
      </Modal>
    </List>
  );
};
