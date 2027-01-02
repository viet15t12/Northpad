declare module "foliate-js/view.js" {
  export class View extends HTMLElement {
    book: unknown;
    renderer: unknown;
    isFixedLayout: boolean;
    lastLocation: unknown;
    open(book: File | string): Promise<void>;
    close(): void;
    init(options: { lastLocation?: string; showTextStart?: boolean }): Promise<void>;
    goTo(target: string | number): Promise<unknown>;
    goToFraction(fraction: number): Promise<unknown>;
    prev(distance?: number): Promise<void>;
    next(distance?: number): Promise<void>;
    getCFI(index: number, range: Range): string;
    addAnnotation(
      annotation: {
        value: string;
        color?: string;
        style?: "highlight" | "underline" | "squiggly";
        id?: string;
      },
      remove?: boolean,
    ): Promise<{ index: number; label: string } | undefined>;
    deleteAnnotation(annotation: { value: string }): Promise<unknown>;
  }
}

declare module "foliate-js/overlayer.js" {
  export type OverlayerDrawFn = (
    rects: DOMRectList | DOMRect[],
    options?: { color?: string; width?: number; writingMode?: string },
  ) => SVGElement;

  export class Overlayer {
    element: SVGElement;
    add(
      key: string,
      range: Range,
      draw: OverlayerDrawFn,
      options?: { color?: string; width?: number; writingMode?: string },
    ): void;
    remove(key: string): void;
    redraw(): void;
    hitTest(event: { x: number; y: number }): [string, Range] | [];
    static highlight: OverlayerDrawFn;
    static underline: OverlayerDrawFn;
    static squiggly: OverlayerDrawFn;
    static strikethrough: OverlayerDrawFn;
    static outline: OverlayerDrawFn;
  }
}

declare module "foliate-js/epubcfi.js" {
  export const isCFI: RegExp;
  export function joinIndir(...parts: string[]): string;
  export function parse(cfi: string): unknown;
  export function fromRange(range: Range, filter?: (node: Node) => number): string;
  export function toRange(doc: Document, parts: unknown, filter?: (node: Node) => number): Range;
  export const fake: {
    fromIndex(index: number): string;
    toIndex(parts: unknown): number;
  };
}

declare module "foliate-js/text-walker.js" {
  export const textWalker: unknown;
}

declare module "foliate-js/search.js" {
  export function searchMatcher(
    walker: unknown,
    opts?: {
      defaultLocale?: string;
      matchCase?: boolean;
      matchWholeWords?: boolean;
      matchDiacritics?: boolean;
    },
  ): (
    doc: Document,
    query: string,
  ) => Generator<{
    range: Range;
    excerpt: { pre: string; match: string; post: string };
  }>;
}

declare module "foliate-js/progress.js" {
  export class SectionProgress {
    sectionFractions: number[];
    constructor(
      sections: Array<{ size?: number; linear?: string }>,
      sizePerLoc: number,
      sizePerTimeUnit: number,
    );
    getProgress(
      index: number,
      fractionInSection: number,
      pageFraction?: number,
    ): {
      fraction: number;
      section: { current: number; total: number };
      location: { current: number; next: number; total: number };
      time: { section: number; total: number };
    };
    getSection(fraction: number): [number, number];
  }

  export class TOCProgress {
    init(opts: {
      toc: unknown[];
      ids: Array<string | undefined>;
      splitHref: (href: string) => [string, string | null];
      getFragment: (doc: Document, id: string) => Element | null;
    }): Promise<void>;
    getProgress(index: number, range?: Range): { label: string; href: string } | null;
  }
}

