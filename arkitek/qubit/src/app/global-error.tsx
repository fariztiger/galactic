"use client";

/**
 * Last resort: this replaces the whole document when the root layout itself
 * throws, which is exactly the case where React would otherwise leave the page
 * blank and the user has nothing to report. It must render its own <html>.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const message = error?.message || "No message was provided.";
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          background: "#0b0d14",
          color: "#f2f3f8",
          font: "13px/1.7 ui-sans-serif, system-ui, sans-serif",
        }}
      >
        <div style={{ maxWidth: 720, margin: "12vh auto 0", padding: "0 24px" }}>
          <p style={{ color: "#a58aff", fontSize: 11, letterSpacing: 1.4, fontWeight: 600 }}>QUBIT</p>
          <h1 style={{ fontSize: 24, fontWeight: 650, letterSpacing: -0.6, marginTop: 10 }}>The app could not start</h1>
          <p style={{ color: "#858a9f", marginTop: 12 }}>
            This page is what QuBit shows when its own bootstrap fails. The error the browser reported:
          </p>
          <pre
            style={{
              marginTop: 14,
              padding: 12,
              borderRadius: 8,
              background: "#120d11",
              border: "1px solid #3a2028",
              color: "#ffb3c0",
              fontSize: 11,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
            }}
          >
            {message}
            {error?.digest ? `\n\ndigest: ${error.digest}` : ""}
          </pre>
          <button
            onClick={() => reset()}
            style={{
              marginTop: 18,
              padding: "9px 14px",
              borderRadius: 7,
              border: "1px solid #ab83fa",
              background: "#8d5de9",
              color: "#fff",
              fontSize: 11,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
