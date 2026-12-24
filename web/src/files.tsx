// How a file is named and shown, wherever it appears.
import {
  File,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  type LucideIcon,
  Presentation,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { splitExt } from "../../shared/cote.ts";
import { type Doc, longDate, plain } from "./api.ts";

export const docTitle = (d: Pick<Doc, "name" | "objet" | "cote" | "date">) =>
  d.objet ||
  (d.cote ? `Document n° ${d.cote.num} du ${longDate(d.date ?? `${d.cote.y}-${d.cote.m}-${d.cote.d}`)}` : splitExt(d.name)[0]);

const KINDS: [RegExp, LucideIcon, string, string][] = [
  [/^pdf$/, FileText, "bg-red-50 text-red-600", "PDF"],
  [/^(docx?|odt|rtf)$/, FileText, "bg-blue-50 text-blue-600", "Word"],
  [/^(xlsx?|ods|csv)$/, FileSpreadsheet, "bg-green-50 text-green-600", "Excel"],
  [/^pptx?$/, Presentation, "bg-amber-50 text-amber-600", "PowerPoint"],
  [/^(jpe?g|png|gif|webp|bmp|tiff?)$/, FileImage, "bg-violet-50 text-violet-600", "Image"],
  [/^(mp4|webm)$/, FileVideo, "bg-muted text-muted-foreground", "Vidéo"],
  [/^(mp3|wav|ogg)$/, FileAudio, "bg-muted text-muted-foreground", "Son"],
  [/^(zip|rar|7z)$/, FileArchive, "bg-muted text-muted-foreground", "Archive"],
];
const kind = (name: string) => {
  const ext = splitExt(name)[1].slice(1).toLowerCase();
  return (
    KINDS.find(([re]) => re.test(ext)) ??
    ([/./, File, "bg-muted text-muted-foreground", ext ? ext.toUpperCase() : "Fichier"] as const)
  );
};
export const kindName = (name: string) => kind(name)[3];
export function FileIcon({ name, className }: { name: string; className?: string }) {
  const [, Icon, look, label] = kind(name);
  return (
    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-md", look, className)} title={label}>
      <Icon className="size-4" />
    </span>
  );
}

/** The text with the searched words highlighted, whatever their accents. */
export function Highlight({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return text;
  const from: number[] = [];
  let flat = "";
  [...text].reduce((at, ch) => {
    for (const c of plain(ch)) {
      flat += c;
      from.push(at);
    }
    return at + ch.length;
  }, 0);
  from.push(text.length);
  const on = new Set<number>();
  for (const w of words)
    for (let i = flat.indexOf(w); i >= 0; i = flat.indexOf(w, i + 1)) {
      let end = i + w.length;
      if (/[sx]/.test(flat[end] ?? "") && !/\p{L}/u.test(flat[end + 1] ?? "")) end++; // plural
      for (let k = from[i]; k < from[end]; k++) on.add(k);
    }
  if (!on.size) return text;
  const parts: React.ReactNode[] = [];
  for (let i = 0; i < text.length; ) {
    const hit = on.has(i);
    let j = i;
    while (j < text.length && on.has(j) === hit) j++;
    parts.push(hit ? <mark key={i}>{text.slice(i, j)}</mark> : text.slice(i, j));
    i = j;
  }
  return <>{parts}</>;
}
