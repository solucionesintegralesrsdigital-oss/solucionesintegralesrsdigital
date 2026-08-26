import mammoth from "mammoth";
import fs from "fs";

const docxPath = "/home/z/my-project/upload/FORMATO DE ASISTENCIA GENERAL.docx";
const result = await mammoth.convertToHtml({ path: docxPath });
const html = result.value;

// Get everything AFTER the table
const tableEnd = html.lastIndexOf("</table>");
const afterTable = html.substring(tableEnd + "</table>".length);
console.log("=== HTML AFTER TABLE ===");
console.log(JSON.stringify(afterTable.substring(0, 500)));
console.log("...");
console.log("Length after table:", afterTable.length);

// Get everything BEFORE the table
const tableStart = html.indexOf("<table");
const beforeTable = html.substring(0, tableStart);
console.log("\n=== HTML BEFORE TABLE ===");
console.log(JSON.stringify(beforeTable.substring(0, 500)));
console.log("Length before table:", beforeTable.length);
