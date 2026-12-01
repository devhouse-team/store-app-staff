import { UploadOutlined } from "@ant-design/icons";
import { App, Button, Image, Space, Typography, Upload } from "antd";
import { useEffect, useState } from "react";

type Props = {
  value?: string | File | null;
  onChange?: (v: File | null) => void;
  maxMb: number;
  hint: string;
  alt: string;
};

export const ImageField = ({ value, onChange, maxMb, hint, alt }: Props) => {
  const { message } = App.useApp();
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (!(value instanceof File)) return setSrc(value ?? undefined);
    const url = URL.createObjectURL(value);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);
  return (
    <Space align="start" wrap>
      {src ? <Image src={src} width={96} height={96} style={{ objectFit: "cover" }} alt={alt} /> : null}
      <Space direction="vertical" size={4}>
        <Upload
          accept="image/jpeg,image/png,image/webp"
          showUploadList={false}
          beforeUpload={(file) => {
            if (file.size > maxMb * 1024 * 1024) {
              message.error(`Файл больше ${maxMb} МБ`);
              return Upload.LIST_IGNORE;
            }
            onChange?.(file);
            return false;
          }}
        >
          <Button icon={<UploadOutlined />}>{value ? "Заменить фото" : "Загрузить фото"}</Button>
        </Upload>
        {value ? (
          <Button size="small" type="link" danger onClick={() => onChange?.(null)} style={{ padding: 0 }}>
            Удалить фото
          </Button>
        ) : null}
        <Typography.Text type="secondary">{hint}</Typography.Text>
      </Space>
    </Space>
  );
};
