"""Read the local reference workbook without modifying it or requiring Excel."""

import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
NOTE = r"(?:[SP]|[RGDN][123]|M[12])"


def read_rows(filename):
    result = []
    with zipfile.ZipFile(filename) as archive:
        strings = []
        if "xl/sharedStrings.xml" in archive.namelist():
            strings = [
                "".join(item.itertext())
                for item in ET.fromstring(archive.read("xl/sharedStrings.xml")).findall("m:si", NS)
            ]
        relationships = {
            item.attrib["Id"]: item.attrib["Target"]
            for item in ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
        }
        workbook = ET.fromstring(archive.read("xl/workbook.xml"))
        for sheet in workbook.findall("m:sheets/m:sheet", NS):
            target = relationships[sheet.attrib[REL]]
            target = target.lstrip("/") if target.startswith("/") else "xl/" + target
            parent = None
            previous_name = None
            for row in ET.fromstring(archive.read(target)).findall("m:sheetData/m:row", NS):
                for cell in row.findall("m:c", NS):
                    if not re.fullmatch(r"C\d+", cell.attrib["r"]):
                        continue
                    value = cell.find("m:v", NS)
                    if cell.attrib.get("t") == "s" and value is not None:
                        text = strings[int(value.text)]
                    elif cell.attrib.get("t") == "inlineStr":
                        text = "".join(cell.find("m:is", NS).itertext())
                    else:
                        continue
                    text = " ".join(text.split())
                    header = re.match(r"^(\d{1,2})\s+([^0-9].*)", text)
                    if header and 1 <= int(header[1]) <= 72:
                        parent = int(header[1])
                    if text.lower().startswith(("other rag", "unknown", "raagas of unknown")):
                        parent = None
                    if " - " not in text:
                        if text:
                            previous_name = None
                        continue
                    left, right = text.split(" - ", 1)
                    start = re.search(r"(?<!\S)" + NOTE + r"(?=\s|$)", left)
                    if not start:
                        previous_name = None
                        continue
                    name = left[:start.start()].strip()
                    name = re.sub(r"^\d+\s+", "", name)
                    continuation = not name
                    if continuation:
                        name = previous_name
                    if not name:
                        continue
                    previous_name = name
                    ascent = left[start.start():]

                    def phrase(value):
                        if re.search(r"\bvaries\b", value, re.IGNORECASE):
                            return None
                        matched = re.match(r"^(" + NOTE + r"(?:\s+" + NOTE + r")*)(?=\s*\(|$)", value)
                        return matched[1] if matched else None

                    result.append({
                        "name": name, "parent": parent, "ascent": phrase(ascent),
                        "descent": phrase(right), "sheet": sheet.attrib["name"],
                        "cell": cell.attrib["r"], "raw": text,
                        "continuation": continuation,
                        "isMelakarta": bool(header),
                    })
    return result


if __name__ == "__main__":
    print(json.dumps(read_rows(sys.argv[1]), ensure_ascii=True))
