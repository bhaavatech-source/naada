import tempfile
import runpy
import json
import unittest
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

read_rows = runpy.run_path(str(Path(__file__).with_name("read-janya-workbook.py")))["read_rows"]


class WorkbookTests(unittest.TestCase):
    def test_scales_alternates_and_ambiguity(self):
        cells = [
            ("C1", "28 Parent S R2 G3 M1 P D2 N2 S - S N2 D2 P M1 G3 R2 S"),
            ("C2", "Example S R2 M1 P S - S P M1 R2 S"),
            ("C3", "S R2 P S - S P R2 S"),
            ("CA4", "WrongColumn S P S - S P S"),
            ("C5", "Unspecified S R M P S - S P M R S"),
            ("C6", "Variable S P S - S P S (varies)"),
            ("C7", "29 Next parent"),
            ("C8", "S P S - S P S"),
            ("C9", "NewName S G3 P S - S P G3 S"),
            ("C10", "Other ragas"),
            ("C11", "Unknown S P S - S P S"),
        ]
        sheet = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
        for index, (cell, text) in enumerate(cells, 1):
            sheet += f'<row r="{index}"><c r="{cell}" t="inlineStr"><is><t>{escape(text)}</t></is></c></row>'
        sheet += "</sheetData></worksheet>"
        with tempfile.TemporaryDirectory() as directory:
            filename = Path(directory) / "reference.xlsx"
            with zipfile.ZipFile(filename, "w") as archive:
                archive.writestr("xl/workbook.xml", '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Reference" sheetId="1" r:id="rId1"/></sheets></workbook>')
                archive.writestr("xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>')
                archive.writestr("xl/worksheets/sheet1.xml", sheet)
            rows = read_rows(filename)
        self.assertTrue(rows[0]["isMelakarta"])
        self.assertEqual(rows[1]["parent"], 28)
        self.assertEqual(rows[2]["name"], "Example")
        self.assertTrue(rows[2]["continuation"])
        self.assertEqual(rows[2]["cell"], "C3")
        self.assertEqual(rows[2]["sheet"], "Reference")
        self.assertFalse(any(row["name"] == "WrongColumn" for row in rows))
        self.assertIsNone(next(row for row in rows if row["name"] == "Unspecified")["ascent"])
        self.assertIsNone(next(row for row in rows if row["name"] == "Variable")["descent"])
        self.assertFalse(any(row["cell"] == "C8" for row in rows))
        self.assertEqual(next(row for row in rows if row["name"] == "NewName")["parent"], 29)
        self.assertIsNone(rows[-1]["parent"])

    def test_actual_workbook_reference(self):
        rows = read_rows(Path(__file__).resolve().parents[1] / "src" / "data" / "Janya_list.xlsx")
        vegavahini = next(row for row in rows if row["cell"] == "C263")
        self.assertEqual(vegavahini["name"], "vEgavaahini")
        self.assertEqual(vegavahini["ascent"], "S R1 G3 M1 D2 N2 D2 S")
        self.assertEqual(vegavahini["descent"], "S N2 D2 P M1 G3 R1 S")
        alternate = next(row for row in rows if row["cell"] == "C1032")
        self.assertEqual(alternate["name"], "hamsanaadam")
        self.assertTrue(alternate["continuation"])
        self.assertEqual(alternate["ascent"], "S R2 M2 P N3 S")

    def test_every_workbook_release_matches_cited_cell(self):
        root = Path(__file__).resolve().parents[1]
        rows = {(row["sheet"], row["cell"]): row for row in read_rows(root / "src" / "data" / "Janya_list.xlsx")}
        manifest = json.loads((root / "src" / "data" / "janya-pdf-review.json").read_text(encoding="utf-8"))
        decisions = [row for row in manifest["decisions"] if row["status"] == "EXCEL_SCALE_VERIFIED"]
        self.assertEqual(len(decisions), 142)
        for decision in decisions:
            with self.subTest(raga=decision["name"]):
                evidence = decision["evidence"]
                reference = rows[(evidence["sheet"], evidence["cell"])]
                self.assertEqual(evidence["raw"], reference["raw"])
                self.assertEqual(evidence["referenceName"], reference["name"])
                self.assertEqual(decision["parent"], reference["parent"])
                for direction in ("ascent", "descent"):
                    written = decision[direction].replace("Ṡ", "S").replace("'", "").replace(",", "")
                    self.assertEqual(written, reference[direction])


if __name__ == "__main__":
    unittest.main()
