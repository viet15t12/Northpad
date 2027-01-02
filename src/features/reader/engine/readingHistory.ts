/**
 * Engine-agnostic reading navigation history stack (for Alt+Left / Alt+Right
 * and toolbar Back / Forward buttons). Survives switching between paginated
 * and continuous scroll engines.
 */
export class ReadingHistory {
  private items: Array<string | number> = [];
  private index = -1;
  private listeners = new Set<() => void>();

  push(target: string | number) {
    const last = this.items[this.index];
    if (last === target) return;
    this.items[++this.index] = target;
    this.items.length = this.index + 1;
    this.emit();
  }

  replaceCurrent(target: string | number) {
    if (this.index < 0) {
      this.items[0] = target;
      this.index = 0;
      this.emit();
      return;
    }
    this.items[this.index] = target;
  }

  back(): string | number | null {
    if (this.index <= 0) return null;
    this.index -= 1;
    const target = this.items[this.index];
    this.emit();
    return target;
  }

  forward(): string | number | null {
    if (this.index >= this.items.length - 1) return null;
    this.index += 1;
    const target = this.items[this.index];
    this.emit();
    return target;
  }

  get canGoBack(): boolean {
    return this.index > 0;
  }

  get canGoForward(): boolean {
    return this.index < this.items.length - 1;
  }

  clear() {
    this.items = [];
    this.index = -1;
    this.emit();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
