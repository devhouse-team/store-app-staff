import { Space, Tag } from "antd";
import { date } from "../../lib/format";

/** «с 01.12 до 31.12» plus an expired / not-started tag; shared by conditions and promo codes. */
export const period = (c: { startsAt: string | null; endsAt: string | null }) => {
  if (!c.startsAt && !c.endsAt) return "Бессрочно";
  const now = Date.now();
  const tag = c.endsAt && Date.parse(c.endsAt) < now ? <Tag>истекло</Tag>
    : c.startsAt && Date.parse(c.startsAt) > now ? <Tag color="blue">не началось</Tag> : null;
  return <Space size={4} wrap><span>{c.startsAt ? `с ${date(c.startsAt)}` : ""} {c.endsAt ? `до ${date(c.endsAt)}` : ""}</span>{tag}</Space>;
};
