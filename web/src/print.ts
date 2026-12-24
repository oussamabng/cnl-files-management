// Printing: the pages are drawn here, so that the result is the same whatever the browser and its PDF reader.
import { openPdf } from "./pdf.ts";
import { kindOf, readText } from "./Viewer.tsx";

/**
 * Draws the wanted pages, then opens the print window of the computer.
 * Answers "" when all went well (or the person gave up), otherwise what to tell them.
 */
export async function printDocument(
  name: string,
  src: string,
  pages: number[] | null,
  step: (n: number, of: number) => void,
  stopped: () => boolean,
): Promise<string> {
  const paper = document.createElement("div");
  paper.id = "print";
  const urls: string[] = [];
  const sheet = async (address: string) => {
    const img = new Image();
    img.src = address;
    await new Promise<unknown>((ok, no) => {
      img.onload = ok;
      img.onerror = no;
    });
    const page = document.createElement("div");
    page.append(img);
    paper.append(page);
  };
  try {
    const kind = kindOf(name);
    if (kind === "image") await sheet(src);
    else if (kind === "text") {
      const pre = document.createElement("pre");
      pre.textContent = await readText(src);
      paper.append(pre);
    } else {
      const task = openPdf(src);
      try {
        const pdf = await task.promise;
        const list = (pages ?? Array.from({ length: pdf.numPages }, (_, i) => i + 1)).filter((n) => n >= 1 && n <= pdf.numPages);
        const dots = list.length > 20 ? 150 : 200;
        const canvas = document.createElement("canvas");
        const paint = canvas.getContext("2d");
        if (!paint) throw new Error("no canvas");
        for (const [i, n] of list.entries()) {
          if (stopped()) return "";
          step(i, list.length);
          const p = await pdf.getPage(n);
          const base = p.getViewport({ scale: 1 });
          // A wide page is turned, to fill the sheet of paper.
          const rotation = (p.rotate + (base.width > base.height ? 90 : 0)) % 360;
          const viewport = p.getViewport({ scale: Math.min(dots / 72, Math.sqrt(16e6 / (base.width * base.height))), rotation });
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          await p.render({ canvasContext: paint, viewport, intent: "print" }).promise;
          const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.92));
          if (!blob) throw new Error("no image");
          urls.push(URL.createObjectURL(blob));
          await sheet(urls[urls.length - 1]);
          p.cleanup();
        }
        canvas.width = 0;
        canvas.height = 0;
      } finally {
        task.destroy();
      }
    }
    if (stopped()) return "";
    step(1, 1);
    document.body.append(paper);
    window.print();
    return "";
  } catch (e) {
    console.error(e);
    return "Ce document ne peut pas être imprimé d'ici. Cliquez sur « Ouvrir », puis imprimez-le depuis son programme.";
  } finally {
    paper.remove();
    urls.forEach(URL.revokeObjectURL);
  }
}
