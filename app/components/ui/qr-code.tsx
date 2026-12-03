// Local QR rendering for Tokimeki share links (no third-party QR service).
// A hidden SVG is serialized into a visible <img>, so long-press / right-click can
// save the QR (with the centered Toki mark) as an image.
import { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { cn } from "@/lib/utils";

const TOKI_MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" fill="#18181b"/><path d="m9 12 2 2 4-4" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const TOKI_MARK_SRC = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(TOKI_MARK_SVG)}`;

export interface QrCodeProps {
  readonly value: string;
  /** Rendered QR size in CSS pixels (default 168). */
  readonly size?: number;
  readonly label?: string;
  readonly caption?: string;
  readonly hint?: string;
  readonly className?: string;
  /** When set, renders a client-side download link for the SVG QR. */
  readonly downloadName?: string;
}

export function QrCode({
  value,
  size = 168,
  label = "QR code for the share link",
  caption,
  hint = "Long-press or right-click to save",
  className,
  downloadName,
}: QrCodeProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const logoSize = Math.max(22, Math.round(size * 0.18));

  useEffect(() => {
    const svg = svgRef.current;
    if (svg === null) return;
    const serialized = new XMLSerializer().serializeToString(svg);
    setSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`);
  }, [value, size]);

  return (
    <div className={cn("inline-flex flex-col items-center gap-1.5", className)}>
      <div className="inline-flex items-center justify-center rounded-md border bg-white p-2">
        <div className="hidden" aria-hidden="true">
          <QRCodeSVG
            ref={svgRef}
            value={value}
            size={size}
            level="H"
            marginSize={2}
            title={label}
            imageSettings={{
              src: TOKI_MARK_SRC,
              height: logoSize,
              width: logoSize,
              excavate: true,
            }}
          />
        </div>
        {src === null ? (
          <div style={{ width: size, height: size }} aria-hidden="true" />
        ) : (
          <img
            src={src}
            width={size}
            height={size}
            alt={label}
            title={label}
            draggable={false}
            className="block"
          />
        )}
      </div>
      {caption === undefined ? null : <p className="text-xs font-medium">{caption}</p>}
      <p className="text-xs text-muted-foreground">{hint}</p>
      {downloadName === undefined || src === null ? null : (
        <a
          className="text-xs text-muted-foreground underline underline-offset-2"
          href={src}
          download={downloadName}
        >
          Download QR
        </a>
      )}
    </div>
  );
}
