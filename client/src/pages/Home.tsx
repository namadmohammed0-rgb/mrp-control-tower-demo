import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import {
  ArrowDownToLine,
  ArrowUpRight,
  Bell,
  CalendarDays,
  Check,
  ChevronRight,
  CircleHelp,
  Download,
  FileSpreadsheet,
  Filter,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Upload,
  X,
  Zap,
} from "lucide-react";
import {
  calculate,
  displayDate,
  emptyFilters,
  filterMaterials,
  formatQty,
  materialKey,
  missingPlanningFields,
  statuses,
  summarize,
  warehouseComparison,
  type Filters,
  type Material,
  type Status,
} from "@shared/mrp";
import { exportPlanningCsv, readPlanningFile } from "@/lib/mrpImport";

const statusStyle = {
  Shortage: "danger",
  "At risk": "warn",
  "Needs ordering": "info",
  Sufficient: "ok",
};
const statusColor = {
  Shortage: "#df7864",
  "At risk": "#dfa34f",
  "Needs ordering": "#73a7cb",
  Sufficient: "#65b77f",
};
const tooltipStyle = {
  background: "#1d2329",
  border: "1px solid #3a444d",
  borderRadius: 8,
  fontSize: 12,
};
const dateLabel = (m: Material) => displayDate(m.needBy);
const blank = "Not supplied";

function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={`status ${statusStyle[status]}`}>
      <span className="dot" />
      {status}
    </span>
  );
}

type FollowUp = {
  materialId: string;
  type: string;
  progress: string;
  owner: string;
  due: string;
  orderNumber: string;
  note: string;
};
const actionTypes = [
  "Raise purchase order",
  "Chase supplier",
  "Move stock",
  "Plan production",
  "Review procurement method",
];

function MaterialDetail({
  m,
  filtered,
  onAction,
  followUps,
}: {
  m: Material;
  filtered: Material[];
  onAction: () => void;
  followUps: FollowUp[];
}) {
  const c = calculate(m);
  const qty = (n: number) => `${formatQty(n)}${m.unit ? " " + m.unit : ""}`;
  const comparison = warehouseComparison(filtered, m);
  const missing = missingPlanningFields(m);
  const recommendation =
    c.required > 0
      ? m.makeBuy
        ? `${m.makeBuy === "Make" ? "Plan production" : "Raise purchase order"} for ${qty(c.orderQty)}`
        : `Confirm make/buy method for ${qty(c.orderQty)} required after lot sizing`
      : c.status === "At risk"
        ? "Confirm open receipt dates and availability"
        : "Monitor — no additional order required";
  const explanation =
    c.status === "Shortage"
      ? `Projected stock is ${qty(Math.abs(c.projected))} below zero. Additional stock is needed.`
      : c.status === "Needs ordering"
        ? `Demand is covered, but projected stock is ${qty(c.required)} below the supplied safety-stock target.`
        : c.status === "At risk"
          ? "The requirement is covered only if the open receipts arrive in time. Receipt timing is not available in this snapshot."
          : "The requirement is covered by usable stock, including any supplied safety-stock target.";
  return (
    <aside className="panel detail-panel">
      <div className="detail-head">
        <div>
          <span className="eyebrow">MATERIAL DETAIL</span>
          <h2>{m.itemCode}</h2>
          <p>
            {m.whse} · {m.supplier ?? "Supplier not supplied"} ·{" "}
            {m.unit ?? "UOM not supplied"}
          </p>
        </div>
        <StatusBadge status={c.status} />
      </div>
      <div className="explain">
        <div className="explain-title">
          <span className={`explain-icon ${statusStyle[c.status]}`}>
            {c.status === "Sufficient" ? <Check size={14} /> : "!"}
          </span>
          <div>
            <strong>{c.status} explained</strong>
            <p>{explanation}</p>
          </div>
        </div>
        <div className="formula-caption">
          Projected stock = usable stock + open receipts − demand
        </div>
        <div className="formula">
          <span>Usable stock</span>
          <b>{formatQty(c.usable)}</b>
          <i>+</i>
          <span>Open receipts</span>
          <b>{formatQty(c.receipts)}</b>
          <i>−</i>
          <span>Demand</span>
          <b>{formatQty(c.demand)}</b>
          <i>=</i>
          <strong className={c.projected < 0 ? "danger-text" : "green-text"}>
            {formatQty(c.projected)}
          </strong>
        </div>
        <div className="formula-caption">
          Required = MAX(0, demand + safety stock − total supply)
        </div>
        <div className="formula">
          <b>{formatQty(c.demand)}</b>
          <i>+</i>
          <b>
            {m.safety === undefined ? "0* (not supplied)" : formatQty(c.safety)}
          </b>
          <i>−</i>
          <b>{formatQty(c.supply)}</b>
          <i>→</i>
          <strong className={c.required > 0 ? "danger-text" : "green-text"}>
            {formatQty(c.required)}
          </strong>
        </div>
      </div>
      <div className="detail-metrics">
        <div>
          <span>REQUIRED STOCK</span>
          <strong>{qty(c.required)}</strong>
        </div>
        <div>
          <span>ORDER BY (CALENDAR DAYS)</span>
          <strong>
            {c.required === 0
              ? "Not needed"
              : c.orderBy
                ? displayDate(c.orderBy)
                : blank}
          </strong>
        </div>
        <div>
          <span>SURPLUS STOCK</span>
          <strong>{qty(c.surplus)}</strong>
        </div>
        <div>
          <span>LEAD TIME</span>
          <strong>
            {m.leadTime === undefined ? blank : `${m.leadTime} days`}
          </strong>
        </div>
      </div>
      <div className="mini-chart">
        <div className="chart-label">
          <span>Warehouse comparison · {m.itemCode}</span>
        </div>
        <p className="chart-note">
          Visible rows for this item · {m.unit ?? "quantity (UOM not supplied)"}{" "}
          · snapshot, not a dated forecast
        </p>
        <ResponsiveContainer
          width="100%"
          height={Math.max(174, Math.min(360, 80 + comparison.length * 58))}
        >
          <BarChart
            data={comparison}
            layout="vertical"
            margin={{ top: 8, right: 10, left: 0, bottom: 5 }}
            barCategoryGap="23%"
          >
            <CartesianGrid
              stroke="#303840"
              strokeDasharray="3 3"
              horizontal={false}
            />
            <XAxis
              type="number"
              tick={{ fontSize: 11, fill: "#a2afb8" }}
              tickFormatter={formatQty}
              domain={[
                Math.min(0, ...comparison.map(r => r.supply)),
                (max: number) => Math.max(1, max),
              ]}
            />
            <YAxis
              type="category"
              dataKey="warehouse"
              tick={{ fontSize: 11, fill: "#a2afb8" }}
              width={77}
              interval={0}
            />
            <ReferenceLine x={0} stroke="#75818a" />
            <Tooltip
              contentStyle={tooltipStyle}
              itemStyle={{ color: "#e7edf0" }}
              formatter={v => qty(Number(v))}
              cursor={{ fill: "#30384066" }}
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar
              dataKey="gross"
              name="Gross requirement"
              fill="#c87941"
              radius={[0, 3, 3, 0]}
              isAnimationActive={false}
            />
            <Bar
              dataKey="supply"
              name="Total supply"
              fill="#73a1d1"
              radius={[0, 3, 3, 0]}
              isAnimationActive={false}
            />
            <Bar
              dataKey="required"
              name="Required stock"
              fill="#df7864"
              radius={[0, 3, 3, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
        <p className="chart-note">
          Surplus at another warehouse is not automatically allocated as a
          transfer.
        </p>
      </div>
      <div className="detail-breakdown">
        <h3>Demand and supply breakdown</h3>
        <dl>
          {[
            ["Goal (open SO)", m.goal],
            ["Total open SO used", c.sales],
            ["Reserve invoice demand", m.reserveInvoice],
            ["Existing production demand", m.existingProdDemand],
            ["New BOM demand (imported)", m.newBomDemand],
            ["Outgoing transfer", m.outgoingTransfer],
            ["Safety stock", m.safety],
            ["Gross requirement", c.gross],
            ["Stock in hand", m.inHand],
            ["Restricted stock", m.restrictedStock],
            ["Usable stock", c.usable],
            ["Open purchase order", m.po],
            ["Open production", m.openProd],
            ["Incoming transfer", m.incomingTransfer],
            ["Total supply", c.supply],
            ["Projected stock", c.projected],
            ["Imported required stock", m.sourceRequired],
            ["Calculated required stock", c.required],
          ].map(([label, value]) => (
            <div key={String(label)}>
              <dt>{label}</dt>
              <dd>{typeof value === "number" ? qty(value) : "—"}</dd>
            </div>
          ))}
        </dl>
        {c.mismatch && (
          <p className="data-warning">
            Imported Required Stock differs by {qty(c.sourceDifference!)}{" "}
            (calculated minus imported). The calculated requirement is used
            throughout.
          </p>
        )}
        {missing.length > 0 && (
          <p className="chart-note">
            * Not included because not supplied: {missing.join(", ")}. Missing
            quantities are excluded, not verified as zero.
          </p>
        )}
      </div>
      <div className="next-action">
        <div>
          <span className="eyebrow">RECOMMENDED NEXT STEP</span>
          <strong>{recommendation}</strong>
          {c.required > 0 && (
            <p className="chart-note">
              Before any new transfer; MOQ / order multiple applied only if
              supplied.
            </p>
          )}
        </div>
        <button onClick={onAction}>
          <Plus size={16} /> Record action
        </button>
      </div>
      {followUps.length > 0 && (
        <div className="detail-breakdown">
          <h3>Recorded actions · this session</h3>
          {followUps.map((a, i) => (
            <div key={i} className="saved-action">
              <strong>
                {a.type} · {a.progress}
              </strong>
              <p>
                {a.owner || "Unassigned"}
                {a.due ? " · " + displayDate(a.due) : ""}
                {a.orderNumber ? " · " + a.orderNumber : ""}
              </p>
              {a.note && <p>{a.note}</p>}
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}

export default function Home() {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [source, setSource] = useState("No planning file loaded");
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [showImport, setShowImport] = useState(false);
  const [action, setAction] = useState<FollowUp | null>(null);
  const [savedActions, setSavedActions] = useState<FollowUp[]>([]);
  const filtered = useMemo(
    () => filterMaterials(materials, filters),
    [materials, filters]
  );
  const selected =
    filtered.find(m => materialKey(m) === selectedKey) ?? filtered[0];
  const counts = useMemo(() => summarize(filtered), [filtered]);
  const options = (key: "whse" | "itemGroup") =>
    Array.from(
      new Set(materials.map(m => m[key]).filter((v): v is string => !!v))
    ).sort();
  const hasDates = materials.some(m => m.needBy);
  const groups = options("itemGroup");
  const hasFilter = Object.values(filters).some(Boolean);
  const invalidDates = !!(
    filters.from &&
    filters.to &&
    filters.from > filters.to
  );
  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    setFilters(prev => ({ ...prev, [key]: value }));
  const resetFilters = () => setFilters(emptyFilters);

  async function handleFile(file?: File) {
    if (!file) return;
    try {
      const input = /\.xlsx?$/i.test(file.name)
        ? await file.arrayBuffer()
        : await file.text();
      const { materials: rows, sheetName } = readPlanningFile(input);
      setMaterials(rows);
      setSource(
        `${file.name}${/\.xlsx?$/i.test(file.name) ? " · " + sheetName : ""}`
      );
      setLoadedAt(new Date());
      setSelectedKey(materialKey(rows[0]));
      resetFilters();
      setShowImport(false);
      setSavedActions([]);
      const summary = summarize(rows);
      toast.success(`${rows.length} planning rows loaded`, {
        description: summary.mismatches
          ? `${summary.mismatches} source requirement differences; calculated values are shown.`
          : "Calculations refreshed from your file.",
      });
    } catch (err) {
      toast.error("Import needs attention", {
        description:
          err instanceof Error
            ? err.message
            : "Check the header names and try again.",
      });
    }
  }

  function exportData() {
    const url = URL.createObjectURL(
      new Blob(["\uFEFF", exportPlanningCsv(filtered)], {
        type: "text/csv;charset=utf-8",
      })
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "mrp-control-tower.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function openAction(m: Material) {
    const c = calculate(m);
    setAction({
      materialId: materialKey(m),
      type:
        c.status === "At risk"
          ? "Chase supplier"
          : m.makeBuy === "Make"
            ? "Plan production"
            : m.makeBuy === "Buy"
              ? "Raise purchase order"
              : "Review procurement method",
      progress: "Open",
      owner: m.owner ?? "",
      due: c.orderBy ?? m.needBy ?? "",
      orderNumber: "",
      note: "",
    });
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <Zap size={18} fill="currentColor" />
          </div>
          <div>
            <strong>MRP</strong>
            <span>CONTROL TOWER</span>
          </div>
        </div>
        <div className="workspace-label">WORKSPACE</div>
        <nav>
          <a className="active" href="#overview">
            <span className="nav-icon">⌂</span>Overview
          </a>
          <a href="#material-table">
            <PackageCheck size={17} />
            Materials
          </a>
          <a
            aria-disabled="true"
            title="Dated movement records are not available in this snapshot"
          >
            <CalendarDays size={17} />
            Orders timeline
          </a>
          <a href="#material-table">
            <Check size={17} />
            Actions{" "}
            <b>{savedActions.filter(a => a.progress !== "Done").length}</b>
          </a>
        </nav>
        <div className="sidebar-bottom">
          <a href="#planning-definitions">
            <Settings2 size={17} />
            Planning rules
          </a>
          <a href="#planning-definitions">
            <CircleHelp size={17} />
            Help & definitions
          </a>
          <div className="user-chip">
            <div className="avatar">LP</div>
            <div>
              <strong>Local preview</strong>
              <small>Browser-only demo</small>
            </div>
            <ChevronRight size={14} />
          </div>
        </div>
      </aside>
      <main className="main" id="overview">
        <header className="topbar">
          <div>
            <div className="eyebrow">OPERATIONS / MATERIAL PLANNING</div>
            <h1>Material planning overview</h1>
            <p>{source}</p>
          </div>
          <div className="top-actions">
            <span className="updated">
              {loadedAt
                ? `Imported ${loadedAt.toLocaleString("en-IN")} · browser only`
                : "No file loaded · browser-only preview"}
            </span>
            <Bell
              size={18}
              className="notification-icon"
              aria-label="No live alerts"
            />
            <button className="import-btn" onClick={() => setShowImport(true)}>
              <Upload size={16} /> Import Excel
            </button>
          </div>
        </header>
        <section
          className="summary-grid"
          aria-label="Filtered planning summary"
        >
          <div className="kpi kpi-risk">
            <div className="kpi-top">
              <span className="kpi-label">SHORTAGES</span>
              <span className="kpi-icon">
                <ArrowDownToLine size={16} />
              </span>
            </div>
            <div className="kpi-value">
              {counts.shortage}
              <small> rows</small>
            </div>
            <div className="kpi-note danger-text">
              Projected below zero <ArrowUpRight size={14} />
            </div>
          </div>
          <div className="kpi">
            <div className="kpi-top">
              <span className="kpi-label">NEEDS ORDERING</span>
              <span className="kpi-icon amber">
                <RefreshCw size={16} />
              </span>
            </div>
            <div className="kpi-value">
              {counts.order}
              <small> rows</small>
            </div>
            <div className="kpi-note">
              Positive requirement · {counts.warehouses} warehouses
            </div>
          </div>
          <div className="kpi">
            <div className="kpi-top">
              <span className="kpi-label">RECEIPT DEPENDENT</span>
              <span className="kpi-icon blue">
                <CalendarDays size={16} />
              </span>
            </div>
            <div className="kpi-value">
              {counts.risk}
              <small> rows</small>
            </div>
            <div className="kpi-note amber-text">
              Late receipts: not measurable
            </div>
          </div>
          <div className="kpi">
            <div className="kpi-top">
              <span className="kpi-label">REQUIREMENT RECONCILIATION</span>
              <span className="kpi-icon green">
                <Check size={16} />
              </span>
            </div>
            <div className="kpi-value">
              {counts.checked ? `${counts.reconciled}/${counts.checked}` : "—"}
              <small> match</small>
            </div>
            <div
              className={`kpi-note ${counts.mismatches ? "amber-text" : "green-text"}`}
            >
              {counts.checked
                ? `${counts.mismatches} differences · ${filtered.length - counts.checked} not supplied`
                : "No imported Required Stock to compare"}
            </div>
          </div>
        </section>
        <section className="attention-bar">
          <div className="pulse">
            <span />
            Priority queue <strong>{counts.order} rows</strong>
          </div>
          <div className="attention-copy">
            {!materials.length
              ? "Import a planning snapshot to calculate requirements locally."
              : counts.shortage
              ? `${counts.shortage} rows have projected stock below zero. Review shortages first.`
              : counts.order
                ? "Review requirements below the supplied safety stock."
                : "No additional stock requirement in the current view."}
            {counts.risk > 0 &&
              ` ${counts.risk} rows depend on receipt timing.`}
          </div>
          <button
            disabled={!materials.length}
            onClick={() => {
              setFilter("status", "Shortage");
              document
                .getElementById("material-table")
                ?.scrollIntoView({ behavior: "smooth" });
            }}
          >
            View shortages <ChevronRight size={15} />
          </button>
        </section>
        <div className="toolbar">
          <div className="search-box">
            <Search size={17} />
            <input
              aria-label="Search materials"
              value={filters.query}
              onChange={e => setFilter("query", e.target.value)}
              placeholder="Search item, warehouse or supplier..."
            />
          </div>
          <div className="filter-wrap">
            <Filter size={15} />
            <select
              aria-label="Warehouse"
              value={filters.warehouse}
              onChange={e => setFilter("warehouse", e.target.value)}
            >
              <option value="">All warehouses</option>
              {options("whse").map(w => (
                <option key={w}>{w}</option>
              ))}
            </select>
            <select
              aria-label="Status"
              value={filters.status}
              onChange={e =>
                setFilter("status", e.target.value as Filters["status"])
              }
            >
              <option value="">All statuses</option>
              {statuses.map(s => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <select
              aria-label="Item group"
              value={filters.itemGroup}
              disabled={!groups.length}
              onChange={e => setFilter("itemGroup", e.target.value)}
            >
              <option value="">
                {groups.length ? "All item groups" : "Item group not supplied"}
              </option>
              {groups.map(g => (
                <option key={g}>{g}</option>
              ))}
            </select>
            {hasFilter && (
              <button className="clear" onClick={resetFilters}>
                Clear all <X size={13} />
              </button>
            )}
          </div>
          <button
            className="export-btn"
            onClick={exportData}
            disabled={!filtered.length}
          >
            <Download size={15} /> Export view
          </button>
        </div>
        <div className="date-toolbar">
          <label>
            Requirement date from{" "}
            <input
              aria-label="Requirement date from"
              type="date"
              value={filters.from}
              disabled={!hasDates}
              onChange={e => setFilter("from", e.target.value)}
            />
          </label>
          <label>
            To{" "}
            <input
              aria-label="Requirement date to"
              type="date"
              value={filters.to}
              disabled={!hasDates}
              onChange={e => setFilter("to", e.target.value)}
            />
          </label>
          <span>
            {!hasDates
              ? "Requirement dates not supplied. Date filters unavailable."
              : invalidDates
                ? "Start date must not be after end date."
                : "Date and item group filters narrow imported snapshot rows; they do not re-run SAP MRP."}
          </span>
        </div>
        <div className="content-grid">
          <div className="watchlist-stack">
            <section className="panel overview-chart">
              <div className="panel-head">
                <div>
                  <h2>Planning status distribution</h2>
                  <p>Item / warehouse row count · current filters</p>
                </div>
              </div>
              <ResponsiveContainer width="100%" height={165}>
                <BarChart
                  data={counts.distribution}
                  margin={{ top: 6, right: 20, left: -10, bottom: 8 }}
                >
                  <CartesianGrid
                    stroke="#303840"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="status"
                    interval={0}
                    tick={{ fontSize: 11, fill: "#a2afb8" }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    domain={[0, "auto"]}
                    tick={{ fontSize: 11, fill: "#a2afb8" }}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={v => [`${v} rows`, "Count"]}
                    cursor={{ fill: "#30384066" }}
                  />
                  <Bar
                    dataKey="count"
                    name="Rows"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={64}
                    isAnimationActive={false}
                  >
                    {counts.distribution.map(r => (
                      <Cell key={r.status} fill={statusColor[r.status]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </section>
            <section className="panel table-panel" id="material-table">
              <div className="panel-head">
                <div>
                  <h2>Material watchlist</h2>
                  <p>
                    Status priority, then earliest need-by · {filtered.length}{" "}
                    of {materials.length} planning rows · inventory UOM per row
                  </p>
                </div>
                <button className="view-all" onClick={resetFilters}>
                  View all <ChevronRight size={14} />
                </button>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Item code / whse</th>
                      <th className="num">Goal (SO)</th>
                      <th className="num">In hand</th>
                      <th className="num">Open PO</th>
                      <th className="num">Required stock</th>
                      <th>Status</th>
                      <th className="num">Open prod.</th>
                      <th className="num">Projected</th>
                      <th className="num">Surplus</th>
                      <th>Need-by</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map(m => {
                      const c = calculate(m);
                      return (
                        <tr
                          key={materialKey(m)}
                          onClick={() => setSelectedKey(materialKey(m))}
                          onKeyDown={e => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedKey(materialKey(m));
                            }
                          }}
                          tabIndex={0}
                          aria-selected={selected === m}
                          className={selected === m ? "selected-row" : ""}
                        >
                          <td>
                            <div className="material-name">
                              <span className="material-avatar">
                                {m.itemCode.slice(0, 2)}
                              </span>
                              <div>
                                <strong>{m.itemCode}</strong>
                                <small>
                                  {m.whse} · {m.unit ?? "UOM —"} ·{" "}
                                  {m.makeBuy ?? "Make/Buy —"}
                                </small>
                              </div>
                            </div>
                          </td>
                          <td className="num">{formatQty(m.goal)}</td>
                          <td className="num">{formatQty(m.inHand)}</td>
                          <td className="num">{formatQty(m.po)}</td>
                          <td
                            className={`num ${c.required > 0 ? "danger-text" : ""}`}
                            title={
                              c.mismatch
                                ? "Differs from imported Required Stock"
                                : undefined
                            }
                          >
                            {formatQty(c.required)}
                            {c.mismatch ? " *" : ""}
                          </td>
                          <td>
                            <StatusBadge status={c.status} />
                          </td>
                          <td className="num">
                            {m.openProd === undefined
                              ? "—"
                              : formatQty(m.openProd)}
                          </td>
                          <td
                            className={`num projected ${c.projected < 0 ? "negative" : ""}`}
                          >
                            {formatQty(c.projected)}
                          </td>
                          <td className="num">{formatQty(c.surplus)}</td>
                          <td>
                            <span className="date">
                              <CalendarDays size={13} />
                              {dateLabel(m)}
                            </span>
                          </td>
                          <td>
                            <ChevronRight size={16} className="row-arrow" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {!filtered.length && (
                  <div className="empty-state">
                    {materials.length
                      ? "No matching planning rows. Adjust filters or clear all."
                      : "Import an Excel or CSV file to populate this watchlist."}
                  </div>
                )}
              </div>
              <p className="table-note">
                — = value not supplied. Required Stock is recalculated, not
                copied from the file. * = reconciliation difference.
              </p>
            </section>
            <section className="panel planning-rules" id="planning-definitions">
              <h2>Planning rules & scope</h2>
              <p>
                <strong>Snapshot calculation:</strong> Goal is open sales
                demand; if Total Open SO Qty is provided, it replaces Goal for
                netting (not added). Required = max(0, demand + safety stock −
                usable stock − open receipts). Other supplied demand and receipt
                columns are included exactly once.
              </p>
              <p>
                <strong>Statuses:</strong> Shortage = negative projected stock.
                Needs ordering = nonnegative stock below supplied safety stock.
                At risk = target covered only by scheduled receipts. Sufficient
                = usable stock covers the target.
              </p>
              <p>
                <strong>Limits:</strong> The source must provide one aggregate
                row per item/warehouse in inventory UOM, with receipts already
                scoped to the planning horizon. Missing optional quantities are
                excluded. No dated order-line movements, lead-time calendars,
                transfer eligibility or BOM structure are available here; late
                receipts and true time-phased MRP cannot be derived. Imported
                BOM demand is included, not exploded.
              </p>
            </section>
          </div>
          {selected ? (
            <MaterialDetail
              m={selected}
              filtered={filtered}
              followUps={savedActions.filter(
                a => a.materialId === materialKey(selected)
              )}
              onAction={() => openAction(selected)}
            />
          ) : (
            <aside className="panel detail-panel empty-state">
              {materials.length
                ? "Select a matching material to view its calculation."
                : "Import a planning file to view material calculations."}
            </aside>
          )}
        </div>
        <footer>
          <span>
            Snapshot planning · optional inputs not supplied are excluded
          </span>
          <span>
            <a href="#planning-definitions">View definitions</a>
          </span>
        </footer>
      </main>
      {showImport && (
        <div className="modal-backdrop" onClick={() => setShowImport(false)}>
          <div
            className="modal"
            onClick={e => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Import planning data"
          >
            <button
              className="modal-close"
              aria-label="Close import"
              onClick={() => setShowImport(false)}
            >
              <X size={18} />
            </button>
            <div className="modal-icon">
              <FileSpreadsheet size={22} />
            </div>
            <h2>Import planning data</h2>
            <p>
              Upload the pre-aggregated SAP planning snapshot. Excel first
              sheet, CSV, or tab-delimited text. Required headers:
            </p>
            <div className="header-preview">
              {[
                "Item Code",
                "Whse",
                "Goal (SO Stock)",
                "In Hand",
                "In Purchase Order",
              ].map(h => (
                <span key={h}>{h}</span>
              ))}
            </div>
            <p>
              Optional: Required Stock (reconciliation only), Inventory UOM,
              Item Group, Requirement Date, Procurement Method, Safety Stock,
              demand and receipt quantities, lead time and lot sizes. Dates:
              YYYY-MM-DD or DD/MM/YYYY.
            </p>
            <label
              className="dropzone"
              onDragOver={e => e.preventDefault()}
              onDrop={e => {
                e.preventDefault();
                void handleFile(e.dataTransfer.files[0]);
              }}
            >
              <input
                type="file"
                accept=".xlsx,.xls,.csv,.txt,.tsv"
                onChange={e => void handleFile(e.target.files?.[0])}
              />
              <Upload size={22} />
              <strong>Choose an Excel or CSV file</strong>
              <span>or drag and drop it here</span>
            </label>
            <p className="modal-footnote">
              <CircleHelp size={14} /> Duplicate item/warehouse rows and invalid
              core quantities are rejected. Missing optional fields are shown as
              not supplied. Import replaces the current snapshot and session
              actions.
            </p>
          </div>
        </div>
      )}
      {action && (
        <div className="modal-backdrop" onClick={() => setAction(null)}>
          <div
            className="modal action-modal"
            onClick={e => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Record follow-up action"
          >
            <button
              className="modal-close"
              aria-label="Close action"
              onClick={() => setAction(null)}
            >
              <X size={18} />
            </button>
            <div className="eyebrow">FOLLOW-UP ACTION</div>
            <h2>{selected?.itemCode}</h2>
            <p>
              Actions are recorded for this session only and do not clear the
              material risk.
            </p>
            <form
              onSubmit={e => {
                e.preventDefault();
                setSavedActions(prev => [...prev, action]);
                setAction(null);
                toast.success("Action recorded for this session");
              }}
            >
              <div className="form-grid">
                <label>
                  Action type
                  <select
                    value={action.type}
                    onChange={e =>
                      setAction({ ...action, type: e.target.value })
                    }
                  >
                    {actionTypes.map(t => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Progress
                  <select
                    value={action.progress}
                    onChange={e =>
                      setAction({ ...action, progress: e.target.value })
                    }
                  >
                    <option>Open</option>
                    <option>In progress</option>
                    <option>Done</option>
                  </select>
                </label>
                <label>
                  Owner
                  <input
                    value={action.owner}
                    onChange={e =>
                      setAction({ ...action, owner: e.target.value })
                    }
                    placeholder="Assign an owner"
                  />
                </label>
                <label>
                  Due date
                  <input
                    type="date"
                    value={action.due}
                    onChange={e =>
                      setAction({ ...action, due: e.target.value })
                    }
                  />
                </label>
                <label className="full">
                  Order number
                  <input
                    value={action.orderNumber}
                    onChange={e =>
                      setAction({ ...action, orderNumber: e.target.value })
                    }
                    placeholder="e.g. PO-10482"
                  />
                </label>
                <label className="full">
                  Note
                  <textarea
                    value={action.note}
                    onChange={e =>
                      setAction({ ...action, note: e.target.value })
                    }
                    placeholder="Add a short note for the next planner..."
                  />
                </label>
              </div>
              <button className="primary-action" type="submit">
                <Check size={16} /> Save action
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
