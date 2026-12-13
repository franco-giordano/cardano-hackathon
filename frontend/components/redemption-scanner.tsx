import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { scannedRedemptionPath } from "@/lib/redemption-link";
import { BUTTON_STYLE } from "@/lib/styles";
import { Icon } from "./icon";

const scanError = "No se pudo escanear con la cámara.";

function cameraError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError") return "Permití el acceso a la cámara en tu navegador y volvé a intentar.";
    if (error.name === "NotFoundError") return "No se encontró una cámara.";
  }
  return scanError;
}

function CameraScanner() {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState("Abriendo la cámara…");
  const [error, setError] = useState<string>();

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let active = true;
    let stream: MediaStream | undefined;
    let timer: number | undefined;

    function stop() {
      active = false;
      window.clearTimeout(timer);
      stream?.getTracks().forEach(track => track.stop());
      if (video) video.srcObject = null;
    }

    function fail(message: string) {
      if (!active) return;
      stop();
      setError(message);
    }

    async function start(video: HTMLVideoElement) {
      if (!navigator.mediaDevices?.getUserMedia) {
        fail("La cámara no está disponible en este navegador o en esta página.");
        return;
      }
      const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      if (!context) {
        fail(scanError);
        return;
      }

      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      if (!active) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }

      for (const track of stream.getVideoTracks()) {
        track.addEventListener("ended", () => fail("Se interrumpió el acceso a la cámara."), { once: true });
      }
      video.srcObject = stream;
      const [{ default: decode }] = await Promise.all([import("jsqr"), video.play()]);
      if (!active) return;
      setStatus("Apuntá al código QR que te muestra el cliente.");

      const scanFrame = () => {
        try {
          if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth && video.videoHeight) {
            const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
            const width = Math.round(video.videoWidth * scale);
            const height = Math.round(video.videoHeight * scale);
            const canvas = context.canvas;
            if (canvas.width !== width || canvas.height !== height) {
              canvas.width = width;
              canvas.height = height;
            }
            context.drawImage(video, 0, 0, width, height);
            const frame = context.getImageData(0, 0, width, height);
            const qr = decode(frame.data, width, height, { inversionAttempts: "dontInvert" });
            if (qr) {
              const path = scannedRedemptionPath(qr.data, window.location.origin);
              if (path) {
                stop();
                setStatus("Abriendo el canje…");
                router.push(path);
                return;
              }
              setStatus("Ese código QR no corresponde a un canje de Adelanto en este sitio.");
            }
          }
          timer = window.setTimeout(scanFrame, 150);
        } catch {
          fail(scanError);
        }
      };

      scanFrame();
    }

    void start(video).catch(error => fail(cameraError(error)));
    return stop;
  }, [router]);

  return (
    <>
      {error ? (
        <p role="alert">{error} También podés abrir el enlace que te comparte el cliente.</p>
      ) : (
        <p role="status" className="text-on-surface-variant">{status}</p>
      )}
      <video ref={videoRef} autoPlay muted playsInline aria-label="Vista de la cámara"
        hidden={!!error} className="w-full max-w-sm animate-fade-in rounded-card bg-black" />
    </>
  );
}

export function RedemptionScanner() {
  const [open, setOpen] = useState(false);

  return (
    <section className="flex flex-col items-start gap-space-sm">
      <button type="button" className={BUTTON_STYLE.secondary} aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <Icon name="scan" className="size-5" />
        {open ? "Cerrar cámara" : "Escanear código QR"}
      </button>
      {open && <CameraScanner />}
    </section>
  );
}
