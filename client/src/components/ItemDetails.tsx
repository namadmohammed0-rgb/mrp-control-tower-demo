import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Material, needByText, warehouseBreakdown } from "@/lib/planning";

const COLORS = { ordered: "#73a7cb", purchased: "#dba044", inHand: "#c87941", available: "#65b77f" };
const money = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const DAY = 86400000;
type Row = ReturnType<typeof warehouseBreakdown>[number];

function StateDiagram({ ordered, purchased, inHand, unit }: { ordered: number; purchased: number; inHand: number; unit: string }) {
  const sets = [
    { label: "Ordered", sub: "sales demand", value: ordered, color: COLORS.ordered },
    { label: "Purchased", sub: "PO not yet received", value: purchased, color: COLORS.purchased },
    { label: "In Hand", sub: "in the warehouse", value: inHand, color: COLORS.inHand },
  ];
  return <svg viewBox="0 0 480 170" role="img" aria-label={`Three separate sets with no overlap. ${sets.map(s => `${s.label} ${money(s.value)} ${unit}`).join(", ")}.`} style={{ width: "100%", maxWidth: 560, display: "block", margin: "0 auto" }}>
    {sets.map((s, i) => <g key={s.label} transform={`translate(${80 + i * 160},80)`}>
      <circle r="74" fill={s.color} fillOpacity={s.value ? 0.16 : 0} stroke={s.color} strokeWidth="2" strokeDasharray={s.value ? undefined : "5 4"} />
      <text textAnchor="middle" y="-18" fill="#e9edf0" fontSize="14" fontWeight="600">{s.label}</text>
      <text textAnchor="middle" y="8" fill="#fff" fontSize="18">{money(s.value)}</text>
      <text textAnchor="middle" y="28" fill="#aab4bb" fontSize="10">{s.sub}</text>
    </g>)}
    <text x="240" y="167" textAnchor="middle" fill="#8f9ba2" fontSize="10">Circle size is not to scale. Dashed circle means zero.</text>
  </svg>;
}

function Timeline({ rows }: { rows: Row[] }) {
  const bars = rows.flatMap(r => {
    if (!r.needBy || r.leadTime === null) return [];
    const end = Date.parse(r.needBy);
    return [{ ...r, start: end - r.leadTime * DAY, end }];
  });
  if (!bars.length) return <p className="detail-note"><strong>Timeline data is unavailable.</strong> A Gantt chart needs a need-by date and a lead time. This item has neither pair, so no dates are drawn. The warehouse chart above shows quantities by status.</p>;
  const min = Math.min(...bars.map(b => b.start)), max = Math.max(...bars.map(b => b.end));
  const span = Math.max(max - min, DAY);
  const date = (t: number) => needByText(new Date(t).toISOString().slice(0, 10));
  return <div className="gantt">
    <p className="detail-note">Each bar is the planning window from the latest order date (need-by minus lead time) to the need-by date. It is not a purchase order or delivery date; the data has none.{rows.length > bars.length && ` ${rows.length - bars.length} warehouse(s) have no dates and are not shown.`}</p>
    {bars.map(b => <div className="gantt-row" key={b.key}>
      <span>{b.whse}</span>
      <div className="gantt-track"><div className="gantt-bar" style={{ left: `${((b.start - min) / span) * 100}%`, width: `${Math.max(((b.end - b.start) / span) * 100, 1)}%` }} /></div>
      <small>{date(b.start)} to {date(b.end)}</small>
    </div>)}
  </div>;
}

export default function ItemDetails({ materials, itemCode, sample, onClose }: { materials: Material[]; itemCode: string | null; sample: boolean; onClose: () => void }) {
  const rows = itemCode ? warehouseBreakdown(materials, itemCode) : [];
  const unit = materials.find(m => m.itemCode === itemCode)?.unit || "units";
  const total = (k: "ordered" | "purchased" | "inHand" | "available" | "required") => rows.reduce((sum, r) => sum + r[k], 0);
  return <Dialog.Root open={itemCode !== null} onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="modal-backdrop" />
      <Dialog.Content className="modal item-modal">
        <Dialog.Close className="modal-close" aria-label="Close item details"><X size={18} /></Dialog.Close>
        <div className="eyebrow">ITEM DETAILS · ALL WAREHOUSES</div>
        <Dialog.Title asChild><h2>{itemCode}</h2></Dialog.Title>
        <Dialog.Description>Quantities in {unit}, across {rows.length} warehouse(s). Page filters do not apply here.</Dialog.Description>
        <div className="item-available"><span>Available after demand</span><strong>{money(total("available"))} <small>{unit}</small></strong>
          <span>Still required: {money(total("required"))} {unit}</span></div>
        <p className="detail-note">Available is calculated for each warehouse as usable stock plus incoming supply, minus demand and safety stock. It is zero where anything is still required, and one warehouse never covers another. It includes open POs that have not arrived.</p>

        <h3>Inventory states</h3>
        <StateDiagram ordered={total("ordered")} purchased={total("purchased")} inHand={total("inHand")} unit={unit} />
        <p className="detail-note">The circles do not overlap. Purchased stock has not arrived, so it is not part of In Hand. Ordered is demand, and the data does not say which stock is reserved for which order. Available is a calculated result, so it is not drawn as a set.</p>

        <h3>By warehouse</h3>
        {rows.some(r => r.ordered || r.purchased || r.inHand || r.available)
          ? <ResponsiveContainer width="100%" height={Math.max(220, rows.length * 72)}>
              <BarChart data={rows} layout="vertical" margin={{ left: 0, right: 16 }}>
                <CartesianGrid stroke="#303840" strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10, fill: "#8f9ba2" }} tickFormatter={v => money(Number(v))} />
                <YAxis type="category" dataKey="whse" width={76} interval={0} tick={{ fontSize: 10, fill: "#8f9ba2" }} />
                <Tooltip cursor={false} contentStyle={{ background: "#1d2329", border: "1px solid #3a444d", borderRadius: 8, fontSize: 12 }} formatter={v => `${money(Number(v))} ${unit}`} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="ordered" name="Ordered" fill={COLORS.ordered} isAnimationActive={false} />
                <Bar dataKey="purchased" name="Purchased" fill={COLORS.purchased} isAnimationActive={false} />
                <Bar dataKey="inHand" name="In Hand" fill={COLORS.inHand} isAnimationActive={false} />
                <Bar dataKey="available" name="Available" fill={COLORS.available} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          : <p className="detail-note">All quantities for this item are zero.</p>}
        <div className="table-scroll"><table><thead><tr><th>Warehouse</th><th className="num">Ordered</th><th className="num">Purchased</th><th className="num">In Hand</th><th className="num">Available</th><th className="num">Required</th></tr></thead>
          <tbody>{rows.map(r => <tr key={r.key}><td>{r.whse}</td><td className="num">{money(r.ordered)}</td><td className="num">{money(r.purchased)}</td><td className="num">{money(r.inHand)}</td><td className="num available">{money(r.available)}</td><td className="num">{money(r.required)}</td></tr>)}</tbody></table></div>

        <h3>Gantt chart</h3>
        <Timeline rows={rows} />
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
