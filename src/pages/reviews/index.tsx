import { useMany, useOne, useUpdate, type HttpError } from "@refinedev/core";
import { List, useTable } from "@refinedev/antd";
import { Button, Empty, Rate, Segmented, Space, Table, Tag, Typography } from "antd";
import { useState } from "react";
import { Link } from "react-router";
import type { Product, Settings } from "../../types";
import { dateTime } from "../../lib/format";

type ReviewStatus = "published" | "pending" | "hidden";

interface Review {
  id: string;
  productId: string;
  customerId: string;
  orderId: string | null;
  authorName: string;
  rating: number;
  text: string | null;
  status: ReviewStatus;
  createdAt: string;
}

type Tab = ReviewStatus | "all";

const STATUS: Record<ReviewStatus, { label: string; color: string }> = {
  pending: { label: "На модерации", color: "orange" },
  published: { label: "Опубликован", color: "green" },
  hidden: { label: "Скрыт", color: "default" },
};

export const ReviewList = () => {
  const [tab, setTab] = useState<Tab>("pending");
  const { tableProps, setFilters } = useTable<Review, HttpError>({
    syncWithLocation: false,
    filters: { initial: [{ field: "status", operator: "eq", value: "pending" }] },
  });
  const rows = tableProps.dataSource ?? [];
  const { result: products } = useMany<Product>({
    resource: "products",
    ids: [...new Set(rows.map((r) => r.productId))],
    queryOptions: { enabled: rows.length > 0 },
    errorNotification: false, // falls back to «Товар #id»
  });
  const productName = (id: string) => products?.data.find((p) => p.id === id)?.name ?? `Товар #${id}`;
  // Spec §10: premoderation is off by default — new reviews are published at once.
  const { result: settings } = useOne<Settings & { reviewsPremoderation?: boolean | null }>({ resource: "settings", id: "main", errorNotification: false });
  const premoderation = !!settings?.reviewsPremoderation;
  const { mutate: update, mutation: { isPending, variables } } = useUpdate<Review, HttpError, { status: ReviewStatus }>();

  const setStatus = (r: Review, status: ReviewStatus) =>
    update({
      resource: "reviews", id: r.id, values: { status },
      successNotification: { type: "success", message: status === "published" ? "Отзыв опубликован" : "Отзыв скрыт" },
    });

  const empty =
    tab === "pending"
      ? premoderation ? "Новых отзывов на модерации нет" : "Премодерация выключена: новые отзывы публикуются сразу. Включить её можно в настройках."
      : tab === "published" ? "Опубликованных отзывов нет"
      : tab === "hidden" ? "Скрытых отзывов нет" : "Отзывов пока нет";

  return (
    <List>
      <Space direction="vertical" size="middle" style={{ width: "100%" }}>
        <Segmented<Tab>
          value={tab}
          onChange={(v) => {
            setTab(v);
            setFilters([{ field: "status", operator: "eq", value: v === "all" ? undefined : v }], "replace");
          }}
          options={[
            { value: "pending", label: "На модерации" },
            { value: "published", label: "Опубликованы" },
            { value: "hidden", label: "Скрытые" },
            { value: "all", label: "Все" },
          ]}
        />
        <Table {...tableProps} rowKey="id" size="small" scroll={{ x: true }} locale={{ emptyText: <Empty description={empty} /> }}>
          <Table.Column<Review> dataIndex="rating" title="Оценка" render={(v: number) => (
            <Rate disabled value={v} style={{ fontSize: 14, whiteSpace: "nowrap" }} aria-label={`Оценка ${v} из 5`} />
          )} />
          <Table.Column<Review> dataIndex="text" title="Отзыв" render={(v: string | null) =>
            v ? <Typography.Paragraph style={{ margin: 0, maxWidth: 420 }} ellipsis={{ rows: 3, expandable: true, symbol: "ещё" }}>{v}</Typography.Paragraph>
              : <Typography.Text type="secondary">Без текста</Typography.Text>} />
          <Table.Column<Review> dataIndex="authorName" title="Автор" render={(v: string, r) => <Link to={`/customers/${r.customerId}`}>{v}</Link>} />
          <Table.Column<Review> dataIndex="productId" title="Товар" render={(v: string) => <Link to={`/products/${v}/edit`}>{productName(v)}</Link>} />
          <Table.Column<Review> dataIndex="orderId" title="Заказ" render={(v: string | null) => (v ? <Link to={`/orders/${v}`}>Открыть</Link> : "—")} />
          <Table.Column<Review> dataIndex="createdAt" title="Дата" render={dateTime} />
          {tab === "all" && (
            <Table.Column<Review> dataIndex="status" title="Статус" render={(v: ReviewStatus) => <Tag color={STATUS[v].color}>{STATUS[v].label}</Tag>} />
          )}
          <Table.Column<Review> title="Действия" render={(_, r) => {
            const busy = isPending && variables?.id === r.id;
            return (
              <Space>
                {r.status !== "published" && (
                  <Button size="small" type="primary" loading={busy && variables?.values?.status === "published"} onClick={() => setStatus(r, "published")}>
                    Опубликовать
                  </Button>
                )}
                {r.status !== "hidden" && (
                  <Button size="small" loading={busy && variables?.values?.status === "hidden"} onClick={() => setStatus(r, "hidden")}>
                    Скрыть
                  </Button>
                )}
              </Space>
            );
          }} />
        </Table>
      </Space>
    </List>
  );
};
