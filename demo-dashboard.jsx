const { useState, useEffect, useRef } = React;

const TARGET = 2_000_000;
const TARGET_SECONDS = 60;
const STATS_URL =
  new URLSearchParams(window.location.search).get("stats") ||
  window.DEMO_STATS_URL ||
  "http://localhost:8080/stats";

function formatNum(n) {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1) + "k";
  return Math.round(n).toString();
}

function useLiveStats() {
  const [state, setState] = useState({
    connected: false,
    sent: 0,
    success: 0,
    failed: 0,
    elapsed: 0,
    rps: 0,
    history: [],
    error: "",
  });
  const firstTsRef = useRef(null);
  const lastTsRef = useRef(null);
  const lastAckRef = useRef(0);

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      try {
        const res = await fetch(STATS_URL, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const total = Number(data.total_acked || 0);
        const now = performance.now();

        if (firstTsRef.current === null) {
          firstTsRef.current = now;
          lastTsRef.current = now;
          lastAckRef.current = total;
        }

        const dt = Math.max((now - lastTsRef.current) / 1000, 0.001);
        const delta = Math.max(total - lastAckRef.current, 0);
        const liveRps = delta / dt;
        const elapsed = (now - firstTsRef.current) / 1000;

        lastTsRef.current = now;
        lastAckRef.current = total;

        if (!cancelled) {
          setState((prev) => ({
            connected: true,
            sent: total,
            success: total,
            failed: 0,
            elapsed,
            rps: liveRps,
            history: [...prev.history.slice(-59), { rps: Math.round(liveRps) }],
            error: "",
          }));
        }
      } catch (err) {
        if (!cancelled) {
          setState((prev) => ({
            ...prev,
            connected: false,
            error: `Cannot reach ${STATS_URL} (${err.message})`,
          }));
        }
      }
    }

    poll();
    const id = setInterval(poll, 500);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  return state;
}

function RpsBar({ history }) {
  const max = Math.max(...history.map((h) => h.rps), 40000);
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 60, width: "100%" }}>
      {history.map((h, i) => {
        const pct = h.rps / max;
        const hue = 120 * pct; // red→green
        return (
          <div
            key={i}
            style={{
              flex: 1,
              height: `${Math.max(pct * 100, 2)}%`,
              background: `hsl(${hue}, 90%, 55%)`,
              borderRadius: "2px 2px 0 0",
              transition: "height 0.1s",
              opacity: 0.85 + 0.15 * pct,
            }}
          />
        );
      })}
      {history.length === 0 &&
        Array.from({ length: 30 }).map((_, i) => (
          <div key={i} style={{ flex: 1, height: "2%", background: "#1e2535", borderRadius: 2 }} />
        ))}
    </div>
  );
}

function RadialProgress({ value, max, size = 160, stroke = 10, label, sublabel, color }) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const pct = Math.min(value / max, 1);
  const dash = circ * pct;

  return (
    <div style={{ position: "relative", width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#1a2035" strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={color} strokeWidth={stroke}
          strokeDasharray={`${dash} ${circ}`}
          strokeLinecap="round"
          style={{ transition: "stroke-dasharray 0.1s" }}
        />
      </svg>
      <div style={{
        position: "absolute", inset: 0, display: "flex",
        flexDirection: "column", alignItems: "center", justifyContent: "center",
      }}>
        <div style={{ fontSize: 22, fontWeight: 700, color, fontFamily: "'JetBrains Mono', monospace", letterSpacing: -1 }}>
          {label}
        </div>
        <div style={{ fontSize: 11, color: "#6b7fa3", marginTop: 2, fontFamily: "monospace" }}>
          {sublabel}
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, unit, color = "#e2e8f0", accent }) {
  return (
    <div style={{
      background: "#0d1526", border: "1px solid #1e2d4a", borderRadius: 12,
      padding: "16px 20px", display: "flex", flexDirection: "column", gap: 4,
    }}>
      <div style={{ fontSize: 11, color: "#4a5f82", textTransform: "uppercase", letterSpacing: 1.5, fontFamily: "monospace" }}>
        {label}
      </div>
      <div style={{
        fontSize: 28, fontWeight: 800, color: accent || color,
        fontFamily: "'JetBrains Mono', monospace", letterSpacing: -1,
      }}>
        {value}
        {unit && <span style={{ fontSize: 14, color: "#4a5f82", marginLeft: 4 }}>{unit}</span>}
      </div>
    </div>
  );
}

function Dashboard() {
  const state = useLiveStats();
  const { connected, sent, success, failed, elapsed, rps, history, error } = state;

  const progress = sent / TARGET;
  const avgRps = elapsed > 0 ? sent / elapsed : 0;
  const eta = avgRps > 0 ? Math.max((TARGET - sent) / avgRps, 0) : 0;
  const successRate = sent > 0 ? ((success / sent) * 100).toFixed(2) : "100.00";
  const done = sent >= TARGET;
  const running = sent > 0 && !done;

  const statusColor = !connected ? "#ef4444" : done ? "#22c55e" : running ? "#3b82f6" : "#4a5f82";
  const statusText = !connected ? "OFFLINE" : done ? "COMPLETE" : running ? "RUNNING" : "READY";

  return (
    <div style={{
      minHeight: "100vh", background: "#070d1a",
      fontFamily: "'JetBrains Mono', 'Courier New', monospace",
      color: "#e2e8f0", padding: "32px 24px",
      backgroundImage: "radial-gradient(ellipse at 20% 20%, #0a1628 0%, transparent 60%), radial-gradient(ellipse at 80% 80%, #0a1a2e 0%, transparent 60%)",
    }}>
      <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700;800&display=swap" rel="stylesheet" />

      {/* Header */}
      <div style={{ maxWidth: 900, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 32 }}>
          <div>
            <div style={{ fontSize: 11, color: "#3b82f6", letterSpacing: 3, textTransform: "uppercase", marginBottom: 6 }}>
              ● Kubernetes Demo
            </div>
            <h1 style={{ margin: 0, fontSize: 26, fontWeight: 800, letterSpacing: -1, color: "#f1f5f9" }}>
              2M Record Burst
            </h1>
            <div style={{ fontSize: 12, color: "#4a5f82", marginTop: 4 }}>
              Live from /stats endpoint
            </div>
          </div>
          <div style={{
            padding: "8px 16px", borderRadius: 8, border: `1px solid ${statusColor}33`,
            background: `${statusColor}11`, color: statusColor,
            fontSize: 11, fontWeight: 700, letterSpacing: 2,
          }}>
            {statusText}
          </div>
        </div>

        {/* Main progress */}
        <div style={{
          background: "#0d1526", border: "1px solid #1e2d4a", borderRadius: 16,
          padding: 24, marginBottom: 20,
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <span style={{ fontSize: 12, color: "#4a5f82" }}>RECORDS PERSISTED</span>
            <span style={{ fontSize: 12, color: done ? "#22c55e" : "#3b82f6" }}>
              {Math.min(progress * 100, 100).toFixed(2)}%
            </span>
          </div>
          <div style={{ background: "#1a2035", borderRadius: 8, height: 12, overflow: "hidden", marginBottom: 10 }}>
            <div style={{
              height: "100%", borderRadius: 8,
              background: done
                ? "linear-gradient(90deg, #16a34a, #22c55e)"
                : "linear-gradient(90deg, #1d4ed8, #3b82f6, #60a5fa)",
              width: `${Math.min(progress * 100, 100)}%`,
              transition: "width 0.1s",
              boxShadow: done ? "0 0 12px #22c55e66" : "0 0 12px #3b82f666",
            }} />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ fontSize: 20, fontWeight: 800, color: done ? "#22c55e" : "#f1f5f9", letterSpacing: -1 }}>
              {formatNum(sent)}
            </span>
            <span style={{ fontSize: 13, color: "#4a5f82" }}>/ {formatNum(TARGET)}</span>
          </div>
        </div>

        {/* Stats grid */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 20 }}>
          <Stat label="Live RPS" value={formatNum(rps)} accent={rps > 30000 ? "#22c55e" : rps > 10000 ? "#f59e0b" : "#4a5f82"} />
          <Stat label="Avg RPS" value={formatNum(Math.round(avgRps))} accent="#60a5fa" />
          <Stat label="Elapsed" value={elapsed.toFixed(1)} unit="s" accent={elapsed > 55 ? "#ef4444" : elapsed > 45 ? "#f59e0b" : "#e2e8f0"} />
          <Stat label="ETA" value={running ? eta.toFixed(1) : done ? "0.0" : "—"} unit={running || done ? "s" : ""} />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: 20 }}>
          <Stat label="Acknowledged" value={formatNum(success)} accent="#22c55e" />
          <Stat label="Success Rate" value={successRate} unit="%" accent="#a78bfa" />
          <Stat label="Failed" value={formatNum(failed)} accent={failed > 100 ? "#ef4444" : "#4a5f82"} />
        </div>

        {/* RPS history chart */}
        <div style={{
          background: "#0d1526", border: "1px solid #1e2d4a", borderRadius: 16,
          padding: 20, marginBottom: 20,
        }}>
          <div style={{ fontSize: 11, color: "#4a5f82", letterSpacing: 1.5, textTransform: "uppercase", marginBottom: 12 }}>
            RPS History (last 60s)
          </div>
          <RpsBar history={history} />
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
            <span style={{ fontSize: 10, color: "#2d3f5a" }}>0s</span>
            <span style={{ fontSize: 10, color: "#2d3f5a" }}>60s</span>
          </div>
        </div>

        {/* Radial gauges */}
        <div style={{
          background: "#0d1526", border: "1px solid #1e2d4a", borderRadius: 16,
          padding: 24, marginBottom: 28,
          display: "flex", justifyContent: "space-around", alignItems: "center",
        }}>
          <RadialProgress
            value={sent} max={TARGET} size={150} stroke={10}
            label={`${(progress * 100).toFixed(0)}%`}
            sublabel="Progress"
            color={done ? "#22c55e" : "#3b82f6"}
          />
          <RadialProgress
            value={Math.min(elapsed, TARGET_SECONDS)} max={TARGET_SECONDS} size={150} stroke={10}
            label={`${elapsed.toFixed(0)}s`}
            sublabel="of 60s"
            color={elapsed > 55 ? "#ef4444" : elapsed > 45 ? "#f59e0b" : "#a78bfa"}
          />
          <RadialProgress
            value={rps} max={40000} size={150} stroke={10}
            label={formatNum(rps)}
            sublabel="RPS"
            color={rps > 30000 ? "#22c55e" : "#f59e0b"}
          />
        </div>

        {/* Stack info */}
        <div style={{
          display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginBottom: 28,
        }}>
          {[
            { icon: "⚡", name: "Go Ingest", detail: "3 pods · HPA enabled", color: "#00acd7" },
            { icon: "🔴", name: "Redis", detail: "UUID ack store · <1ms", color: "#dc382d" },
            { icon: "🐼", name: "Redpanda", detail: "12 partitions · C++ engine", color: "#e75480" },
          ].map((c) => (
            <div key={c.name} style={{
              background: "#0d1526", border: `1px solid ${c.color}33`,
              borderRadius: 12, padding: "14px 16px",
              display: "flex", alignItems: "center", gap: 12,
            }}>
              <div style={{ fontSize: 22 }}>{c.icon}</div>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: c.color }}>{c.name}</div>
                <div style={{ fontSize: 10, color: "#4a5f82", marginTop: 2 }}>{c.detail}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Done banner */}
        {done && (
          <div style={{
            background: "linear-gradient(135deg, #052e16, #14532d)",
            border: "1px solid #22c55e44", borderRadius: 16,
            padding: "20px 24px", marginBottom: 24, textAlign: "center",
          }}>
            <div style={{ fontSize: 28 }}>🎉</div>
            <div style={{ fontSize: 18, fontWeight: 800, color: "#22c55e", marginTop: 8 }}>
              2,000,000 records in {elapsed.toFixed(2)}s
            </div>
            <div style={{ fontSize: 13, color: "#4ade80", marginTop: 4 }}>
              Avg {formatNum(Math.round(avgRps))} RPS · {(elapsed < 60 ? "Under" : "Over")} 60s target
            </div>
          </div>
        )}

        {error && (
          <div style={{ textAlign: "center", color: "#fca5a5", fontSize: 13 }}>
            {error}. Start the ingest service and ensure localhost access is available.
          </div>
        )}
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<Dashboard />);
