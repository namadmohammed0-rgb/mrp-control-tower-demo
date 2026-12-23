import * as XLSX from "xlsx";
import { calculate, materialKey, type Material } from "@shared/mrp";

type Cell = unknown;
type Row = Cell[];
const normalize = (v: Cell) =>
  String(v ?? "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
const empty = (v: Cell) =>
  v === undefined || v === null || String(v).trim() === "";
const text = (v: Cell) => (empty(v) ? undefined : String(v).trim());

function quantity(
  v: Cell,
  label: string,
  rowNumber: number,
  allowNegative = false
): number | undefined {
  if (empty(v)) return undefined;
  let n: number;
  if (typeof v === "number") n = v;
  else {
    const raw = String(v).trim();
    // Recognize decimal quantities and standard/Indian thousands grouping; reject ambiguous text.
    if (
      !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,2}(?:,\d{2})*,\d{3}(?:\.\d+)?)$/.test(
        raw
      )
    ) {
      throw new Error(
        `Row ${rowNumber}: ${label} must be a numeric quantity (got "${raw}").`
      );
    }
    n = Number(raw.replace(/,/g, ""));
  }
  if (!Number.isFinite(n) || (!allowNegative && n < 0)) {
    throw new Error(
      `Row ${rowNumber}: ${label} must be a valid ${allowNegative ? "" : "non-negative "}number.`
    );
  }
  return n;
}

function parseDate(
  v: Cell,
  row: number,
  date1904: boolean
): string | undefined {
  if (empty(v)) return undefined;
  let year: number, month: number, day: number;
  if (typeof v === "number") {
    const d = XLSX.SSF.parse_date_code(v, { date1904 });
    if (!d) throw new Error(`Row ${row}: invalid Excel requirement date.`);
    ({ y: year, m: month, d: day } = d);
  } else if (v instanceof Date) {
    year = v.getUTCFullYear();
    month = v.getUTCMonth() + 1;
    day = v.getUTCDate();
  } else {
    const s = String(v).trim();
    // SAP/Excel exports: ISO, compact YYYYMMDD or explicitly documented DD/MM/YYYY.
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/);
    const compact = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    const dmy = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
    const match = iso ?? compact;
    if (match) {
      year = +match[1];
      month = +match[2];
      day = +match[3];
    } else if (dmy) {
      day = +dmy[1];
      month = +dmy[2];
      year = +dmy[3];
    } else
      throw new Error(
        `Row ${row}: requirement date must be YYYY-MM-DD or DD/MM/YYYY.`
      );
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) {
    throw new Error(`Row ${row}: invalid requirement date.`);
  }
  return date.toISOString().slice(0, 10);
}

export function parsePlanningRows(rows: Row[], date1904 = false): Material[] {
  if (rows.length < 2) throw new Error("The first sheet has no data rows.");
  const headers = rows[0].map(normalize);
  const seenHeaders = new Set<string>();
  for (const header of headers.filter(Boolean)) {
    if (seenHeaders.has(header))
      throw new Error(`Duplicate column: "${header}".`);
    seenHeaders.add(header);
  }
  const positions = (names: string[]) =>
    names.map(n => headers.indexOf(normalize(n))).filter(i => i >= 0);
  const item = ["Item Code", "ItemCode", "Item"];
  const whse = ["Whse", "Warehouse", "Warehouse Code", "WhsCode"];
  const goal = [
    "Goal (SO Stock)",
    "Goal",
    "Open Sales Order Qty",
    "Target Qty",
    "Open SO Qty",
  ];
  const stock = ["In Hand", "Stock in Hand", "Current Stock", "OnHand"];
  const po = [
    "In Purchase Order",
    "Open Purchase Order Qty",
    "Purchase Orders",
    "Open Purchase Qty",
  ];
  for (const [label, aliases] of [
    ["Item Code", item],
    ["Whse", whse],
    ["Goal (SO Stock)", goal],
    ["In Hand", stock],
    ["In Purchase Order", po],
  ] as const) {
    if (!positions([...aliases]).length)
      throw new Error(`Required column missing: ${label}.`);
  }
  const seen = new Set<string>();
  const materials: Material[] = [];
  rows.slice(1).forEach((row, index) => {
    const rowNumber = index + 2;
    if (row.every(empty)) return;
    if (row.some((cell, i) => !empty(cell) && !headers[i])) {
      throw new Error(
        `Row ${rowNumber}: unexpected value under an empty or missing header. Check CSV quoting and delimiters.`
      );
    }
    const read = (aliases: string[]) =>
      positions(aliases)
        .map(i => row[i])
        .find(v => !empty(v));
    const str = (aliases: string[]) => text(read(aliases));
    const num = (
      aliases: string[],
      required = false,
      allowNegative = false
    ) => {
      const vals = positions(aliases)
        .map(i => quantity(row[i], headers[i], rowNumber, allowNegative))
        .filter((v): v is number => v !== undefined);
      if (vals.some(v => Math.abs(v - vals[0]) > 1e-9))
        throw new Error(
          `Row ${rowNumber}: conflicting columns for ${aliases[0]}.`
        );
      if (required && !vals.length)
        throw new Error(`Row ${rowNumber}: ${aliases[0]} is blank.`);
      return vals[0];
    };
    const itemCode = str(item),
      warehouse = str(whse);
    if (!itemCode || !warehouse)
      throw new Error(`Row ${rowNumber}: each row needs Item Code and Whse.`);
    const goalQty = num(goal, true)!;
    const totalOpenSO = num([
      "Total Open SO Qty",
      "Total Open Sales Order Qty",
    ]);
    if (totalOpenSO !== undefined && totalOpenSO < goalQty)
      throw new Error(`Row ${rowNumber}: Total Open SO Qty is less than Goal.`);
    const genericDemand = num(["Demand"]);
    if (
      genericDemand !== undefined &&
      Math.abs(genericDemand - goalQty) > 1e-9
    ) {
      throw new Error(
        `Row ${rowNumber}: Demand differs from Goal. Use Total Open SO Qty for broader sales commitments, or the named component-demand columns for other demand.`
      );
    }
    const procurement = str([
      "Make or Buy",
      "Procurement Method",
      "PrcrmntMtd",
      "Make/Buy",
    ])?.toLowerCase();
    const makeBuy =
      procurement === undefined
        ? undefined
        : ["m", "make", "produce"].includes(procurement)
          ? "Make"
          : ["b", "buy", "purchase"].includes(procurement)
            ? "Buy"
            : undefined;
    if (procurement && !makeBuy)
      throw new Error(
        `Row ${rowNumber}: Procurement Method must be Make/M or Buy/B.`
      );
    const m: Material = {
      itemCode,
      whse: warehouse,
      goal: goalQty,
      inHand: num(stock, true, true)!,
      po: num(po, true)!,
      sourceRequired: positions([
        "Source Required Stock",
        "Imported Required Stock",
      ]).length
        ? num(["Source Required Stock", "Imported Required Stock"])
        : num(["Required Stock", "Required", "Required Qty"]),
      totalOpenSO,
      reserveInvoice: num(["Reserve Invoice Demand", "Reserve Invoice Qty"]),
      existingProdDemand: num([
        "Existing Production Component Demand",
        "Existing Production Demand",
        "Production Component Demand",
      ]),
      newBomDemand: num([
        "New BOM Component Demand",
        "New BOM Demand",
        "New BOM Requirement",
        "BOM Demand",
      ]),
      outgoingTransfer: num([
        "Outgoing Inventory Transfer Qty",
        "Outgoing Transfer Qty",
      ]),
      safety: num(["Safety Stock", "MinStock"]),
      restrictedStock: num(["Restricted Stock"]),
      openProd: num([
        "Open Production Order Qty",
        "Open Production Qty",
        "Open Production Receipt Qty",
        "In Production Order",
      ]),
      incomingTransfer: num([
        "Incoming Inventory Transfer Qty",
        "Incoming Transfer Qty",
      ]),
      moq: num(["Minimum Order Qty", "MOQ"]),
      orderMultiple: num(["Order Multiple"]),
      unit: str(["Unit", "UOM", "Inventory UOM", "InvntryUom"]),
      itemGroup: str(["Item Group", "Item Group Name", "ItmsGrpNam"]),
      supplier: str(["Supplier"]),
      leadTime: num(["Lead Time", "Lead Time Days"]),
      needBy: parseDate(
        read([
          "Need-by date",
          "Requirement Date",
          "Need by date",
          "Sales Order Due Date",
          "Target Date",
          "ShipDate",
        ]),
        rowNumber,
        date1904
      ),
      owner: str(["Action Owner", "Owner"]),
      makeBuy,
    };
    if ((m.restrictedStock ?? 0) > Math.max(0, m.inHand))
      throw new Error(
        `Row ${rowNumber}: Restricted Stock exceeds physical Stock in Hand.`
      );
    if (m.leadTime !== undefined && !Number.isInteger(m.leadTime))
      throw new Error(
        `Row ${rowNumber}: Lead Time must be a whole number of calendar days.`
      );
    const key = materialKey(m);
    if (seen.has(key))
      throw new Error(
        `Row ${rowNumber}: duplicate Item Code + Whse (${m.itemCode}, ${m.whse}). Export one pre-aggregated row per item/warehouse; repeated stock snapshots cannot be safely added.`
      );
    seen.add(key);
    materials.push(m);
  });
  if (!materials.length) throw new Error("The first sheet has no data rows.");
  // Reject inconsistent supplied UOMs for the same SAP inventory item.
  const uoms = new Map<string, string>();
  for (const m of materials) {
    if (!m.unit) continue;
    if (uoms.has(m.itemCode) && uoms.get(m.itemCode) !== m.unit)
      throw new Error(
        `Inconsistent inventory UOM for ${m.itemCode}. Convert quantities to a common inventory UOM before importing.`
      );
    uoms.set(m.itemCode, m.unit);
  }
  return materials;
}

export function readPlanningFile(data: ArrayBuffer | string) {
  const book = XLSX.read(data, {
    type: typeof data === "string" ? "string" : "array",
    raw: typeof data === "string",
  });
  const sheetName = book.SheetNames[0];
  if (!sheetName) throw new Error("Workbook contains no sheets.");
  const rows = XLSX.utils.sheet_to_json<Row>(book.Sheets[sheetName], {
    header: 1,
    raw: true,
    defval: null,
    blankrows: true,
  });
  return {
    materials: parsePlanningRows(rows, !!book.Workbook?.WBProps?.date1904),
    sheetName,
  };
}

export function exportPlanningCsv(materials: Material[]) {
  const header = [
    "Item Code",
    "Whse",
    "Goal (SO Stock)",
    "In Hand",
    "In Purchase Order",
    "Required Stock",
    "Source Required Stock",
    "Required Stock Difference",
    "Item Group",
    "Inventory UOM",
    "Requirement Date",
    "Total Open SO Qty",
    "Reserve Invoice Demand",
    "Existing Production Demand",
    "New BOM Demand",
    "Outgoing Transfer Qty",
    "Safety Stock",
    "Restricted Stock",
    "Open Production Qty",
    "Incoming Transfer Qty",
    "Gross Requirement",
    "Usable Stock",
    "Total Available Supply",
    "Projected Stock",
    "Surplus Stock",
    "Procurement Method",
    "Minimum Order Qty",
    "Order Multiple",
    "Order Qty",
    "Recommended Purchase Qty",
    "Recommended Production Qty",
    "Lead Time",
    "Order Release Date",
    "Status",
    "Supplier",
    "Action Owner",
  ];
  const rows = materials.map(m => {
    const c = calculate(m);
    return [
      m.itemCode,
      m.whse,
      m.goal,
      m.inHand,
      m.po,
      c.required,
      m.sourceRequired,
      c.sourceDifference,
      m.itemGroup,
      m.unit,
      m.needBy,
      m.totalOpenSO,
      m.reserveInvoice,
      m.existingProdDemand,
      m.newBomDemand,
      m.outgoingTransfer,
      m.safety,
      m.restrictedStock,
      m.openProd,
      m.incomingTransfer,
      c.gross,
      c.usable,
      c.supply,
      c.projected,
      c.surplus,
      m.makeBuy,
      m.moq,
      m.orderMultiple,
      c.orderQty,
      c.purchaseQty,
      c.productionQty,
      m.leadTime,
      c.orderBy,
      c.status,
      m.supplier,
      m.owner,
    ];
  });
  // Neutralize spreadsheet formula prefixes in imported free-text cells. Numeric values remain numeric.
  const safe = (v: unknown) =>
    typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
  return XLSX.utils.sheet_to_csv(
    XLSX.utils.aoa_to_sheet([header, ...rows.map(row => row.map(safe))])
  );
}
