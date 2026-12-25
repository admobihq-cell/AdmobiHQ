const BASE = "https://unpkg.com/pdfjs-dist@3.11.174/legacy/build"

/**
 * A page that draws a PDF with pdf.js, because Android's WebView can't open one. The version is pinned and
 * both scripts are checked against their hashes. The worker is fetched first: a page can't start one from
 * another site, and that's also the only way to check its hash.
 */
export const buildPdfHtml = (base64: string) => `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5">
<style>
  body { margin: 0; padding: 12px; background: #e7e5e0; font: 15px system-ui, sans-serif; color: #57534e; }
  canvas { display: block; width: 100%; background: #fff; margin-bottom: 12px; border-radius: 4px; }
  p { text-align: center; padding: 40px 20px; }
</style></head><body><p id="note" role="status">Drawing the document…</p>
<script src="${BASE}/pdf.min.js" integrity="sha384-OemFRmhjDZwhIKuUld0HJozkF2YErsgDaCL41trxGQZt4/WgnopJQqQl2DvDZ07Z" crossorigin="anonymous"></script>
<script>
(async () => {
  const note = document.getElementById("note")
  try {
    const worker = await fetch("${BASE}/pdf.worker.min.js", { integrity: "sha384-sS8B4COeBqzQV9DaPpp5cbpF+xz2jPcFbN3L8FL3/dx0RMC6WLUwTUOFm0iFb1lw" })
    pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(await worker.blob())
    const data = Uint8Array.from(atob("${base64}"), (c) => c.charCodeAt(0))
    const pdf = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const width = document.body.clientWidth - 24
      const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * Math.min(3, (window.devicePixelRatio || 1) * 1.5) })
      const canvas = document.createElement("canvas")
      canvas.width = viewport.width
      canvas.height = viewport.height
      canvas.setAttribute("role", "img")
      canvas.setAttribute("aria-label", "Page " + i + " of " + pdf.numPages)
      await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise
      document.body.appendChild(canvas)
    }
    note.remove()
  } catch (e) {
    note.textContent = "The preview couldn't be drawn. Check your connection and try again."
  }
})()
</script></body></html>`
