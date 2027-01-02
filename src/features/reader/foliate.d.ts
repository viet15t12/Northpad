export interface FoliateAnnotation {
  /** Optional isolated overlay key (e.g. search-all:/search-active:) so search never collides with user highlights */
  key?: string;
  value: string;
  color?: string;
  style?: "highlight" | "underline" | "squiggly";
  id?: string;
}

export interface FoliateDrawAnnotationDetail {
  draw: (
    func: (
      rects: DOMRectList | DOMRect[],
      options?: { color?: string; width?: number; writingMode?: string },
    ) => SVGElement,
    opts?: { color?: string; width?: number },
  ) => void;
  annotation: FoliateAnnotation;
  doc: Document;
  range: Range;
}

export interface FoliateShowAnnotationDetail {
  value: string;
  index: number;
  range: Range;
}

export interface FoliateTocItem {
  label: string;
  href: string;
  subitems?: FoliateTocItem[] | null;
}

export interface FoliateBookSection {
  id?: string;
  cfi?: string;
  linear?: string;
  size?: number;
  load?: () => Promise<string>;
  unload?: () => void;
  createDocument?: () => Promise<Document>;
  resolveHref?: (href: string) => string;
}

export interface FoliateBook {
  toc?: FoliateTocItem[] | null;
  pageList?: FoliateTocItem[] | null;
  dir?: string;
  metadata?: {
    title?: string | Record<string, string>;
    author?: unknown;
    language?: string | string[];
  };
  sections?: FoliateBookSection[];
  isExternal?: (href: string) => boolean;
  resolveHref?: (href: string) => {
    index: number;
    anchor?: (doc: Document) => Range | Element;
  } | null;
  splitTOCHref?: (href: string) => [string, string | null];
  getTOCFragment?: (doc: Document, id: string) => Element | null;
  resolveCFI?: (cfi: string) => {
    index: number;
    anchor: (doc: Document) => Range | Element;
  };
}

export interface FoliateRendererContent {
  index: number;
  doc: Document;
  overlayer?: {
    add(
      key: string,
      range: Range,
      draw: (
        rects: DOMRectList | DOMRect[],
        options?: { color?: string; width?: number; writingMode?: string },
      ) => SVGElement,
      options?: { color?: string; width?: number },
    ): void;
    remove(key: string): void;
    redraw(): void;
  };
}

export interface FoliateRenderer extends HTMLElement {
  setStyles?(styles: string | [string, string]): void;
  goTo?(target: unknown): Promise<void>;
  next?(distance?: number): Promise<void>;
  prev?(distance?: number): Promise<void>;
  getContents?(): FoliateRendererContent[];
}

export interface FoliateRelocateDetail {
  fraction?: number;
  cfi?: string;
  tocItem?: FoliateTocItem | null;
  pageItem?: { label?: string } | null;
  location?: {
    current?: number;
    next?: number;
    total?: number;
  };
  section?: {
    current?: number;
    total?: number;
  };
}

export interface FoliateSearchExcerpt {
  pre: string;
  match: string;
  post: string;
}

export interface FoliateSearchSubitem {
  cfi: string;
  excerpt: FoliateSearchExcerpt;
}

export type FoliateSearchYield =
  | "done"
  | { progress: number }
  | { label: string; subitems: FoliateSearchSubitem[] };

export interface FoliateHistory extends EventTarget {
  canGoBack: boolean;
  canGoForward: boolean;
  back(): void;
  forward(): void;
}

export interface FoliateViewElement extends HTMLElement {
  book: FoliateBook | null;
  renderer: FoliateRenderer | null;
  isFixedLayout: boolean;
  lastLocation: FoliateRelocateDetail | null;
  history: FoliateHistory;
  open(book: File | string): Promise<void>;
  close(): void;
  init(options: { lastLocation?: string; showTextStart?: boolean }): Promise<void>;
  goTo(target: string | number): Promise<unknown>;
  goToFraction(fraction: number): Promise<unknown>;
  prev(distance?: number): Promise<void>;
  next(distance?: number): Promise<void>;
  goLeft(): Promise<void>;
  goRight(): Promise<void>;
  getSectionFractions(): number[];
  getProgressOf(
    index: number,
    range?: Range,
  ): { tocItem?: FoliateTocItem | null; pageItem?: unknown };
  getTOCItemOf(target: number): Promise<FoliateTocItem | null>;
  getCFI(index: number, range: Range): string;
  resolveCFI(cfi: string): unknown;
  addAnnotation(
    annotation: FoliateAnnotation,
    remove?: boolean,
  ): Promise<{ index: number; label: string } | undefined>;
  deleteAnnotation(annotation: FoliateAnnotation): Promise<unknown>;
  search(opts: {
    query: string;
    matchCase?: boolean;
    matchWholeWords?: boolean;
    matchDiacritics?: boolean;
    draw?: (
      rects: DOMRectList | DOMRect[],
      options?: { color?: string; width?: number },
    ) => SVGElement;
    drawOptions?: { color?: string; width?: number };
  }): AsyncGenerator<FoliateSearchYield, void, unknown>;
  clearSearch(): void;
}

declare global {
  namespace React {
    namespace JSX {
      interface IntrinsicElements {
        "foliate-view": React.DetailedHTMLProps<
          React.HTMLAttributes<FoliateViewElement>,
          FoliateViewElement
        >;
      }
    }
  }
}
