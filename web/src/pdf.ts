// PDF.js: the same reader everywhere, even in the last browsers that work on Windows 7 (Chrome 109).
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
// One engine for all documents: starting a new one each time takes most of a second on an old computer.
let worker: pdfjs.PDFWorker | undefined;

export type Pdf = pdfjs.PDFDocumentProxy;
export type RenderTask = pdfjs.RenderTask;
/** Waits before giving up on an engine that no longer answers. Counted since its last sign of life. */
const PATIENCE = [15_000, 45_000];
/**
 * Reads an address of the application piece by piece, or a file the person has just chosen.
 * All documents share the engine: if it stops answering, a new one is started, otherwise nothing could be read until the next restart.
 */
export function openPdf(from: string | Blob) {
  let task: pdfjs.PDFDocumentLoadingTask | undefined;
  let given = false;
  const open = async (patience: number) => {
    const data =
      typeof from === "string"
        ? { url: from, disableStream: true, disableAutoFetch: true, rangeChunkSize: 512 * 1024 }
        : { data: await from.arrayBuffer() };
    if (given) throw new Error("closed");
    if (!worker || worker.destroyed) worker = new pdfjs.PDFWorker();
    const mine = worker;
    const t = pdfjs.getDocument({
      ...data,
      worker: mine,
      cMapUrl: "/pdf/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "/pdf/standard_fonts/",
      isEvalSupported: false,
    });
    task = t;
    let timer = 0;
    const silent = new Promise<null>((done) => {
      const wait = () => {
        clearTimeout(timer);
        timer = window.setTimeout(() => done(null), patience);
      };
      t.onProgress = wait;
      wait();
    });
    const pdf = await Promise.race([t.promise, silent]).finally(() => clearTimeout(timer));
    if (pdf || given) return pdf;
    t.promise.catch(() => {});
    if (worker === mine) worker = undefined;
    mine.destroy();
    return null;
  };
  return {
    promise: (async () => {
      for (const patience of PATIENCE) {
        const pdf = await open(patience);
        if (pdf) return pdf;
        if (given) break;
      }
      throw new Error("no answer");
    })(),
    destroy() {
      given = true;
      task?.destroy().catch(() => {});
    },
  };
}
