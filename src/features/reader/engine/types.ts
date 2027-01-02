import type {
  FoliateAnnotation,
  FoliateRelocateDetail,
  FoliateTocItem,
} from "@/features/reader/foliate";
import type { EffectiveLayout } from "@/features/reader/readerLayout";
import type { ReaderSettings } from "@/store/useAppStore";

export interface ReaderEngineLocation {
  cfi: string | null;
  fraction: number;
  tocItem: FoliateTocItem | null;
  location: {
    current: number;
    total: number;
  } | null;
}

export interface ReaderSectionLoadEvent {
  doc: Document;
  index: number;
}

export interface ReaderEngineCallbacks {
  onRelocate: (detail: FoliateRelocateDetail) => void;
  onSectionLoad: (event: ReaderSectionLoadEvent) => (() => void) | void;
}

export interface ReaderEngineHandle {
  goTo(target: string | number): Promise<unknown>;
  goToFraction(fraction: number): Promise<unknown>;
  next(): Promise<void>;
  prev(): Promise<void>;
  getLocation(): ReaderEngineLocation | null;
  applySettings(
    settings: ReaderSettings,
    effective: EffectiveLayout,
    fontFaceCss: string,
  ): void;
  addOverlay(annotation: FoliateAnnotation): Promise<unknown>;
  removeOverlay(annotation: FoliateAnnotation): Promise<unknown>;
  destroy(): void;
}
