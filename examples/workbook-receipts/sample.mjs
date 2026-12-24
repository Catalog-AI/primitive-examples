import { writeFile } from "node:fs/promises";
import write from "write-excel-file/node";

const orders = [
  ["Order", "SKU", "Ordered"],
  ["PO-412", "00012", 100],
  ["PO-412", "00014", 30],
  ["PO-419", "00012", 18],
  ["PO-419", "00023", 6],
];
const deliveries = [];
for (let i = 0; i < 1500; i++) {
  const order = "PO-" + (500 + Math.floor(i / 20));
  const sku = String(i % 20).padStart(5, "0");
  orders.push([order, sku, 24]);
  deliveries.push(["A-" + i, order, sku, 16], ["B-" + i, order, sku, 8]);
}
for (const [file, quantity] of [["week.xlsx", 26], ["bad.xlsx", "26"]]) {
  const receipts = [
    ["Line", "Order", "SKU", "Received"],
    ["GRN-84", "PO-412", "00012", 40],
    ["GRN-85", "PO-412", "00012", 60],
    ["GRN-86", "PO-412", "00014", quantity],
    ["GRN-87", "PO-419", "00012", 20],
    ...deliveries,
  ];
  const bytes = await write([
    { sheet: "Orders", data: orders },
    { sheet: "Receipts", data: receipts },
  ]).toBuffer();
  await writeFile(file, bytes, { flag: "wx", mode: 0o600 });
}
