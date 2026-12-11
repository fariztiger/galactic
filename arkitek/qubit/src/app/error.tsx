"use client";

/**
 * Route-level error boundary. Without one, a render error inside a client
 * component unmounts the tree and leaves an empty dark body — which looks like
 * a broken deployment and tells nobody anything. This puts the message on screen.
 */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="main-shell">
      <div className="main-content">
        <div className="panel" style={{ borderColor: "#4a2530", background: "#1b1218" }}>
          <h2 style={{ fontSize: 18, fontWeight: 600 }}>The interface failed to render</h2>
          <p className="muted" style={{ marginTop: 10, lineHeight: 1.8 }}>
            The server answered, so this is a client-side error. The message the browser reported is below; the
            console (F12) has the stack.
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
              lineHeight: 1.7,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
            }}
          >
            {error?.message || "No message was provided."}
            {error?.digest ? `\n\ndigest: ${error.digest}` : ""}
          </pre>
          <div style={{ display: "flex", gap: 9, marginTop: 16 }}>
            <button className="button primary" onClick={() => reset()}>
              Try again
            </button>
            <button className="button secondary" onClick={() => window.location.reload()}>
              Reload the page
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
