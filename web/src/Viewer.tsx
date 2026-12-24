// Shows a document inside the application, whatever its kind: a stored one (address) or a file just chosen (Blob).

import { FileText, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { splitExt } from "../../shared/cote.ts";

export const loadPdfView = () => import("./PdfView.tsx");
const PdfView = lazy(loadPdfView);
/* The class names also serve as marks for the automatic checks. */
export const VIEW = "view flex min-h-0 min-w-0 flex-1 flex-col bg-muted";
const VIEW_BAR = "view-bar flex h-10 shrink-0 items-center gap-1 border-b bg-background pr-2 pl-4";
export const VIEW_PAGES = "view-pages min-h-0 flex-1 overflow-auto [scrollbar-gutter:stable]";
export const ZOOMS = [1, 1.35, 1.8, 2.5];

export function ViewBar({
  label,
  zoom,
  setZoom,
  turn,
  off,
}: {
  label: string;
  zoom: number;
  setZoom: (z: number) => void;
  turn: () => void;
  off?: boolean;
}) {
  return (
    <div className={VIEW_BAR}>
      <span aria-live="polite" className="flex-1 truncate tabular-nums">
        {label}
      </span>
      <Button type="button" variant="ghost" size="sm" onClick={() => setZoom(zoom - 1)} disabled={off || zoom === 0}>
        <ZoomOut />
        Réduire
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setZoom(zoom + 1)}
        disabled={off || zoom === ZOOMS.length - 1}
      >
        <ZoomIn />
        Agrandir
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={turn} disabled={off} title="Tourner la page d'un quart de tour">
        <RotateCw />
        Tourner
      </Button>
    </div>
  );
}

export const kindOf = (name: string): "pdf" | "image" | "text" | "video" | "audio" | "other" => {
  const ext = splitExt(name)[1].toLowerCase();
  return ext === ".pdf"
    ? "pdf"
    : /^\.(jpe?g|png|gif|webp|bmp)$/.test(ext)
      ? "image"
      : /^\.(txt|csv|json)$/.test(ext)
        ? "text"
        : /^\.(mp4|webm)$/.test(ext)
          ? "video"
          : /^\.(mp3|wav|ogg)$/.test(ext)
            ? "audio"
            : "other";
};

export function Viewer({
  name,
  from,
  missing,
  onPage,
}: {
  name: string;
  from: string | Blob;
  missing?: boolean;
  onPage?: (page: number, of: number) => void;
}) {
  const kind = kindOf(name);
  const local = typeof from !== "string";
  if (missing)
    return (
      <None>
        Le fichier de ce document est introuvable.
        <br />
        Ses informations sont gardées.
      </None>
    );
  if (local && from.size > 150e6)
    return (
      <None>
        Ce fichier est trop lourd pour être montré ici.
        <br />
        Il sera enregistré normalement.
      </None>
    );
  if (kind === "pdf")
    return (
      <Suspense
        fallback={
          <div className={VIEW}>
            <div className={VIEW_BAR}>
              <span>Ouverture du document…</span>
            </div>
          </div>
        }
      >
        <PdfView from={from} onPage={onPage} />
      </Suspense>
    );
  if (kind === "image") return <ImageView from={from} />;
  if (kind === "text") return <TextView from={from} />;
  if (!local && kind === "video")
    return (
      <div className={`${VIEW} items-center justify-center p-4`}>
        {/* biome-ignore lint/a11y/useMediaCaption: the document of someone else, without subtitles */}
        <video src={from} controls className="max-h-full max-w-full" />
      </div>
    );
  if (!local && kind === "audio")
    return (
      <div className={`${VIEW} items-center justify-center p-4`}>
        {/* biome-ignore lint/a11y/useMediaCaption: the document of someone else, without subtitles */}
        <audio src={from} controls />
      </div>
    );
  return (
    <None>
      {local ? (
        <>
          Ce type de fichier ne peut pas être montré ici.
          <br />
          Il sera enregistré normalement.
        </>
      ) : (
        <>
          Ce type de document ne se lit pas ici.
          <br />
          Cliquez sur <b>Télécharger</b> pour le lire dans son programme.
        </>
      )}
    </None>
  );
}

const None = ({ children }: { children: React.ReactNode }) => (
  <div className={`${VIEW} items-center justify-center gap-3 p-6 text-center text-muted-foreground`}>
    <FileText className="size-9 opacity-50" />
    <p>{children}</p>
  </div>
);

function useAddress(from: string | Blob) {
  const url = useMemo(() => (typeof from === "string" ? from : URL.createObjectURL(from)), [from]);
  useEffect(
    () => () => {
      if (typeof from !== "string") URL.revokeObjectURL(url);
    },
    [url],
  );
  return url;
}

function ImageView({ from }: { from: string | Blob }) {
  const src = useAddress(from);
  const [zoom, setZoom] = useState(0);
  const [turn, setTurn] = useState(0);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [bad, setBad] = useState(false);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!box) return;
    const o = new ResizeObserver(([e]) => setRoom({ w: e.contentRect.width, h: e.contentRect.height }));
    o.observe(box);
    return () => o.disconnect();
  }, [box]);
  const side = turn % 180 !== 0;
  const w = size ? (side ? size.h : size.w) : 1;
  const h = size ? (side ? size.w : size.h) : 1;
  // A scanned page fills the width, like a PDF; a small picture is not blown up.
  const k = Math.min(room.w / w, h > w ? 2 : room.h / h, 2) * ZOOMS[zoom];
  if (bad) return <None>Cette image ne peut pas être affichée ici.</None>;
  return (
    <div className={VIEW}>
      <ViewBar label="Image" zoom={zoom} setZoom={setZoom} turn={() => setTurn((turn + 90) % 360)} off={!size} />
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys must be able to scroll the document */}
      <div className={VIEW_PAGES} ref={setBox} role="region" tabIndex={0} aria-label="Image">
        <div className="relative mx-auto overflow-hidden" style={{ width: w * k, height: h * k }}>
          <img
            src={src}
            alt=""
            className="absolute top-1/2 left-1/2 max-w-none"
            onError={() => setBad(true)}
            onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={{
              width: (size?.w ?? 0) * k,
              height: (size?.h ?? 0) * k,
              transform: `translate(-50%, -50%) rotate(${turn}deg)`,
            }}
          />
        </div>
      </div>
    </div>
  );
}

function TextView({ from }: { from: string | Blob }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    readText(from).then(
      (t) => live && setText(t),
      () => live && setText("Ce texte ne peut pas être affiché ici."),
    );
    return () => {
      live = false;
    };
  }, [from]);
  return (
    <div className={VIEW}>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys must be able to scroll the document */}
      <div className={VIEW_PAGES} role="region" tabIndex={0} aria-label="Texte du document">
        <pre className="m-0 min-h-full bg-background px-6 py-5 font-sans leading-relaxed break-words whitespace-pre-wrap">
          {text}
        </pre>
      </div>
    </div>
  );
}
/** Old Windows text files are not in UTF-8: accents would show as "�". */
export async function readText(from: string | Blob): Promise<string> {
  const blob = typeof from === "string" ? await (await fetch(from)).blob() : from;
  const bytes = await blob.slice(0, 500_000).arrayBuffer();
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  return utf8.includes("�") ? new TextDecoder("windows-1252").decode(bytes) : utf8;
}
