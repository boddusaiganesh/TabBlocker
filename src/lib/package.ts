// Zips the real extension sources in the browser, so the download can never drift from the repo.
import { strToU8, zipSync, type Zippable } from "fflate";

const text = import.meta.glob("../../extension/**/*.{js,json,html,css,md}", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const images = import.meta.glob("../../extension/icons/*.png", {
  query: "?inline",
  import: "default",
  eager: true,
}) as Record<string, string>;

const relative = (path: string) => path.replace("../../extension/", "");

export const fileList = [...Object.keys(text), ...Object.keys(images)].map(relative).sort();

export function downloadExtension() {
  const files: Zippable = {};
  for (const [path, body] of Object.entries(text)) files[`tablock-shield/${relative(path)}`] = strToU8(body);
  for (const [path, dataUrl] of Object.entries(images)) {
    const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
    files[`tablock-shield/${relative(path)}`] = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  }
  const url = URL.createObjectURL(new Blob([new Uint8Array(zipSync(files))], { type: "application/zip" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "tablock-shield-1.0.0.zip";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
