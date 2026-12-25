import { inflateSync } from "node:zlib";

function readLiteralStrings(bytes) {
  const strings = [];
  for (let cursor = 0; cursor < bytes.length; cursor += 1) {
    if (bytes[cursor] === 0x3c && bytes[cursor + 1] !== 0x3c) { // <hex string>
      let end = cursor + 1;
      let hex = "";
      while (end < bytes.length && bytes[end] !== 0x3e) {
        if (bytes[end] !== 0x20 && bytes[end] !== 0x09 && bytes[end] !== 0x0a && bytes[end] !== 0x0d) {
          hex += String.fromCharCode(bytes[end]);
        }
        end += 1;
      }
      if (bytes[end] === 0x3e && /^[0-9a-f]*$/i.test(hex)) {
        if (hex.length % 2) hex += "0";
        strings.push(Buffer.from(hex, "hex").toString("latin1"));
        cursor = end;
      }
      continue;
    }
    if (bytes[cursor] !== 0x28) continue; // (

    const value = [];
    let depth = 1;
    for (let index = cursor + 1; index < bytes.length; index += 1) {
      const current = bytes[index];
      if (current === 0x5c) { // backslash escape
        const next = bytes[index + 1];
        if (next === undefined) break;
        if (next >= 0x30 && next <= 0x37) {
          let octal = "";
          let end = index + 1;
          while (end < bytes.length && octal.length < 3 && bytes[end] >= 0x30 && bytes[end] <= 0x37) {
            octal += String.fromCharCode(bytes[end]);
            end += 1;
          }
          value.push(Number.parseInt(octal, 8) & 0xff);
          index = end - 1;
          continue;
        }
        if (next === 0x0a) { index += 1; continue; }
        if (next === 0x0d) {
          index += bytes[index + 2] === 0x0a ? 2 : 1;
          continue;
        }
        const escaped = new Map([[0x6e, 0x0a], [0x72, 0x0d], [0x74, 0x09], [0x62, 0x08], [0x66, 0x0c]]).get(next) ?? next;
        value.push(escaped);
        index += 1;
        continue;
      }
      if (current === 0x28) {
        depth += 1;
        value.push(current);
        continue;
      }
      if (current === 0x29) {
        depth -= 1;
        if (depth === 0) {
          strings.push(Buffer.from(value).toString("latin1"));
          cursor = index;
          break;
        }
        value.push(current);
        continue;
      }
      value.push(current);
    }
  }
  return strings;
}

function readTextRuns(bytes) {
  const content = bytes.toString("latin1");
  const runs = [...content.matchAll(/\[([^\]]*)\]\s*TJ/g)]
    .map(([ , array ]) => readLiteralStrings(Buffer.from(array, "latin1")).join(""));
  if (runs.length) return runs;
  return [...content.matchAll(/(?:<([0-9a-f\s]+)>|\(((?:\\.|[^\\)])*)\))\s*Tj/gi)]
    .map((match) => match[1] ? Buffer.from(match[1].replace(/\s/g, ""), "hex").toString("latin1") : match[2]);
}

// BidMI's PO exporter uses PDFKit. Read its page content streams directly so
// E2E assertions do not depend on a machine-wide Poppler installation.
export function extractPdfText(pdfBuffer) {
  const source = Buffer.from(pdfBuffer).toString("latin1");
  const textRuns = [];
  let offset = 0;

  while (offset < source.length) {
    const streamIndex = source.indexOf("stream", offset);
    if (streamIndex < 0) break;
    const dictionaryStart = source.lastIndexOf("<<", streamIndex);
    const dictionary = dictionaryStart >= 0 ? source.slice(dictionaryStart, streamIndex) : "";
    let payloadStart = streamIndex + "stream".length;
    if (source.startsWith("\r\n", payloadStart)) payloadStart += 2;
    else if (source[payloadStart] === "\n") payloadStart += 1;
    else { offset = payloadStart; continue; }

    const endStream = source.indexOf("endstream", payloadStart);
    if (endStream < 0) break;
    const length = dictionary.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
    let payloadEnd = length ? payloadStart + Number(length[1]) : endStream;
    if (!length) {
      if (source[payloadEnd - 1] === "\n") payloadEnd -= 1;
      if (source[payloadEnd - 1] === "\r") payloadEnd -= 1;
    }
    const payload = Buffer.from(source.slice(payloadStart, payloadEnd), "latin1");
    let decoded = payload;
    if (/\/FlateDecode/.test(dictionary)) {
      try {
        decoded = inflateSync(payload);
      } catch {
        offset = endStream + "endstream".length;
        continue;
      }
    }
    const decodedText = decoded.toString("latin1");
    if (/\b(?:BT|Tj|TJ)\b/.test(decodedText)) textRuns.push(...readTextRuns(decoded));
    offset = endStream + "endstream".length;
  }

  return textRuns.join(" ").replace(/\s+/g, " ").trim();
}
