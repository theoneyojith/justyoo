"use client";

import { useEffect, useState, useCallback } from "react";
import { PieChart } from "@mui/x-charts/PieChart";
import { BarChart } from "@mui/x-charts/BarChart";
import { useRouter } from "next/navigation";

// ─── Types ────────────────────────────────────────────────────────────────────
type Stage = "allocation" | "etf-selection" | "confirm";

interface AllocData {
  equityPct: number;
  bondPct: number;
  altPct: number;
  riskScore: number;
}

interface ETF {
  ticker: string;
  name: string;
  assetClass: string;
  subCategory: string;
  historicalAnnualReturn: number;
  historicalVolatility: number;
  expenseRatio: number;
  esgEligible: boolean;
  minimumInvestment: number;
  selectionScore?: number;
  suggestedWeight?: number;
}

interface HoldingDraft {
  etf: ETF;
  weight: number; // 0–100 as percentage
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
const CLASS_COLORS: Record<string, string> = {
  Equities: "#f9c846", Bonds: "#3b82f6",
  "Real Estate": "#10b981", Commodities: "#8b5cf6", Cash: "#6b7280",
};

function pct(n: number) { return `${Math.round(n)}%`; }
function money(n: number) { return `$${Math.round(n).toLocaleString()}`; }

function calcMetrics(holdings: HoldingDraft[]) {
  const wReturn = holdings.reduce((s, h) => s + (h.weight / 100) * h.etf.historicalAnnualReturn, 0);
  const wVol    = holdings.reduce((s, h) => s + (h.weight / 100) * h.etf.historicalVolatility, 0);
  const sharpe  = wVol > 0 ? (wReturn - 0.045) / wVol : 0;
  return { expectedReturn: wReturn, volatility: wVol, sharpe };
}

// ─── Stage 1: Allocation ─────────────────────────────────────────────────────
function AllocationStage({
  onNext, capitalUSD,
}: { onNext: (equity: number, bond: number, alt: number) => void; capitalUSD: number }) {
  const [alloc, setAlloc]   = useState<AllocData | null>(null);
  const [equity, setEquity] = useState(55);
  const [bond, setBond]     = useState(35);
  const [alt, setAlt]       = useState(10);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/kuberaa/allocation")
      .then(r => r.json())
      .then(d => {
        if (!d.error) {
          setAlloc(d);
          setEquity(Math.round(d.equityPct * 100));
          setBond(Math.round(d.bondPct * 100));
          setAlt(Math.round(d.altPct * 100));
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  function adjustSlider(changed: "equity" | "bond" | "alt", v: number) {
    v = Math.max(0, Math.min(100, v));
    if (changed === "equity") {
      const rem = 100 - v;
      const r = bond + alt > 0 ? bond / (bond + alt) : 0.5;
      const b = Math.round(rem * r);
      setBond(b); setAlt(100 - v - b); setEquity(v);
    } else if (changed === "bond") {
      const rem = 100 - v;
      const r = equity + alt > 0 ? equity / (equity + alt) : 0.5;
      const e = Math.round(rem * r);
      setEquity(e); setAlt(100 - v - e); setBond(v);
    } else {
      const rem = 100 - v;
      const r = equity + bond > 0 ? equity / (equity + bond) : 0.5;
      const e = Math.round(rem * r);
      setEquity(e); setBond(100 - v - e); setAlt(v);
    }
  }

  const total        = equity + bond + alt;
  const estReturn    = (equity * 0.00105 + bond * 0.000462 + alt * 0.000858).toFixed(1);
  const estVol       = (equity * 0.00138 + bond * 0.0005 + alt * 0.00108).toFixed(1);
  const estSharpe    = parseFloat(estVol) > 0 ? ((parseFloat(estReturn) - 4.5) / parseFloat(estVol)).toFixed(2) : "0.00";
  const pieData      = [
    { id:0, value:equity, label:"Equities",    color:"#f9c846" },
    { id:1, value:bond,   label:"Bonds",        color:"#3b82f6" },
    { id:2, value:alt,    label:"Alternatives", color:"#8b5cf6" },
  ].filter(d => d.value > 0);

  const sharpeNum = parseFloat(estSharpe);

  if (loading) return (
    <div style={{ padding:40, textAlign:"center" }}>
      <div className="skeleton" style={{ height:300, borderRadius:16 }} />
    </div>
  );

  return (
    <div className="fade-in">
      <div style={{ marginBottom:28 }}>
        <h2 style={{ fontSize:24, fontWeight:800, fontFamily:"'Space Grotesk',sans-serif", marginBottom:6 }}>
          Stage 1 — Review Your Allocation
        </h2>
        <p style={{ color:"var(--text-secondary)", fontSize:14 }}>
          Computed from your risk score of <strong style={{ color:"var(--text-gold)" }}>{alloc?.riskScore ?? "—"}</strong>.
          Adjust the sliders — they stay linked to 100%.
        </p>
      </div>

      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:24 }}>
        {/* Sliders */}
        <div className="card">
          <h3 style={{ fontSize:15, color:"var(--text-gold)", marginBottom:24 }}>Adjust Allocation</h3>
          {[
            { key:"equity" as const, label:"Equities",     val:equity, color:"#f9c846", desc:"Stocks & equity ETFs" },
            { key:"bond"   as const, label:"Bonds",         val:bond,   color:"#3b82f6", desc:"Fixed income & treasuries" },
            { key:"alt"    as const, label:"Alternatives",  val:alt,    color:"#8b5cf6", desc:"Gold, REITs, commodities" },
          ].map(({ key, label, val, color, desc }) => (
            <div key={key} style={{ marginBottom:26 }}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
                <div>
                  <div style={{ fontWeight:600, fontSize:14 }}>{label}</div>
                  <div style={{ fontSize:11, color:"var(--text-muted)" }}>{desc}</div>
                </div>
                <div style={{ fontSize:26, fontWeight:900, fontFamily:"'Space Grotesk',sans-serif", color }}>{val}%</div>
              </div>
              <div style={{ position:"relative" }}>
                <div style={{ position:"absolute", top:0, left:0, height:6, width:`${val}%`,
                  background:`linear-gradient(90deg, ${color}66, ${color})`, borderRadius:99, pointerEvents:"none", transition:"width 0.1s" }} />
                <input type="range" min={0} max={100} value={val}
                  onChange={e => adjustSlider(key, parseInt(e.target.value))} />
              </div>
            </div>
          ))}

          <div style={{ padding:"12px 16px", borderRadius:10, marginTop:4,
            background: total === 100 ? "rgba(34,197,94,0.07)" : "rgba(239,68,68,0.07)",
            border:`1px solid ${total === 100 ? "rgba(34,197,94,0.2)" : "rgba(239,68,68,0.2)"}`,
            display:"flex", justifyContent:"space-between" }}>
            <span style={{ fontSize:13, color:"var(--text-secondary)", fontWeight:600 }}>Total</span>
            <span style={{ fontSize:18, fontWeight:900, color: total === 100 ? "var(--green)" : "var(--red)" }}>{total}%</span>
          </div>

          {/* Live metrics */}
          <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:10, marginTop:16 }}>
            {[
              { label:"Exp. Return", value:`${estReturn}%`, color:"var(--green)" },
              { label:"Volatility",  value:`±${estVol}%`,   color:"var(--red)" },
              { label:"Sharpe",      value:estSharpe,
                color: sharpeNum < 1 ? "var(--red)" : sharpeNum < 2 ? "var(--gold-300)" : "var(--green)" },
            ].map(({ label, value, color }) => (
              <div key={label} style={{ textAlign:"center", padding:"10px 6px", background:"var(--bg-base)", borderRadius:10 }}>
                <div style={{ fontSize:10, color:"var(--text-muted)", fontWeight:600, marginBottom:4 }}>{label.toUpperCase()}</div>
                <div style={{ fontSize:18, fontWeight:800, color }}>{value}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Pie chart */}
        <div className="card" style={{ display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center" }}>
          <h3 style={{ fontSize:15, color:"var(--text-gold)", marginBottom:12, alignSelf:"flex-start" }}>Allocation Breakdown</h3>
          <PieChart
            series={[{ data:pieData, innerRadius:65, outerRadius:105, paddingAngle:3, cornerRadius:6,
              highlightScope:{ fade:"global", highlight:"item" } }]}
            width={300} height={280}
            sx={{ "& .MuiChartsLegend-label":{ fill:"var(--text-secondary)", fontSize:13 } }}
            slotProps={{ legend:{ direction:"row", position:{ vertical:"bottom", horizontal:"middle" }, itemMarkWidth:12, itemMarkHeight:12, markGap:8, itemGap:16 } }}
          />
          {/* USD amounts */}
          <div style={{ width:"100%", marginTop:16 }}>
            {[["Equities", equity, "#f9c846"], ["Bonds", bond, "#3b82f6"], ["Alternatives", alt, "#8b5cf6"]].map(([label, pct_, color]) => (
              <div key={label as string} style={{ display:"flex", justifyContent:"space-between", padding:"6px 0", borderBottom:"1px solid var(--border)", fontSize:13 }}>
                <span style={{ color:color as string, fontWeight:600 }}>{label as string}</span>
                <span style={{ fontWeight:600 }}>{money(capitalUSD * ((pct_ as number) / 100))}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div style={{ marginTop:24, display:"flex", justifyContent:"flex-end" }}>
        <button className="btn-primary" disabled={total !== 100}
          onClick={() => onNext(equity, bond, alt)}>
          Show me ETFs →
        </button>
      </div>
    </div>
  );
}

// ─── Stage 2: ETF Selection ───────────────────────────────────────────────────
function ETFSelectionStage({
  equity, bond, alt, capitalUSD,
  onNext,
}: {
  equity: number; bond: number; alt: number; capitalUSD: number;
  onNext: (holdings: HoldingDraft[]) => void;
}) {
  const [suggested, setSuggested] = useState<ETF[]>([]);
  const [allEtfs, setAllEtfs]     = useState<ETF[]>([]);
  const [holdings, setHoldings]   = useState<HoldingDraft[]>([]);
  const [loading, setLoading]     = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch]       = useState("");

  useEffect(() => {
    Promise.all([
      fetch("/api/kuberaa/etfs/suggest").then(r => r.json()),
      fetch("/api/kuberaa/etfs").then(r => r.json()),
    ]).then(([sugg, all]) => {
      const etfs: ETF[] = sugg.etfs ?? [];
      setSuggested(etfs);
      setAllEtfs(Array.isArray(all) ? all : []);
      setHoldings(etfs.map((e: ETF) => ({ etf: e, weight: Math.round(e.suggestedWeight ?? 0) })));
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  function setWeight(ticker: string, w: number) {
    setHoldings(prev => prev.map(h => h.etf.ticker === ticker ? { ...h, weight: Math.max(0, Math.min(100, w)) } : h));
  }

  function removeETF(ticker: string) {
    setHoldings(prev => {
      const next = prev.filter(h => h.etf.ticker !== ticker);
      // redistribute weights evenly
      if (next.length === 0) return next;
      const each = Math.floor(100 / next.length);
      const extra = 100 - each * next.length;
      return next.map((h, i) => ({ ...h, weight: each + (i === 0 ? extra : 0) }));
    });
  }

  function addETF(etf: ETF) {
    if (holdings.find(h => h.etf.ticker === etf.ticker)) return;
    setHoldings(prev => {
      const next = [...prev, { etf, weight: 0 }];
      const each = Math.floor(100 / next.length);
      const extra = 100 - each * next.length;
      return next.map((h, i) => ({ ...h, weight: each + (i === 0 ? extra : 0) }));
    });
    setSearchOpen(false);
    setSearch("");
  }

  const totalWeight = holdings.reduce((s, h) => s + h.weight, 0);
  const metrics     = calcMetrics(holdings);

  // Group by asset class
  const grouped: Record<string, HoldingDraft[]> = {};
  holdings.forEach(h => {
    const c = h.etf.assetClass;
    if (!grouped[c]) grouped[c] = [];
    grouped[c].push(h);
  });

  const barLabels = holdings.map(h => h.etf.ticker);
  const barWeights = holdings.map(h => h.weight);

  const filteredAll = allEtfs.filter(e =>
    !holdings.find(h => h.etf.ticker === e.ticker) &&
    (e.ticker.toLowerCase().includes(search.toLowerCase()) ||
     e.name.toLowerCase().includes(search.toLowerCase()))
  );

  if (loading) return <div className="skeleton" style={{ height:400, borderRadius:16 }} />;

  return (
    <div className="fade-in">
      <div style={{ marginBottom:28 }}>
        <h2 style={{ fontSize:24, fontWeight:800, fontFamily:"'Space Grotesk',sans-serif", marginBottom:6 }}>
          Stage 2 — ETF Selection
        </h2>
        <p style={{ color:"var(--text-secondary)", fontSize:14 }}>
          System-ranked picks for your profile. Remove, add, or adjust weights. Weights within each bucket must total the bucket&apos;s allocated percentage.
        </p>
      </div>

      <div style={{ display:"grid", gridTemplateColumns:"1fr 320px", gap:24, alignItems:"start" }}>
        {/* ETF list by class */}
        <div>
          {Object.entries(grouped).map(([cls, hlds]) => {
            const allocPct = cls === "Equities" ? equity : cls === "Bonds" ? bond : alt;
            const clrHex   = CLASS_COLORS[cls] ?? "#6b7280";
            const bucketW  = hlds.reduce((s, h) => s + h.weight, 0);
            return (
              <div key={cls} className="card" style={{ marginBottom:16 }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:16 }}>
                  <div>
                    <div style={{ fontWeight:700, fontSize:16, color:clrHex }}>{cls}</div>
                    <div style={{ fontSize:12, color:"var(--text-muted)" }}>Target allocation: {pct(allocPct)} of portfolio</div>
                  </div>
                  <div style={{ textAlign:"right" }}>
                    <div style={{ fontSize:12, color:"var(--text-muted)", marginBottom:2 }}>Bucket total</div>
                    <div style={{ fontSize:18, fontWeight:800, color: Math.abs(bucketW - allocPct) <= 2 ? "var(--green)" : "var(--red)" }}>
                      {pct(bucketW)}
                    </div>
                  </div>
                </div>
                {hlds.map(h => {
                  const isGain = h.etf.historicalAnnualReturn >= 0;
                  return (
                    <div key={h.etf.ticker} style={{
                      padding:"14px 16px", marginBottom:10, borderRadius:12,
                      background:"var(--bg-elevated)", border:"1px solid var(--border)",
                    }}>
                      <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                        <div style={{
                          width:52, height:32, borderRadius:8, flexShrink:0,
                          background:`${clrHex}18`, border:`1px solid ${clrHex}30`,
                          display:"flex", alignItems:"center", justifyContent:"center",
                          fontWeight:800, fontSize:11, color:clrHex,
                        }}>{h.etf.ticker}</div>
                        <div style={{ flex:1, minWidth:0 }}>
                          <div style={{ fontWeight:600, fontSize:13, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", marginBottom:2 }}>{h.etf.name}</div>
                          <div style={{ display:"flex", gap:10, fontSize:11 }}>
                            <span style={{ color:isGain ? "var(--green)" : "var(--red)", fontWeight:600 }}>
                              {(h.etf.historicalAnnualReturn * 100).toFixed(1)}% hist. return
                            </span>
                            <span style={{ color:"var(--text-muted)" }}>·</span>
                            <span style={{ color:"var(--text-muted)" }}>{(h.etf.expenseRatio * 100).toFixed(2)}% ER</span>
                            {h.etf.esgEligible && <span className="badge badge-green" style={{ fontSize:9, padding:"2px 7px" }}>ESG</span>}
                          </div>
                        </div>
                        {/* Weight input */}
                        <div style={{ display:"flex", alignItems:"center", gap:6, flexShrink:0 }}>
                          <input type="number" min={0} max={100} value={h.weight}
                            onChange={e => setWeight(h.etf.ticker, parseInt(e.target.value) || 0)}
                            style={{ width:56, textAlign:"center", fontSize:14, fontWeight:700, color:clrHex,
                              background:"var(--bg-card)", border:`1px solid ${clrHex}40`, borderRadius:8,
                              padding:"5px 4px", outline:"none", fontFamily:"inherit" }} />
                          <span style={{ fontSize:13, color:"var(--text-muted)" }}>%</span>
                        </div>
                        <div style={{ fontSize:12, color:"var(--text-secondary)", flexShrink:0, textAlign:"right" }}>
                          <div style={{ fontWeight:700 }}>{money(capitalUSD * h.weight / 100)}</div>
                          <div style={{ color:"var(--text-muted)" }}>target</div>
                        </div>
                        <button onClick={() => removeETF(h.etf.ticker)}
                          style={{ background:"none", border:"none", color:"var(--text-muted)", cursor:"pointer", fontSize:18, padding:"0 4px", lineHeight:1 }}
                          title="Remove ETF">×</button>
                      </div>
                      <div style={{ marginTop:10 }}>
                        <input type="range" min={0} max={100} value={h.weight}
                          onChange={e => setWeight(h.etf.ticker, parseInt(e.target.value))} />
                      </div>
                    </div>
                  );
                })}
                {Math.abs(bucketW - allocPct) > 2 && (
                  <div style={{ fontSize:12, color:"var(--red)", padding:"6px 0" }}>
                    ⚠ Weights sum to {pct(bucketW)}, target is {pct(allocPct)}. Adjust to match.
                  </div>
                )}
              </div>
            );
          })}

          {/* Add ETF button */}
          <button className="btn-ghost" style={{ width:"100%" }} onClick={() => setSearchOpen(!searchOpen)}>
            + Add ETF from master list
          </button>
          {searchOpen && (
            <div className="card" style={{ marginTop:12 }}>
              <input className="input" placeholder="Search ticker or name..." value={search}
                onChange={e => setSearch(e.target.value)} style={{ marginBottom:12 }} />
              <div style={{ maxHeight:280, overflowY:"auto" }}>
                {filteredAll.slice(0, 20).map(etf => (
                  <div key={etf.ticker} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 0", borderBottom:"1px solid var(--border)" }}>
                    <div style={{ width:48, height:28, borderRadius:6, background:"var(--bg-elevated)", display:"flex", alignItems:"center", justifyContent:"center", fontWeight:800, fontSize:11, color:"var(--text-gold)" }}>{etf.ticker}</div>
                    <div style={{ flex:1 }}>
                      <div style={{ fontSize:13, fontWeight:600 }}>{etf.name}</div>
                      <div style={{ fontSize:11, color:"var(--text-muted)" }}>{etf.assetClass} · {(etf.historicalAnnualReturn*100).toFixed(1)}% return</div>
                    </div>
                    <button className="btn-ghost" style={{ padding:"4px 12px", fontSize:12 }}
                      onClick={() => addETF(etf)}>Add</button>
                  </div>
                ))}
                {filteredAll.length === 0 && <p style={{ fontSize:13, color:"var(--text-muted)" }}>No ETFs match.</p>}
              </div>
            </div>
          )}
        </div>

        {/* Sidebar summary */}
        <div style={{ position:"sticky", top:84 }}>
          <div className="card" style={{ marginBottom:16 }}>
            <h3 style={{ fontSize:14, color:"var(--text-gold)", marginBottom:12 }}>Portfolio Metrics</h3>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginBottom:12 }}>
              <div style={{ padding:"10px", background:"var(--bg-elevated)", borderRadius:10, textAlign:"center" }}>
                <div style={{ fontSize:9, color:"var(--text-muted)", fontWeight:600, marginBottom:3 }}>EXP RETURN</div>
                <div style={{ fontSize:18, fontWeight:800, color:"var(--green)" }}>{(metrics.expectedReturn*100).toFixed(1)}%</div>
              </div>
              <div style={{ padding:"10px", background:"var(--bg-elevated)", borderRadius:10, textAlign:"center" }}>
                <div style={{ fontSize:9, color:"var(--text-muted)", fontWeight:600, marginBottom:3 }}>VOLATILITY</div>
                <div style={{ fontSize:18, fontWeight:800, color:"var(--red)" }}>±{(metrics.volatility*100).toFixed(1)}%</div>
              </div>
            </div>
            <div style={{ padding:"10px", background:"var(--bg-elevated)", borderRadius:10, textAlign:"center", marginBottom:12 }}>
              <div style={{ fontSize:9, color:"var(--text-muted)", fontWeight:600, marginBottom:3 }}>SHARPE RATIO</div>
              <div style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
                <div style={{ fontSize:22, fontWeight:800, color:
                  metrics.sharpe < 1 ? "var(--red)" : metrics.sharpe < 2 ? "var(--gold-300)" : "var(--green)" }}>
                  {metrics.sharpe.toFixed(2)}
                </div>
                <span className={`badge ${metrics.sharpe < 1 ? "badge-red" : metrics.sharpe < 2 ? "badge-gold" : "badge-green"}`}>
                  {metrics.sharpe < 1 ? "Below avg" : metrics.sharpe < 2 ? "Good" : "Excellent"}
                </span>
              </div>
            </div>

            <div style={{ padding:"12px 14px", borderRadius:10, marginBottom:12,
              background: Math.abs(totalWeight - 100) <= 1 ? "rgba(34,197,94,0.08)" : "rgba(239,68,68,0.08)",
              border:`1px solid ${Math.abs(totalWeight - 100) <= 1 ? "rgba(34,197,94,0.2)" : "rgba(239,68,68,0.2)"}`,
              display:"flex", justifyContent:"space-between" }}>
              <span style={{ fontSize:13, fontWeight:600, color:"var(--text-secondary)" }}>Total Weight</span>
              <span style={{ fontSize:18, fontWeight:800, color: Math.abs(totalWeight - 100) <= 1 ? "var(--green)" : "var(--red)" }}>
                {totalWeight}%
              </span>
            </div>
            {Math.abs(totalWeight - 100) > 1 && (
              <p style={{ fontSize:12, color:"var(--red)", marginBottom:12 }}>
                {totalWeight > 100 ? `Reduce by ${totalWeight - 100}%` : `Add ${100 - totalWeight}% more`} to reach 100%.
              </p>
            )}

            <BarChart
              xAxis={[{ data:barLabels, scaleType:"band", tickLabelStyle:{ fill:"var(--text-muted)", fontSize:10 } }]}
              series={[{ data:barWeights, color:"#f9c846" }]}
              height={180}
              sx={{ "& .MuiChartsAxis-line":{ stroke:"var(--border)" }, "& .MuiChartsAxis-tick":{ stroke:"transparent" } }}
            />

            <button className="btn-primary" style={{ width:"100%", marginTop:12 }}
              disabled={Math.abs(totalWeight - 100) > 1 || holdings.length === 0}
              onClick={() => onNext(holdings)}>
              Review & Confirm →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Stage 3: Confirm ─────────────────────────────────────────────────────────
function ConfirmStage({
  holdings, capitalUSD,
  onBack,
}: { holdings: HoldingDraft[]; capitalUSD: number; onBack: () => void }) {
  const router   = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState("");
  const metrics  = calcMetrics(holdings);

  const pieData = holdings.map((h, i) => ({
    id: i, value: h.weight, label: h.etf.ticker,
    color: CLASS_COLORS[h.etf.assetClass] ?? "#6b7280",
  }));

  async function createPortfolio() {
    setLoading(true); setError("");
    try {
      const res = await fetch("/api/kuberaa/portfolio/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          holdings: holdings.map(h => ({ ticker: h.etf.ticker, weight: h.weight / 100 })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to create portfolio");
      router.push("/dashboard");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setLoading(false);
    }
  }

  const sharpeColor = metrics.sharpe < 1 ? "var(--red)" : metrics.sharpe < 2 ? "var(--gold-300)" : "var(--green)";
  const sharpeLabel = metrics.sharpe < 1 ? "Below average" : metrics.sharpe < 2 ? "Good risk-adjusted return" : "Excellent risk-adjusted return";

  return (
    <div className="fade-in">
      <div style={{ marginBottom:28 }}>
        <h2 style={{ fontSize:24, fontWeight:800, fontFamily:"'Space Grotesk',sans-serif", marginBottom:6 }}>
          Stage 3 — Final Confirmation
        </h2>
        <p style={{ color:"var(--text-secondary)", fontSize:14 }}>
          Review your complete portfolio before it&apos;s created. Nothing is executed until you click Create.
        </p>
      </div>

      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:20, marginBottom:20 }}>
        {/* Pie chart */}
        <div className="card" style={{ display:"flex", flexDirection:"column", alignItems:"center" }}>
          <h3 style={{ fontSize:15, color:"var(--text-gold)", marginBottom:12, alignSelf:"flex-start" }}>Full Allocation Breakdown</h3>
          <PieChart
            series={[{ data:pieData, innerRadius:60, outerRadius:100, paddingAngle:3, cornerRadius:6 }]}
            width={300} height={260}
            sx={{ "& .MuiChartsLegend-label":{ fill:"var(--text-secondary)", fontSize:12 } }}
            slotProps={{ legend:{ direction:"column", position:{ vertical:"middle", horizontal:"right" }, itemMarkWidth:10, itemMarkHeight:10, markGap:6, itemGap:8 } }}
          />
        </div>

        {/* Risk metrics */}
        <div className="card">
          <h3 style={{ fontSize:15, color:"var(--text-gold)", marginBottom:16 }}>Risk & Return Metrics</h3>
          <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
            <div>
              <div className="stat-label">Expected Annual Return</div>
              <div style={{ fontSize:28, fontWeight:900, fontFamily:"'Space Grotesk',sans-serif", color:"var(--green)" }}>
                {(metrics.expectedReturn * 100).toFixed(2)}%
              </div>
              <div style={{ fontSize:12, color:"var(--text-muted)" }}>Weighted average of historical ETF returns</div>
            </div>
            <div className="divider" />
            <div>
              <div className="stat-label">Portfolio Volatility</div>
              <div style={{ fontSize:28, fontWeight:900, fontFamily:"'Space Grotesk',sans-serif", color:"var(--red)" }}>
                ±{(metrics.volatility * 100).toFixed(2)}%
              </div>
              <div style={{ fontSize:12, color:"var(--text-muted)" }}>Annualised, based on historical standard deviation</div>
            </div>
            <div className="divider" />
            <div>
              <div className="stat-label">Sharpe Ratio</div>
              <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                <div style={{ fontSize:28, fontWeight:900, fontFamily:"'Space Grotesk',sans-serif", color:sharpeColor }}>
                  {metrics.sharpe.toFixed(2)}
                </div>
                <span className={`badge ${metrics.sharpe < 1 ? "badge-red" : metrics.sharpe < 2 ? "badge-gold" : "badge-green"}`}>
                  {metrics.sharpe < 1 ? "Below avg" : metrics.sharpe < 2 ? "Good" : "Excellent"}
                </span>
              </div>
              <div style={{ fontSize:12, color:"var(--text-muted)" }}>
                {sharpeLabel}. Risk-free rate: 4.5% (US T-bill).
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ETF table */}
      <div className="card" style={{ marginBottom:20, padding:0, overflow:"hidden" }}>
        <div style={{ padding:"18px 24px", borderBottom:"1px solid var(--border)" }}>
          <h3 style={{ fontSize:15, color:"var(--text-gold)" }}>Complete ETF List</h3>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th style={{ paddingLeft:24 }}>Ticker</th><th>Name</th><th>Asset Class</th>
              <th>Weight</th><th>Target Amount</th><th>Hist. Return</th><th>Expense</th>
            </tr>
          </thead>
          <tbody>
            {holdings.map(h => (
              <tr key={h.etf.ticker}>
                <td style={{ paddingLeft:24 }}>
                  <span style={{ fontWeight:800, color:"var(--text-gold)", fontFamily:"'Space Grotesk',sans-serif" }}>
                    {h.etf.ticker}
                  </span>
                </td>
                <td style={{ maxWidth:200, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{h.etf.name}</td>
                <td><span className="badge badge-muted" style={{ fontSize:10 }}>{h.etf.assetClass}</span></td>
                <td style={{ fontWeight:700, color:"var(--text-gold)" }}>{h.weight}%</td>
                <td style={{ fontWeight:600 }}>{money(capitalUSD * h.weight / 100)}</td>
                <td style={{ fontWeight:600, color:"var(--green)" }}>{(h.etf.historicalAnnualReturn * 100).toFixed(1)}%</td>
                <td style={{ color:"var(--text-secondary)" }}>{(h.etf.expenseRatio * 100).toFixed(2)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
        {/* Totals row */}
        <div style={{ display:"flex", justifyContent:"space-between", padding:"14px 24px", background:"var(--bg-elevated)", borderTop:"1px solid var(--border)" }}>
          <span style={{ fontWeight:600, color:"var(--text-secondary)", fontSize:13 }}>Portfolio Total</span>
          <div style={{ display:"flex", gap:32 }}>
            <span style={{ fontWeight:800, color:"var(--text-gold)" }}>{holdings.reduce((s,h)=>s+h.weight,0)}%</span>
            <span style={{ fontWeight:800, color:"var(--text-primary)" }}>{money(capitalUSD)}</span>
          </div>
        </div>
      </div>

      {/* Info block */}
      <div style={{ padding:"14px 18px", background:"rgba(249,200,70,0.04)", border:"1px solid var(--border)", borderRadius:12, marginBottom:20, fontSize:13, color:"var(--text-secondary)", lineHeight:1.7 }}>
        <strong style={{ color:"var(--text-gold)" }}>📄 Paper trading only.</strong> No real money will be moved. Virtual buy orders will be executed atomically at current ETF prices. Your full transaction history will be recorded from this moment.
      </div>

      {error && (
        <div style={{ padding:"12px 16px", background:"rgba(239,68,68,0.08)", border:"1px solid rgba(239,68,68,0.2)", borderRadius:10, color:"var(--red)", fontSize:14, marginBottom:20 }}>
          {error}
        </div>
      )}

      <div style={{ display:"flex", gap:12, justifyContent:"flex-end" }}>
        <button className="btn-ghost" onClick={onBack}>← Edit ETFs</button>
        <button id="create-portfolio-btn" className="btn-primary" onClick={createPortfolio} disabled={loading}>
          {loading ? "Creating portfolio…" : "🚀 Create My Portfolio"}
        </button>
      </div>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function PortfolioBuildPage() {
  const [stage, setStage]         = useState<Stage>("allocation");
  const [allocPcts, setAllocPcts] = useState({ equity: 55, bond: 35, alt: 10 });
  const [holdings, setHoldings]   = useState<HoldingDraft[]>([]);
  const [capitalUSD, setCapitalUSD] = useState(10000);

  // Try to load the user's capital from profile
  useEffect(() => {
    fetch("/api/kuberaa/profile")
      .then(r => r.json())
      .then(d => { if (d.capitalUSD) setCapitalUSD(Number(d.capitalUSD)); })
      .catch(() => {});
  }, []);

  const STAGE_LABELS = ["1. Allocation", "2. ETF Selection", "3. Confirm"];
  const stageIdx     = stage === "allocation" ? 0 : stage === "etf-selection" ? 1 : 2;

  return (
    <div style={{ minHeight:"calc(100vh - 60px)", padding:"40px 24px 80px" }}>
      {/* Stage indicator */}
      <div style={{ maxWidth:900, margin:"0 auto 32px" }}>
        <div style={{ display:"flex", alignItems:"center", gap:0 }}>
          {STAGE_LABELS.map((label, i) => (
            <div key={i} style={{ display:"flex", alignItems:"center", flex: i < STAGE_LABELS.length - 1 ? 1 : "none" }}>
              <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                <div style={{
                  width:30, height:30, borderRadius:"50%", flexShrink:0,
                  display:"flex", alignItems:"center", justifyContent:"center",
                  fontSize:13, fontWeight:700,
                  background: i < stageIdx ? "rgba(34,197,94,0.15)" : i === stageIdx ? "linear-gradient(135deg, #f9c846, #f5a623)" : "var(--bg-elevated)",
                  color: i < stageIdx ? "var(--green)" : i === stageIdx ? "#0d0a00" : "var(--text-muted)",
                  border: i < stageIdx ? "1px solid rgba(34,197,94,0.3)" : "1px solid var(--border)",
                  boxShadow: i === stageIdx ? "0 2px 10px rgba(249,200,70,0.35)" : "none",
                }}>
                  {i < stageIdx ? "✓" : i + 1}
                </div>
                <span style={{ fontSize:14, fontWeight: i === stageIdx ? 700 : 400, color: i === stageIdx ? "var(--text-gold)" : "var(--text-muted)" }}>
                  {label}
                </span>
              </div>
              {i < STAGE_LABELS.length - 1 && (
                <div style={{ flex:1, height:1, background: i < stageIdx ? "var(--green)" : "var(--border)", margin:"0 16px", transition:"background 0.3s" }} />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Stage content */}
      <div style={{ maxWidth:900, margin:"0 auto" }}>
        {stage === "allocation" && (
          <AllocationStage
            capitalUSD={capitalUSD}
            onNext={(e, b, a) => {
              setAllocPcts({ equity: e, bond: b, alt: a });
              setStage("etf-selection");
            }}
          />
        )}
        {stage === "etf-selection" && (
          <ETFSelectionStage
            equity={allocPcts.equity}
            bond={allocPcts.bond}
            alt={allocPcts.alt}
            capitalUSD={capitalUSD}
            onNext={(h) => { setHoldings(h); setStage("confirm"); }}
          />
        )}
        {stage === "confirm" && (
          <ConfirmStage
            holdings={holdings}
            capitalUSD={capitalUSD}
            onBack={() => setStage("etf-selection")}
          />
        )}
      </div>
    </div>
  );
}
