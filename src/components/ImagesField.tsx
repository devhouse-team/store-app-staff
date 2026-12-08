import { ArrowLeftOutlined, DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { App, Button, Image, Space, Tag, Typography, Upload } from "antd";
import { useEffect, useState } from "react";
import type { ProductImage } from "../types";

type Item = ProductImage | File;
type Props = { value?: Item[]; onChange?: (v: Item[]) => void; maxMb: number; hint: string; alt: string };

const TYPES = ["image/jpeg", "image/png", "image/webp"];

const useSrc = (i: Item) => {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (!(i instanceof File)) return setSrc(i.url);
    const url = URL.createObjectURL(i);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [i]);
  return src;
};

type ThumbProps = { item: Item; cover: boolean; alt: string; onRemove: () => void; onLeft: () => void; drag: React.HTMLAttributes<HTMLDivElement> };
const Thumb = ({ item, cover, alt, onRemove, onLeft, drag }: ThumbProps) => (
  <div {...drag} draggable style={{ cursor: "grab", display: "flex", flexDirection: "column", alignItems: "center", gap: 2, ...drag.style }}>
    <Image src={useSrc(item)} width={96} height={96} style={{ objectFit: "cover" }} alt={alt} preview={false} draggable={false} />
    <Space size={4}>
      {cover ? (
        <Tag color="green" bordered={false}>Обложка</Tag>
      ) : (
        // keyboard path for the same reorder as drag-and-drop
        <Button size="small" type="text" icon={<ArrowLeftOutlined />} aria-label={`Переместить левее: ${alt}`} title="Левее" onClick={onLeft} />
      )}
      <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={`Удалить: ${alt}`} onClick={onRemove} />
    </Space>
  </div>
);

const move = <T,>(a: T[], from: number, to: number) => {
  const b = [...a];
  b.splice(to, 0, ...b.splice(from, 1));
  return b;
};

/** Several photos: kept ones ({key,url}) and newly picked Files, saved by the data provider. The first is the cover.
 *  Drag a thumbnail (or use its ← button) to reorder. */
export const ImagesField = ({ value = [], onChange, maxMb, hint, alt }: Props) => {
  const { message } = App.useApp();
  const [dragged, setDragged] = useState<number | null>(null);
  return (
    <Space direction="vertical" size={8}>
      <Space wrap align="start">
        {value.map((item, i) => (
          <Thumb
            key={item instanceof File ? `${item.name}-${item.lastModified}-${i}` : item.key}
            item={item}
            cover={i === 0}
            alt={`${alt} ${i + 1}`}
            onRemove={() => onChange?.(value.filter((x) => x !== item))}
            onLeft={() => onChange?.(move(value, i, i - 1))}
            drag={{
              onDragStart: (e) => ((e.dataTransfer.effectAllowed = "move"), setDragged(i)),
              onDragOver: (e) => dragged != null && e.preventDefault(),
              onDrop: (e) => (e.preventDefault(), dragged != null && dragged !== i && onChange?.(move(value, dragged, i)), setDragged(null)),
              onDragEnd: () => setDragged(null),
              style: { opacity: dragged === i ? 0.4 : 1 },
            }}
          />
        ))}
        <Upload
          accept={TYPES.join(",")}
          multiple
          showUploadList={false}
          // Called once per file of a multi-select; act on the whole batch once so no file is lost to a stale value.
          beforeUpload={(file, batch) => {
            if (file !== batch[0]) return false;
            const ok = batch.filter((f) => {
              if (!TYPES.includes(f.type)) return message.error(`${f.name}: поддерживаются JPEG, PNG и WebP`), false;
              if (f.size > maxMb * 1024 * 1024) return message.error(`${f.name}: файл больше ${maxMb} МБ`), false;
              return true;
            });
            if (ok.length) onChange?.([...value, ...ok]);
            return false;
          }}
        >
          <Button icon={<PlusOutlined />} style={{ width: 96, height: 96 }} aria-label="Добавить фото">
            Фото
          </Button>
        </Upload>
      </Space>
      <Typography.Text type="secondary">{hint}</Typography.Text>
    </Space>
  );
};
