// Lưới chọn kích thước bảng kiểu MS Word (tối đa 10×8) + hộp thoại Chèn bảng — P1 (mục 3.7.2).

export interface TableInsertConfig {
  rows: number;
  cols: number;
  hasHeader: boolean;
}

export interface TableGridPickerProps {
  onInsert: (config: TableInsertConfig) => void;
}

export function TableGridPicker({ onInsert }: TableGridPickerProps) {
  void onInsert;
  return null;
}

