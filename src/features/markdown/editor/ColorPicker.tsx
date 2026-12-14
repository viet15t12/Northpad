// Bảng màu chữ (`<span style="color:...">`) và màu nền (`<mark style="background-color:...">`) — P1 (mục 3.7.1).

export interface ColorPickerProps {
  mode: "text" | "highlight";
  onSelect: (color: string | null) => void;
}

export function ColorPicker({ mode, onSelect }: ColorPickerProps) {
  void mode;
  void onSelect;
  return null;
}

