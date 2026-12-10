import { useLifeline } from '../lib/store';

export function EventLog() {
  const { vault, clearEvents } = useLifeline();

  return (
    <div className="panel">
      <div className="panel-head">
        <span className="panel-title">Activity</span>
        <div className="grow" />
        {vault.events.length > 0 && (
          <button className="btn tiny-btn ghost" onClick={clearEvents}>
            Clear
          </button>
        )}
      </div>
      <div className="panel-body tight" style={{ paddingTop: 6, paddingBottom: 6 }}>
        <div className="log">
          {vault.events.length === 0 && (
            <div className="tiny dim" style={{ padding: '10px 4px' }}>
              Nothing yet.
            </div>
          )}
          {vault.events.slice(0, 30).map((event) => (
            <div key={event.id} className="log-row">
              <span className="log-time">
                {new Date(event.at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </span>
              <span className={`log-dot ${event.kind}`} />
              <div>
                <div className="log-title">{event.title}</div>
                <div className="log-detail">{event.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
