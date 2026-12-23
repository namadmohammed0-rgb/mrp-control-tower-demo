/** A single, pre-aggregated SAP inventory-UOM planning snapshot per item/warehouse. */
export type Status = "Shortage" | "At risk" | "Needs ordering" | "Sufficient";
export type Material = {
  itemCode: string;
  whse: string;
  goal: number;
  inHand: number;
  po: number;
  sourceRequired?: number;
  /** Explicit broader SO commitments (e.g. overdue orders), NOT total material demand. */
  totalOpenSO?: number;
  reserveInvoice?: number;
  existingProdDemand?: number;
  newBomDemand?: number;
  outgoingTransfer?: number;
  safety?: number;
  restrictedStock?: number;
  openProd?: number;
  incomingTransfer?: number;
  moq?: number;
  orderMultiple?: number;
  unit?: string;
  itemGroup?: string;
  supplier?: string;
  leadTime?: number;
  needBy?: string;
  owner?: string;
  makeBuy?: "Buy" | "Make";
};

export const statuses: Status[] = [
  "Shortage",
  "Needs ordering",
  "At risk",
  "Sufficient",
];
const q = (n: number) => Number(n.toPrecision(15));
const nonnegative = (n: number) => Math.max(0, q(n));
const tolerance = 1e-9;
export const formatQty = (n: number) =>
  n.toLocaleString("en-IN", { maximumFractionDigits: 9 });
export const materialKey = (m: Material) =>
  JSON.stringify([m.itemCode, m.whse]);

export function orderQuantity(required: number, moq = 0, multiple = 0) {
  if (required <= tolerance) return 0;
  const qty = Math.max(required, moq);
  if (multiple <= 0) return qty;
  const ratio = qty / multiple;
  const rounded =
    Math.abs(ratio - Math.round(ratio)) < tolerance
      ? Math.round(ratio)
      : Math.ceil(ratio);
  return q(rounded * multiple);
}

export function calculate(m: Material) {
  const sales = m.totalOpenSO ?? m.goal;
  const demand = q(
    sales +
      (m.reserveInvoice ?? 0) +
      (m.existingProdDemand ?? 0) +
      (m.newBomDemand ?? 0) +
      (m.outgoingTransfer ?? 0)
  );
  const safety = m.safety ?? 0;
  const gross = q(demand + safety);
  // Negative SAP on-hand remains a real deficit. Do not silently clamp it to zero.
  const usable = q(m.inHand - (m.restrictedStock ?? 0));
  const receipts = q(m.po + (m.openProd ?? 0) + (m.incomingTransfer ?? 0));
  const supply = q(usable + receipts);
  const projected = q(supply - demand);
  const required = nonnegative(gross - supply);
  const surplus = nonnegative(supply - gross);
  const orderQty = orderQuantity(required, m.moq, m.orderMultiple);
  const status: Status =
    projected < -tolerance
      ? "Shortage"
      : required > tolerance
        ? "Needs ordering"
        : gross - usable > tolerance
          ? "At risk"
          : "Sufficient";
  // At risk = the target is covered in the snapshot, but depends on open receipts.
  const sourceDifference =
    m.sourceRequired === undefined ? undefined : q(required - m.sourceRequired);
  const mismatch =
    sourceDifference !== undefined && Math.abs(sourceDifference) > tolerance;
  return {
    sales,
    demand,
    safety,
    gross,
    usable,
    receipts,
    supply,
    projected,
    required,
    surplus,
    orderQty,
    status,
    sourceDifference,
    mismatch,
    purchaseQty:
      m.makeBuy === "Buy" ? orderQty : m.makeBuy === "Make" ? 0 : undefined,
    productionQty:
      m.makeBuy === "Make" ? orderQty : m.makeBuy === "Buy" ? 0 : undefined,
    orderBy:
      required > tolerance && m.needBy && m.leadTime !== undefined
        ? subtractCalendarDays(m.needBy, m.leadTime)
        : undefined,
  };
}

export function subtractCalendarDays(date: string, days: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export function displayDate(date?: string) {
  return date
    ? new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "Not supplied";
}

export type Filters = {
  query: string;
  warehouse: string;
  status: Status | "";
  itemGroup: string;
  from: string;
  to: string;
};
export const emptyFilters: Filters = {
  query: "",
  warehouse: "",
  status: "",
  itemGroup: "",
  from: "",
  to: "",
};

export function filterMaterials(materials: Material[], f: Filters) {
  const query = f.query.trim().toLowerCase();
  return materials
    .filter(m => {
      const haystack = [m.itemCode, m.whse, m.supplier, m.itemGroup]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return (
        haystack.includes(query) &&
        (!f.warehouse || m.whse === f.warehouse) &&
        (!f.status || calculate(m).status === f.status) &&
        (!f.itemGroup || m.itemGroup === f.itemGroup) &&
        (!f.from || (!!m.needBy && m.needBy >= f.from)) &&
        (!f.to || (!!m.needBy && m.needBy <= f.to))
      );
    })
    .sort(
      (a, b) =>
        statuses.indexOf(calculate(a).status) -
          statuses.indexOf(calculate(b).status) ||
        (a.needBy ?? "9999").localeCompare(b.needBy ?? "9999") ||
        a.itemCode.localeCompare(b.itemCode) ||
        a.whse.localeCompare(b.whse)
    );
}

export function summarize(materials: Material[]) {
  const results = materials.map(calculate);
  const checked = results.filter(r => r.sourceDifference !== undefined);
  return {
    shortage: results.filter(r => r.status === "Shortage").length,
    order: results.filter(r => r.required > tolerance).length,
    risk: results.filter(r => r.status === "At risk").length,
    warehouses: new Set(materials.map(m => m.whse)).size,
    reconciled: checked.filter(r => !r.mismatch).length,
    checked: checked.length,
    mismatches: checked.filter(r => r.mismatch).length,
    distribution: statuses.map(status => ({
      status,
      count: results.filter(r => r.status === status).length,
    })),
  };
}

/** No fabricated dates or quantities. Only compare visible rows for the same item and UOM. */
export function warehouseComparison(materials: Material[], selected: Material) {
  return materials
    .filter(
      m =>
        m.itemCode === selected.itemCode &&
        (m.unit ?? "") === (selected.unit ?? "")
    )
    .map(m => {
      const c = calculate(m);
      return {
        warehouse: m.whse,
        goal: m.goal,
        gross: c.gross,
        supply: c.supply,
        required: c.required,
        surplus: c.surplus,
      };
    });
}

export const optionalQuantities = [
  ["totalOpenSO", "Total Open SO Qty"],
  ["reserveInvoice", "Reserve Invoice Demand"],
  ["existingProdDemand", "Existing Production Demand"],
  ["newBomDemand", "New BOM Demand"],
  ["outgoingTransfer", "Outgoing Transfer Qty"],
  ["safety", "Safety Stock"],
  ["restrictedStock", "Restricted Stock"],
  ["openProd", "Open Production Qty"],
  ["incomingTransfer", "Incoming Transfer Qty"],
  ["moq", "Minimum Order Qty"],
  ["orderMultiple", "Order Multiple"],
] as const;

export function missingPlanningFields(m: Material) {
  return optionalQuantities
    .filter(([key]) => key !== "totalOpenSO" && m[key] === undefined)
    .map(([, label]) => label);
}
