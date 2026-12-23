import { useMemo, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import ItemDetails from "@/components/ItemDetails";
import { applyColumnFilters, ColumnFilters, needByText, NO_COLUMN_FILTERS, numberTest, byUrgency, grossFor, Material, netRequiredFor, projectedFor, readPlanningFile, Status, statusFor, STATUSES, supplyFor, surplusFor, usableFor } from "@/lib/planning";
import { ArrowDownToLine, ArrowUpRight, Bell, CalendarDays, Check, ChevronRight, CircleHelp, Download, FileSpreadsheet, Filter, PackageCheck, Plus, RefreshCw, Search, Settings2, Upload, X, Zap } from "lucide-react";

const money = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const shortDate = (d: Date) => d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const keyOf = (m: Material) => `${m.itemCode}|${m.whse}`;
const ROW_LIMIT = 200;
const tooltipStyle = { background: "#1d2329", border: "1px solid #3a444d", borderRadius: 8, fontSize: 12 };
const tick = { fontSize: 10, fill: "#8f9ba2" };

function StatusBadge({ status }: { status: Status }) {
  const style = { Shortage: "danger", "At risk": "warn", "Needs ordering": "info", Sufficient: "ok" }[status];
  return <span className={`status ${style}`}><span className="dot" />{status}</span>;
}

export default function Home() {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [selectedKey, setSelectedKey] = useState("");
  const [columns, setColumns] = useState<ColumnFilters>(NO_COLUMN_FILTERS);
  const [detailItem, setDetailItem] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [warehouse, setWarehouse] = useState("All warehouses");
  const [status, setStatus] = useState<Status | "All statuses">("All statuses");
  const [showImport, setShowImport] = useState(false);
  const [showAction, setShowAction] = useState(false);
  const [actionState, setActionState] = useState("Open");
  const fileRef = useRef<HTMLInputElement>(null);

  // Search and warehouse set the scope for the summary cards; status narrows the table and charts.
  const scope = useMemo(() => materials.filter(m => {
    const hay = `${m.itemCode} ${m.whse} ${m.supplier}`.toLowerCase();
    return hay.includes(query.trim().toLowerCase()) && (warehouse === "All warehouses" || m.whse === warehouse);
  }), [materials, query, warehouse]);
  const filtered = useMemo(() => applyColumnFilters(scope.filter(m => status === "All statuses" || statusFor(m) === status), columns).sort(byUrgency), [scope, status, columns]);
  const clearAll = () => { setQuery(""); setWarehouse("All warehouses"); setStatus("All statuses"); setColumns(NO_COLUMN_FILTERS); };
  const openItem = (m: Material) => { setSelectedKey(keyOf(m)); setDetailItem(m.itemCode); };
  const filtering = query !== "" || warehouse !== "All warehouses" || status !== "All statuses" || Object.values(columns).some(Boolean);
  const columnInput = (key: keyof ColumnFilters, label: string, numeric = false) => <input aria-label={`Filter by ${label}`} value={columns[key]} placeholder={numeric ? "e.g. >0" : "Filter"} aria-invalid={numeric && !numberTest(columns[key])} onChange={e => setColumns(c => ({ ...c, [key]: e.target.value }))}/>;
  const counts = useMemo(() => ({
    shortage: scope.filter(m => statusFor(m) === "Shortage").length,
    order: scope.filter(m => statusFor(m) !== "Sufficient").length,
    items: new Set(scope.filter(m => netRequiredFor(m) > 0).map(m => m.itemCode)).size,
    warehouses: new Set(scope.filter(m => netRequiredFor(m) > 0).map(m => m.whse)).size,
  }), [scope]);
  const selected: Material | undefined = filtered.find(m => keyOf(m) === selectedKey) ?? filtered[0];
  const unit = selected?.unit || "units";
  const detailChart = selected ? [
    { name: "Usable stock", qty: usableFor(selected) },
    { name: "Open PO", qty: selected.po },
    ...(selected.openProd ? [{ name: "Production", qty: selected.openProd }] : []),
    ...(selected.incomingTransfer ? [{ name: "Transfer in", qty: selected.incomingTransfer }] : []),
    { name: "Sales demand", qty: selected.demand },
    { name: "Required", qty: netRequiredFor(selected) },
  ] : [];
  const topChart = filtered.filter(m => netRequiredFor(m) > 0).sort((a, b) => netRequiredFor(b) - netRequiredFor(a)).slice(0, 10)
    .map(m => ({ name: `${m.itemCode} · ${m.whse}`, required: netRequiredFor(m) }));
  const orderBy = selected?.needBy && selected.leadTime !== null ? shortDate(new Date(Date.parse(selected.needBy) - selected.leadTime * 86400000)) : "Not provided";

  function handleFile(file?: File) {
    if (!file) return;
    const isWorkbook = /\.xlsx?$/i.test(file.name);
    const reader = new FileReader();
    reader.onload = e => { try {
      const rows = readPlanningFile(e.target?.result as ArrayBuffer | string);
      setMaterials(rows); setSource(file.name); clearAll(); setDetailItem(null); setSelectedKey(""); setShowImport(false);
      toast.success(`${rows.length} planning rows loaded`, { description: "Calculations refreshed from your file." });
    } catch (err) { toast.error("Import needs attention", { description: err instanceof Error ? err.message : "Check the header names and try again." }); } };
    if (isWorkbook) reader.readAsArrayBuffer(file); else reader.readAsText(file);
    if (fileRef.current) fileRef.current.value = "";
  }
  function exportData() {
    const cell = (v: string | number) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
    const csv = [["Item Code", "Whse", "Goal (SO Stock)", "In Hand", "In Purchase Order", "Required Stock", "Status", "Projected Stock"], ...filtered.map(m => [m.itemCode, m.whse, m.goal, m.inHand, m.po, netRequiredFor(m), statusFor(m), projectedFor(m)])].map(r => r.map(cell).join(",")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], {type:"text/csv"})); a.download = "mrp-control-tower.csv"; a.click();
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Zap size={18} fill="currentColor" /></div><div><strong>MRP</strong><span>CONTROL TOWER</span></div></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav><a className="active"><span className="nav-icon">⌂</span>Overview</a><a><PackageCheck size={17}/>Materials</a><a><CalendarDays size={17}/>Orders timeline</a><a><Check size={17}/>Actions <b>{counts.order}</b></a></nav>
      <div className="sidebar-bottom"><a><Settings2 size={17}/>Planning rules</a><a><CircleHelp size={17}/>Help & definitions</a><div className="user-chip"><div className="avatar">LP</div><div><strong>Local preview</strong><small>Browser-only demo</small></div><ChevronRight size={14}/></div></div>
    </aside>
    <main className="main">
      <header className="topbar"><div><div className="eyebrow">OPERATIONS / MATERIAL PLANNING</div><h1>Material planning overview <span>↗</span></h1><p>{source ? `Imported from ${source}` : "Import a planning snapshot to begin"}</p></div><div className="top-actions"><span className="updated"><span className="live-dot"/>{source ? "Imported · browser only" : "No file loaded · browser-only preview"}</span><button className="icon-btn"><Bell size={18}/><i /></button><button className="import-btn" onClick={() => setShowImport(true)}><Upload size={16}/> Import Excel</button></div></header>
      <section className="summary-grid">
        <div className="kpi kpi-risk"><div className="kpi-top"><span className="kpi-label">SHORTAGES</span><span className="kpi-icon"><ArrowDownToLine size={16}/></span></div><div className="kpi-value">{counts.shortage}<small> lines</small></div><div className="kpi-note danger-text">Needs action now <ArrowUpRight size={14}/></div></div>
        <div className="kpi"><div className="kpi-top"><span className="kpi-label">NEEDS ACTION</span><span className="kpi-icon amber"><RefreshCw size={16}/></span></div><div className="kpi-value">{counts.order}<small> lines</small></div><div className="kpi-note">In {counts.warehouses} warehouses</div></div>
        <div className="kpi"><div className="kpi-top"><span className="kpi-label">ITEMS SHORT</span><span className="kpi-icon blue"><CalendarDays size={16}/></span></div><div className="kpi-value">{counts.items}<small> items</small></div><div className="kpi-note amber-text">Distinct item codes with a requirement</div></div>
        <div className="kpi"><div className="kpi-top"><span className="kpi-label">LINES IN VIEW</span><span className="kpi-icon green"><Check size={16}/></span></div><div className="kpi-value">{scope.length}<small> lines</small></div><div className="kpi-note green-text">Item and warehouse combinations</div></div>
      </section>
      <section className="attention-bar"><div className="pulse"><span/>Priority queue <strong>{counts.order} actions</strong></div><div className="attention-copy"><strong>Start with shortages, largest requirement first.</strong> {counts.shortage} lines are below zero projected stock.</div><button onClick={() => {setStatus("Shortage"); document.getElementById("material-table")?.scrollIntoView({behavior:"smooth"})}}>View priority list <ChevronRight size={15}/></button></section>
      <div className="toolbar"><div className="search-box"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search item, warehouse or supplier..."/></div><div className="filter-wrap"><Filter size={15}/><select value={warehouse} onChange={e=>setWarehouse(e.target.value)}><option>All warehouses</option>{Array.from(new Set(materials.map(m=>m.whse))).sort().map(w=><option key={w}>{w}</option>)}</select><select value={status} onChange={e=>setStatus(e.target.value as Status | "All statuses")}><option>All statuses</option>{STATUSES.map(x=><option key={x}>{x}</option>)}</select>{filtering && <button className="clear" onClick={clearAll}>Clear all <X size={13}/></button>}</div><button className="export-btn" onClick={exportData}><Download size={15}/> Export</button></div>
      <div className="content-grid"><section className="panel table-panel" id="material-table"><div className="panel-head"><div><h2>Material watchlist</h2><p>Sorted by status, then required quantity · {filtered.length > ROW_LIMIT ? `showing first ${ROW_LIMIT} of ${filtered.length} matching rows` : `${filtered.length} of ${materials.length} rows`}</p></div><button className="view-all" onClick={clearAll}>View all <ChevronRight size={14}/></button></div><p className="filter-hint">Number columns accept 5, &gt;0, &lt;=100 or 10..50. Select a row to see item details.</p><div className="table-scroll" style={{maxHeight:620,overflowY:"auto"}}><table><thead><tr><th>Material / warehouse</th><th>Status</th><th className="num">In Hand</th><th className="num">Incoming PO</th><th className="num">Required</th><th className="num">Projected</th><th>Need-by</th><th><span className="sr-only">Open</span></th></tr><tr className="filter-row"><th>{columnInput("material", "material or warehouse")}</th><th><select aria-label="Filter by status" value={status} onChange={e=>setStatus(e.target.value as Status | "All statuses")}><option value="All statuses">All</option>{STATUSES.map(x=><option key={x}>{x}</option>)}</select></th><th>{columnInput("inHand", "in hand", true)}</th><th>{columnInput("po", "incoming PO", true)}</th><th>{columnInput("required", "required", true)}</th><th>{columnInput("projected", "projected", true)}</th><th>{columnInput("needBy", "need-by date")}</th><th></th></tr></thead><tbody>{filtered.slice(0, ROW_LIMIT).map((m, i) => <tr key={`${m.itemCode}-${m.whse}-${i}`} onClick={()=>openItem(m)} className={selected === m ? "selected-row" : ""}><td><div className="material-name"><span className="material-avatar">{m.itemCode.slice(0,2)}</span><div><button type="button" className="item-link" aria-haspopup="dialog" onClick={e=>{e.stopPropagation();openItem(m)}}>{m.itemCode}</button><small>{[m.whse, m.unit, m.makeBuy].filter(Boolean).join(" · ")}</small></div></div></td><td><StatusBadge status={statusFor(m)}/></td><td className="num">{money(m.inHand)}</td><td className="num">{money(m.po)}</td><td className="num">{money(netRequiredFor(m))}</td><td className={`num projected ${projectedFor(m)<0?"negative":""}`}>{money(projectedFor(m))}</td><td><span className="date"><CalendarDays size={13}/>{needByText(m.needBy)}</span></td><td><ChevronRight size={16} className="row-arrow"/></td></tr>)}</tbody></table>{!filtered.length && <p style={{padding:"16px 19px",margin:0}}>No rows match. Clear the filters to see all rows.</p>}</div></section>
      {selected && <aside className="panel detail-panel"><div className="detail-head"><div><span className="eyebrow">MATERIAL DETAIL</span><h2>{selected.itemCode}</h2><p>{selected.whse} · {selected.supplier}</p></div><StatusBadge status={statusFor(selected)}/></div><div className="explain"><div className="explain-title"><span className="explain-icon">!</span><div><strong>{statusFor(selected)} explained</strong><p>{statusFor(selected) === "Sufficient" ? "Stock and incoming supply cover the requirement." : `${money(netRequiredFor(selected))} ${unit} still required.`}</p></div></div><div className="formula">{selected.providedRequired === undefined
  ? <><span>Total supply</span><b>{money(supplyFor(selected))}</b><i>−</i><span>Gross requirement incl. safety</span><b>{money(grossFor(selected))}</b><i>+</i><span>Safety</span><b>{money(selected.safety)}</b><i>= Projected</i><strong>{money(projectedFor(selected))}</strong></>
  : <><span>Required Stock from your file</span><strong>{money(selected.providedRequired)}</strong><span>In hand {money(selected.inHand)} · Open PO {money(selected.po)} · Sales demand {money(selected.demand)}</span></>}</div></div><div className="detail-metrics"><div><span>FINAL REQUIRED</span><strong>{money(netRequiredFor(selected))} <small>{unit}</small></strong></div><div><span>ORDER BY</span><strong>{orderBy}</strong></div><div><span>SURPLUS STOCK</span><strong>{money(surplusFor(selected))} <small>{unit}</small></strong></div><div><span>LEAD TIME</span><strong>{selected.leadTime === null ? "Not provided" : <>{selected.leadTime} <small>days</small></>}</strong></div></div><div className="mini-chart"><div className="chart-label"><span>Supply and demand ({unit})</span></div><ResponsiveContainer width="100%" height={180}><BarChart data={detailChart} margin={{top:18}}><CartesianGrid stroke="#303840" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="name" interval={0} tick={tick} axisLine={false} tickLine={false}/><YAxis hide domain={[0,"auto"]}/><Tooltip cursor={false} contentStyle={tooltipStyle} formatter={(v)=>[`${money(Number(v))} ${unit}`,"Quantity"]}/><Bar dataKey="qty" fill="#c87941" isAnimationActive={false}><LabelList dataKey="qty" position="top" fontSize={10} fill="#d2d9dc" formatter={(v)=>money(Number(v))}/></Bar></BarChart></ResponsiveContainer></div><div className="next-action"><div><span className="eyebrow">RECOMMENDED NEXT STEP</span><strong>{statusFor(selected) === "Sufficient" ? "Monitor — no action needed" : `${selected.makeBuy === "Buy" ? "Raise purchase order" : selected.makeBuy === "Make" ? "Plan production" : "Buy or make"}: at least ${money(netRequiredFor(selected))} ${unit}`}</strong></div><button onClick={()=>setShowAction(true)}><Plus size={16}/> Record action</button></div></aside>}</div>
      <section className="panel" style={{marginTop:14}}><div className="panel-head"><div><h2>Largest required quantities</h2><p>Top 10 item and warehouse lines in the current filters. Units can differ by item.</p></div></div>{topChart.length ? <ResponsiveContainer width="100%" height={topChart.length * 30 + 40}><BarChart data={topChart} layout="vertical" margin={{left:10,right:70,bottom:8}}><CartesianGrid stroke="#303840" strokeDasharray="3 3" horizontal={false}/><XAxis type="number" tick={tick} tickFormatter={(v)=>money(Number(v))}/><YAxis type="category" dataKey="name" width={200} interval={0} tick={tick}/><Tooltip cursor={false} contentStyle={tooltipStyle} formatter={(v)=>[money(Number(v)),"Required quantity"]}/><Bar dataKey="required" fill="#c87941" isAnimationActive={false}><LabelList dataKey="required" position="right" fontSize={10} fill="#d2d9dc" formatter={(v)=>money(Number(v))}/></Bar></BarChart></ResponsiveContainer> : <p style={{padding:"0 19px 16px"}}>Nothing is required for these filters.</p>}</section>
      <footer><span><span className="live-dot"/> Required Stock is taken from your file when it has that column</span><span>Need help? <a>View definitions</a></span></footer>
    </main>
    <ItemDetails materials={materials} itemCode={detailItem} sample={source === null} onClose={()=>setDetailItem(null)}/>
    {showImport && <div className="modal-backdrop" onClick={()=>setShowImport(false)}><div className="modal" onClick={e=>e.stopPropagation()}><button className="modal-close" onClick={()=>setShowImport(false)}><X size={18}/></button><div className="modal-icon"><FileSpreadsheet size={22}/></div><h2>Import planning data</h2><p>Upload an Excel workbook or CSV export. Your columns should include the six core headers below.</p><div className="header-preview"><span>Item Code</span><span>Whse</span><span>Goal (SO Stock)</span><span>In Hand</span><span>In Purchase Order</span><span>Required Stock</span><span>Open Sales Order Qty</span><span>Safety Stock</span><span>Open Production Order Qty</span><span>Incoming Inventory Transfer Qty</span></div><label className="dropzone"><input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,.txt" onChange={e=>handleFile(e.target.files?.[0])}/><Upload size={22}/><strong>Choose an Excel or CSV file</strong><span>or drag and drop it here</span></label><p className="modal-footnote"><CircleHelp size={14}/> SQL/MRP fields are recognized by name; missing optional values default to zero and should be reviewed.</p></div></div>}
    {showAction && selected && <div className="modal-backdrop" onClick={()=>setShowAction(false)}><div className="modal action-modal" onClick={e=>e.stopPropagation()}><button className="modal-close" onClick={()=>setShowAction(false)}><X size={18}/></button><div className="eyebrow">FOLLOW-UP ACTION</div><h2>{selected.itemCode}</h2><p>Record what will happen next. Completing this action will not clear the material risk.</p><div className="form-grid"><label>Action type<select><option>Raise purchase order</option><option>Chase supplier</option><option>Move stock</option><option>Plan production</option></select></label><label>Progress<select value={actionState} onChange={e=>setActionState(e.target.value)}><option>Open</option><option>In progress</option><option>Done</option></select></label><label>Owner<input defaultValue={selected.owner === "Unassigned" ? "" : selected.owner} placeholder="Assign an owner"/></label><label>Due date<input type="date" defaultValue={selected.needBy}/></label><label className="full">Order number<input placeholder="e.g. PO-10482"/></label><label className="full">Note<textarea placeholder="Add a short note for the next planner..."/></label></div><button className="primary-action" onClick={()=>{setShowAction(false);toast.success("Action recorded",{description:`${actionState} · ${selected.itemCode}`})}}><Check size={16}/> Save action</button></div></div>}
  </div>;
}
