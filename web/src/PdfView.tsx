import { type RefObject, useEffect, useRef, useState } from "react";
import { openPdf, type Pdf, type RenderTask } from "./pdf.ts";
import { VIEW, VIEW_PAGES, ViewBar, ZOOMS } from "./Viewer.tsx";

/** Height of an A4 sheet compared to its width, until the real size is known. */
const A4 = Math.SQRT2;

export default function PdfView({ from, onPage }: { from: string | Blob; onPage?: (page: number, of: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<Pdf | null>(null);
  const [ratio, setRatio] = useState(A4);
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(0);
  const [turn, setTurn] = useState(0);
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(1);

  useEffect(() => {
    let live = true;
    let task: ReturnType<typeof openPdf> | undefined;
    (async () => {
      task = openPdf(from);
      const d = await task.promise;
      const v = (await d.getPage(1)).getViewport({ scale: 1 });
      if (live) {
        setRatio(v.height / v.width);
        setPdf(d);
      }
    })().catch(
      (e) =>
        live &&
        setError(
          e?.name === "PasswordException"
            ? "Ce document est protégé par un mot de passe."
            : "Ce document ne peut pas être affiché ici.",
        ),
    );
    return () => {
      live = false;
      task?.destroy();
    };
  }, [from]);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    if (box.current) o.observe(box.current);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    if (pdf) onPage?.(page, pdf.numPages);
  }, [pdf, page]);
  const scrolled = () => {
    const b = box.current;
    if (!b) return;
    const middle = b.scrollTop + b.clientHeight / 2;
    const pages = [...b.children] as HTMLElement[];
    setPage(Math.max(1, pages.findIndex((p) => p.offsetTop - b.offsetTop + p.offsetHeight >= middle) + 1));
  };
  /** Keeps the same spot of the page in the middle of the screen. */
  const change = (to: number) => {
    const b = box.current;
    if (!b) return;
    const k = ZOOMS[to] / ZOOMS[zoom];
    const top = (b.scrollTop + b.clientHeight / 2) * k - b.clientHeight / 2;
    const left = (b.scrollLeft + b.clientWidth / 2) * k - b.clientWidth / 2;
    setZoom(to);
    requestAnimationFrame(() => {
      b.scrollTo(left, top);
      return scrolled();
    });
  };
  const rotate = () => {
    const at = page - 1;
    setTurn((turn + 90) % 360);
    requestAnimationFrame(() => requestAnimationFrame(() => box.current?.children[at]?.scrollIntoView({ block: "start" })));
  };

  return (
    <div className={VIEW}>
      <ViewBar
        label={pdf ? `Page ${page} sur ${pdf.numPages}` : error ? "" : "Ouverture du document…"}
        zoom={zoom}
        setZoom={change}
        turn={rotate}
        off={!pdf}
      />
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys must be able to scroll the document */}
      <div className={VIEW_PAGES} ref={box} onScroll={scrolled} role="region" tabIndex={0} aria-label="Pages du document">
        {error && (
          <p className="px-6 py-12 text-center text-muted-foreground">
            {error}
            {typeof from === "string" && (
              <>
                <br />
                Cliquez sur <b>Ouvrir</b> pour le lire.
              </>
            )}
          </p>
        )}
        {pdf &&
          width > 0 &&
          Array.from({ length: pdf.numPages }, (_, i) => i + 1).map((n) => (
            <Page key={n} pdf={pdf} n={n} width={Math.floor(width * ZOOMS[zoom])} turn={turn} ratio={ratio} root={box} />
          ))}
      </div>
    </div>
  );
}

/** Only the pages near the visible part are drawn, so a 300-page scan does not fill the memory of an old computer. */
function Page({
  pdf,
  n,
  width,
  turn,
  ratio,
  root,
}: {
  pdf: Pdf;
  n: number;
  width: number;
  turn: number;
  ratio: number;
  root: RefObject<HTMLDivElement | null>;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [own, setOwn] = useState(ratio);
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: root.current, rootMargin: "700px" });
    if (holder.current) o.observe(holder.current);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    const c = canvas.current;
    const paint = c?.getContext("2d");
    if (!near || !c || !paint) return;
    let live = true;
    let task: RenderTask | undefined;
    (async () => {
      const p = await pdf.getPage(n);
      if (!live) return;
      const straight = p.getViewport({ scale: 1 });
      setOwn(straight.height / straight.width);
      const rotation = (p.rotate + turn) % 360;
      const base = p.getViewport({ scale: 1, rotation });
      const sharp = Math.min(window.devicePixelRatio || 1, 2);
      const scale = Math.min((width * sharp) / base.width, Math.sqrt(16e6 / (base.width * base.height)));
      const viewport = p.getViewport({ scale, rotation });
      c.width = Math.floor(viewport.width);
      c.height = Math.floor(viewport.height);
      task = p.render({ canvasContext: paint, viewport });
      await task.promise;
    })().catch(() => {});
    return () => {
      live = false;
      task?.cancel();
      c.width = 0;
      c.height = 0;
    };
  }, [near, width, turn]);
  return (
    <div
      ref={holder}
      className="view-page mx-auto mb-2 border-b bg-white"
      style={{ width, height: Math.round(width * (turn % 180 ? 1 / own : own)) }}
    >
      <canvas ref={canvas} className="block size-full" role="img" aria-label={`Page ${n}`} />
    </div>
  );
}
