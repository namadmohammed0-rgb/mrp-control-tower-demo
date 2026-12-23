import * as XLSX from "xlsx";

export type Status = "Shortage" | "At risk" | "Needs ordering" | "Sufficient";
export type Material = {
  itemCode: string; whse: string; goal: number; inHand: number; po: number; required: number;
  supplier: string; leadTime: number | null; demand: number; safety: number; reserveInvoice?: number; existingProdDemand?: number; newBomDemand?: number; outgoingTransfer?: number; restrictedStock?: number; openProd?: number; incomingTransfer?: number; moq?: number; orderMultiple?: number; unit: string; needBy: string; owner: string; makeBuy: "Buy" | "Make" | "";
  /** "Required Stock" read from an imported file. When present it is the net requirement. */
  providedRequired?: number;
};

export const STATUSES: Status[] = ["Shortage", "At risk", "Needs ordering", "Sufficient"];
export const grossFor = (m: Material) => m.demand + (m.reserveInvoice ?? 0) + (m.existingProdDemand ?? 0) + (m.newBomDemand ?? 0) + (m.outgoingTransfer ?? 0) + m.safety;
export const usableFor = (m: Material) => Math.max(0, m.inHand - (m.restrictedStock ?? 0));
export const supplyFor = (m: Material) => usableFor(m) + m.po + (m.openProd ?? 0) + (m.incomingTransfer ?? 0);
export const netRequiredFor = (m: Material) => m.providedRequired ?? Math.max(0, grossFor(m) - supplyFor(m));
export const projectedFor = (m: Material) => {
  const calculated = supplyFor(m) - grossFor(m) + m.safety;
  if (m.providedRequired === undefined) return calculated;
  return m.providedRequired > 0 ? m.safety - m.providedRequired : Math.max(m.safety, calculated);
};
export const surplusFor = (m: Material) => netRequiredFor(m) > 0 ? 0 : Math.max(0, supplyFor(m) - grossFor(m));
export const statusFor = (m: Material): Status => {
  if (projectedFor(m) < 0) return "Shortage";
  if (netRequiredFor(m) > 0 && supplyFor(m) === usableFor(m)) return "At risk";
  if (netRequiredFor(m) > 0) return "Needs ordering";
  return "Sufficient";
};
export const byUrgency = (a: Material, b: Material) =>
  STATUSES.indexOf(statusFor(a)) - STATUSES.indexOf(statusFor(b)) || netRequiredFor(b) - netRequiredFor(a) || a.itemCode.localeCompare(b.itemCode);

const ALIASES = {
  itemCode: ["item code", "itemcode", "item"], whse: ["whse", "warehouse"],
  goal: ["goal (so stock)", "goal", "open sales order qty"], inHand: ["in hand", "stock in hand", "current stock"],
  po: ["in purchase order", "open purchase order qty", "purchase orders"], required: ["required stock", "required"],
};

function toDate(value: unknown, row: number): string {
  if (value === "" || value === undefined) return "";
  if (value instanceof Date) return new Date(value.getTime() + 43200000).toISOString().slice(0, 10);
  const text = String(value).trim();
  const iso = text.match(/^(\d{4})-(\d\d)-(\d\d)/);
  const dmy = text.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  const out = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : dmy ? `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}` : "";
  if (!out || Number.isNaN(Date.parse(out))) throw new Error(`Row ${row}: "${text}" is not a date. Use YYYY-MM-DD or DD/MM/YYYY.`);
  return out;
}

/** Reads cells, not comma-split text, so values such as "20,000.00" stay whole. */
export function parseRows(table: unknown[][]): Material[] {
  const filled = table.filter(r => r.some(v => String(v ?? "").trim() !== ""));
  if (filled.length < 2) throw new Error("The file has no data rows.");
  const headers = filled[0].map(h => String(h ?? "").replace(/^\uFEFF/, "").trim().toLowerCase());
  const column = (names: string[]) => headers.findIndex(h => names.includes(h));
  const missing = (["itemCode", "whse", "goal", "inHand", "po"] as const).filter(k => column(ALIASES[k]) < 0).map(k => ALIASES[k][0]);
  if (missing.length) throw new Error(`Missing columns: ${missing.join(", ")}.`);
  const seen = new Set<string>();
  return filled.slice(1).map((cells, index) => {
    const row = index + 2;
    const raw = (names: string[]) => { const i = column(names); return i < 0 ? "" : cells[i] ?? ""; };
    const text = (names: string[], fallback = "") => String(raw(names)).trim() || fallback;
    const optional = (names: string[]): number | undefined => {
      const value = String(raw(names)).replace(/,/g, "").trim();
      if (value === "") return undefined;
      const n = Number(value);
      if (!Number.isFinite(n)) throw new Error(`Row ${row}: ${names[0]} "${value}" is not a number.`);
      return n;
    };
    const needed = (names: string[]) => { const n = optional(names); if (n === undefined) throw new Error(`Row ${row}: ${names[0]} is blank.`); return n; };
    const num = (names: string[]) => optional(names) ?? 0;
    const itemCode = text(ALIASES.itemCode), whse = text(ALIASES.whse);
    if (!itemCode || !whse) throw new Error(`Row ${row}: Item Code and Whse are required.`);
    const key = `${itemCode}|${whse}`;
    if (seen.has(key)) throw new Error(`Row ${row}: ${itemCode} in ${whse} appears twice.`);
    seen.add(key);
    const goal = needed(ALIASES.goal);
    const providedRequired = optional(ALIASES.required);
    const method = text(["make or buy", "procurement method"]).toLowerCase();
    return {
      itemCode, whse, goal, demand: goal, inHand: needed(ALIASES.inHand), po: needed(ALIASES.po),
      required: providedRequired ?? 0, providedRequired,
      supplier: text(["supplier"], "Not provided"), leadTime: optional(["lead time"]) ?? null,
      reserveInvoice: num(["reserve invoice demand"]), existingProdDemand: num(["existing production component demand"]),
      newBomDemand: num(["new bom component demand", "new bom demand"]), outgoingTransfer: num(["outgoing inventory transfer qty", "outgoing transfer qty"]),
      safety: num(["safety stock"]), restrictedStock: num(["restricted stock"]), openProd: num(["open production order qty"]),
      incomingTransfer: num(["incoming inventory transfer qty", "incoming transfer qty"]), moq: num(["minimum order qty", "moq"]), orderMultiple: num(["order multiple"]),
      unit: text(["unit", "inventory uom"]), needBy: toDate(raw(["need-by date", "requirement date", "need by date"]), row),
      owner: text(["action owner", "owner"], "Unassigned"), makeBuy: method === "make" ? "Make" : method === "buy" ? "Buy" : "",
    };
  });
}

export function readPlanningFile(data: ArrayBuffer | Uint8Array | string): Material[] {
  const book = typeof data === "string" ? XLSX.read(data, { type: "string", raw: true }) : XLSX.read(data, { type: "array", cellDates: true });
  return parseRows(XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[book.SheetNames[0]], { header: 1, raw: true, defval: "" }));
}

/** Per-warehouse view of one item. Ordered = sales demand, Purchased = open PO not yet received. */
export const warehouseBreakdown = (materials: Material[], itemCode: string) =>
  materials.filter(m => m.itemCode === itemCode).sort((a, b) => a.whse.localeCompare(b.whse)).map(m => ({
    key: `${m.itemCode}|${m.whse}`, whse: m.whse, ordered: m.demand, purchased: m.po, inHand: m.inHand,
    // Same rule as the "Surplus stock" figure: zero when anything is still required.
    available: surplusFor(m), required: netRequiredFor(m), needBy: m.needBy, leadTime: m.leadTime,
  }));

export type ColumnFilters = { material: string; inHand: string; po: string; required: string; projected: string; needBy: string };
export const NO_COLUMN_FILTERS: ColumnFilters = { material: "", inHand: "", po: "", required: "", projected: "", needBy: "" };
export const needByText = (needBy: string) => needBy
  ? new Date(needBy).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })
  : "Not provided";

/** Accepts 5, =5, >5, >=5, <5, <=5 or 10..50. Commas are ignored. Returns null when unreadable. */
export function numberTest(input: string): ((n: number) => boolean) | null {
  const text = input.replace(/[,\s]/g, "");
  if (!text) return () => true;
  const num = "(-?\\d+(?:\\.\\d+)?)";
  const range = text.match(new RegExp(`^${num}\\.\\.${num}$`));
  if (range) return n => n >= Number(range[1]) && n <= Number(range[2]);
  const match = text.match(new RegExp(`^(>=|<=|>|<|=)?${num}$`));
  if (!match) return null;
  const x = Number(match[2]);
  switch (match[1]) {
    case ">": return n => n > x;
    case ">=": return n => n >= x;
    case "<": return n => n < x;
    case "<=": return n => n <= x;
    default: return n => n === x;
  }
}

export function applyColumnFilters(materials: Material[], f: ColumnFilters): Material[] {
  const has = (value: string, part: string) => value.toLowerCase().includes(part.trim().toLowerCase());
  // An unreadable number filter is ignored; the input is marked invalid instead.
  const tests = [
    [numberTest(f.inHand), (m: Material) => m.inHand], [numberTest(f.po), (m: Material) => m.po],
    [numberTest(f.required), netRequiredFor], [numberTest(f.projected), projectedFor],
  ] as const;
  return materials.filter(m => has(`${m.itemCode} ${m.whse} ${m.unit} ${m.makeBuy}`, f.material) && has(needByText(m.needBy), f.needBy)
    && tests.every(([test, value]) => !test || test(value(m))));
}
