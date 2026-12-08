import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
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

const Thumb = ({ item, cover, alt, onRemove }: { item: Item; cover: boolean; alt: string; onRemove: () => void }) => (
  <Space direction="vertical" size={2} align="center">
    <Image src={useSrc(item)} width={96} height={96} style={{ objectFit: "cover" }} alt={alt} />
    <Space size={4}>
      {cover ? <Tag color="green" bordered={false}>Обложка</Tag> : null}
      <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={`Удалить: ${alt}`} onClick={onRemove} />
    </Space>
  </Space>
);

/** Several photos: kept ones ({key,url}) and newly picked Files, saved by the data provider. The first is the cover. */
export const ImagesField = ({ value = [], onChange, maxMb, hint, alt }: Props) => {
  const { message } = App.useApp();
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
