// Quick-create row in the products table: type a name, Enter opens the create form with it prefilled
// (plus the filtered category). Nothing is saved here: артикул and категория are required in the form.
import { PlusOutlined } from "@ant-design/icons";
import { Input, type InputRef } from "antd";
import { createContext, useContext, useRef, useState, type HTMLAttributes } from "react";
import { useNavigate } from "react-router";

type Ctx = { show: boolean; empty: boolean; categoryId?: string; columns: number };
export const QuickCreateContext = createContext<Ctx>({ show: false, empty: false, columns: 1 });

const ProductQuickCreateRow = ({ categoryId, columns }: { categoryId?: string; columns: number }) => {
  const navigate = useNavigate();
  const ref = useRef<InputRef>(null);
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const fired = useRef(false); // double Enter → one navigation

  const submit = () => {
    const name = value.trim();
    if (name.length < 2) {
      setInvalid(true);
      setTimeout(() => setInvalid(false), 1000);
      return;
    }
    if (fired.current) return;
    fired.current = true;
    setValue("");
    navigate(`/products/create?name=${encodeURIComponent(name)}${categoryId ? `&category=${encodeURIComponent(categoryId)}` : ""}`);
  };

  return (
    <tr className="ant-table-row" onClick={() => ref.current?.focus()} style={{ cursor: "text" }}>
      <td className="ant-table-cell" />
      <td className="ant-table-cell" colSpan={columns - 1}>
        <Input
          ref={ref}
          variant="borderless"
          prefix={<PlusOutlined />}
          placeholder="Новый товар — введите название и нажмите Enter"
          aria-label="Новый товар: название"
          aria-invalid={invalid}
          status={invalid ? "error" : undefined}
          value={value}
          maxLength={200}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault(); // Shift/Ctrl+Enter too
              submit();
            } else if (e.key === "Escape") {
              setValue("");
              ref.current?.blur();
            }
          }}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text");
            if (!/[\r\n]/.test(text)) return;
            e.preventDefault(); // multi-line paste: only the first non-empty line
            const line = text.split(/\r?\n|\r/).find((l) => l.trim()) ?? "";
            const el = e.currentTarget;
            const [a, b] = [el.selectionStart ?? value.length, el.selectionEnd ?? value.length];
            setValue(value.slice(0, a) + line.trim() + value.slice(b));
          }}
          style={{ paddingInline: 0 }}
        />
      </td>
    </tr>
  );
};

/** Table body wrapper: the quick-create row last in <tbody>; with no rows it comes before the «пусто» message. */
export const QuickCreateBody = ({ children, ...props }: HTMLAttributes<HTMLTableSectionElement>) => {
  const { show, empty, categoryId, columns } = useContext(QuickCreateContext);
  // key: a new category starts a fresh row (also resets the double-Enter guard)
  const row = show ? <ProductQuickCreateRow key={categoryId ?? ""} categoryId={categoryId} columns={columns} /> : null;
  return (
    <tbody {...props}>
      {empty && row}
      {children}
      {!empty && row}
    </tbody>
  );
};
