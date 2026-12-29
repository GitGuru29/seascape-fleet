import { maxBytes } from "./api";
function jpeg(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Image conversion failed."))),
      "image/jpeg",
      quality,
    ),
  );
}
// Canvas export strips source metadata. Only the resulting image leaves the browser.
export async function prepare(file: Blob) {
  if (
    !["image/png", "image/jpeg"].includes(file.type) ||
    file.size === 0 ||
    file.size > 20 * 1024 * 1024
  )
    throw new Error("Choose a JPEG or PNG up to 20 MiB before compression.");
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const signature = file.type === "image/png" ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255];
  if (!signature.every((v, i) => bytes[i] === v))
    throw new Error("The selected file does not match its image format.");
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("Cannot open this image. Try another JPEG or PNG.");
  });
  try {
    if (image.width * image.height > 50000000)
      throw new Error("Choose an image under 50 megapixels.");
    const scale = Math.min(1, 1920 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot prepare photos.");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    let blob = await jpeg(canvas, 0.88);
    if (blob.size > 350000) blob = await jpeg(canvas, 0.78);
    if (blob.size > maxBytes)
      throw new Error("Compressed photo exceeds 2 MiB. Choose a smaller image.");
    return blob;
  } finally {
    image.close();
  }
}
export async function sampleImage() {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 540;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#142942";
  c.fillRect(0, 0, 960, 540);
  c.fillStyle = "#38bdf8";
  c.fillRect(48, 48, 95, 10);
  c.fillStyle = "#fff";
  c.font = "bold 32px sans-serif";
  c.fillText("SEASCAPE   /   SAMPLE EVIDENCE", 48, 113);
  c.strokeStyle = "#69cdf7";
  c.lineWidth = 8;
  c.strokeRect(180, 194, 408, 148);
  c.beginPath();
  c.moveTo(610, 342);
  c.lineTo(610, 222);
  c.lineTo(698, 222);
  c.lineTo(780, 300);
  c.lineTo(780, 342);
  c.closePath();
  c.stroke();
  for (const x of [265, 497, 694]) {
    c.beginPath();
    c.arc(x, 362, 32, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }
  c.font = "24px sans-serif";
  c.fillText("Synthetic illustration · Local demonstration only", 48, 480);
  return jpeg(canvas, 0.85);
}
