"""Export a Markdown PRD to a Word file that Feishu imports with its formatting.

    python export_feishu_docx.py <input.md> <output.docx>

Carried over: headings (real Word headings, so they become the outline in Feishu), tables (header row bold and
shaded), bullet and numbered lists, bold text and web links (clickable). Links to local files keep their text only:
inside Feishu they would point nowhere. A line that ends in two spaces becomes a paragraph of its own.

Anything else (images, HTML, code blocks, quotes, rules, indented or nested content) stops the export with the
line number, so nothing is dropped silently.

Standard library only. In Feishu: 云文档首页 → 上传 → 导入为在线文档 → Word.
"""
from __future__ import annotations

import re
import sys
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
TEXT_WIDTH = 11906 - 2 * 1440          # A4 with one-inch margins, in twentieths of a point
INLINE = re.compile(r"\*\*(?P<bold>.+?)\*\*|\[(?P<label>[^\]]+)\]\((?P<target>[^)\s]+)\)|`(?P<code>[^`]+)`")
LIST_ITEM = re.compile(r"(?:[-*+]|(\d+)[.)]) +(.+)")


class Unsupported(Exception):
    pass


# ---- Markdown → blocks ------------------------------------------------------------------------------------------

def split_row(line: str) -> list[str]:
    body = line[1:]
    if body.endswith("|") and not body.endswith("\\|"):
        body = body[:-1]
    return [cell.strip().replace("\\|", "|") for cell in re.split(r"(?<!\\)\|", body)]


def parse(text: str) -> list[tuple]:
    """("heading", level, text) / ("paragraph", text) / ("list", first number or None, [items]) / ("table", [rows])"""
    lines = text.replace("\r\n", "\n").split("\n")
    blocks: list[tuple] = []
    paragraph: list[str] = []

    def flush() -> None:
        if paragraph:
            joined = paragraph[0]
            for more in paragraph[1:]:  # a wrapped line: a space between Latin words, nothing between Chinese ones
                joined += (" " if joined[-1].isascii() and more[0].isascii() else "") + more
            blocks.append(("paragraph", joined))
            paragraph.clear()

    i = 0
    while i < len(lines):
        raw, line = lines[i], lines[i].strip()
        if not line:
            flush()
            i += 1
            continue
        if (raw[0] in " \t" or line.startswith(("```", "~~~", ">")) or "![" in line or re.search(r"<[A-Za-z/!]", line)
                or re.fullmatch(r"([-*_] ?){3,}", line)):
            raise Unsupported(f"第 {i + 1} 行有这个脚本不会转换的写法：{line[:40]}")
        heading = re.fullmatch(r"(#{1,6}) +(.+)", line)
        if heading:
            flush()
            blocks.append(("heading", len(heading[1]), heading[2]))
            i += 1
        elif line.startswith("|"):
            flush()
            first, rows = i, []
            while i < len(lines) and lines[i].startswith("|"):
                rows.append(split_row(lines[i].strip()))
                i += 1
            if (len(rows) < 2 or len({len(row) for row in rows}) != 1
                    or not all(re.fullmatch(r":?-{3,}:?", cell) for cell in rows[1])):
                raise Unsupported(f"第 {first + 1} 行开始的表格不完整，或各行的列数不一致")
            blocks.append(("table", [rows[0]] + rows[2:]))
        elif LIST_ITEM.fullmatch(line):
            flush()
            ordered = LIST_ITEM.fullmatch(line)[1] is not None
            start, items = (int(LIST_ITEM.fullmatch(line)[1]) if ordered else None), []
            while i < len(lines) and lines[i][:1] not in ("", " ", "\t"):
                item = LIST_ITEM.fullmatch(lines[i].strip())
                if not item or (item[1] is not None) != ordered:
                    break
                items.append(item[2])
                i += 1
            blocks.append(("list", start, items))
        else:
            paragraph.append(line)
            if raw.endswith("  "):  # Markdown hard break
                flush()
            i += 1
    flush()
    return blocks


def inline(text: str, bold: bool = False) -> list[tuple]:
    """Text → runs of (text, bold, link target or None, code)."""
    runs, position = [], 0
    for match in INLINE.finditer(text):
        if match.start() > position:
            runs.append((text[position:match.start()], bold, None, False))
        if match["bold"] is not None:
            runs += inline(match["bold"], True)
        elif match["label"] is not None:
            runs.append((match["label"], bold, match["target"], False))
        else:
            runs.append((match["code"], bold, None, True))
        position = match.end()
    if position < len(text):
        runs.append((text[position:], bold, None, False))
    return runs


def shown_width(text: str) -> int:
    """Width of a cell as displayed (a Chinese character counts as two), without link targets and markers."""
    return sum(2 if ord(ch) > 0x2E7F else 1 for run in inline(text) for ch in run[0])


def column_widths(rows: list[list[str]]) -> list[int]:
    """Short columns (codes, priorities, names) get what one line needs; the others share the rest by how much they hold."""
    natural = [max(shown_width(row[c]) for row in rows) * 105 + 280 for c in range(len(rows[0]))]  # one line of 9.5 pt text
    share = [min(width, 5000) if width > 1600 else 0 for width in natural]                         # 0: short, keeps its line
    rest = TEXT_WIDTH - sum(width for width, part in zip(natural, share) if not part)
    if sum(natural) <= TEXT_WIDTH or not any(share) or rest < 1200 * sum(1 for part in share if part):
        capped = [min(width, 5000) for width in natural]
        widths = [width * TEXT_WIDTH // sum(capped) for width in capped]
    else:
        widths = [rest * part // sum(share) if part else width for width, part in zip(natural, share)]
    widths[widths.index(max(widths))] += TEXT_WIDTH - sum(widths)
    return widths


# ---- blocks → WordprocessingML ----------------------------------------------------------------------------------

class Builder:
    def __init__(self) -> None:
        self.body: list[str] = []
        self.links: dict[str, str] = {}      # web address → relationship id
        self.numbered: list[int] = []        # first number of each numbered list; its numId is its position + 2
        self.count = {"标题": 0, "表格": 0, "列表项": 0, "网页链接": 0, "本地链接（只保留文字）": 0}

    def runs(self, text: str, bold: bool = False) -> str:
        out = []
        for chunk, strong, target, code in inline(text, bold):
            web = bool(target) and re.match(r"https?://", target) is not None
            if target:
                self.count["网页链接" if web else "本地链接（只保留文字）"] += 1
            props = ('<w:rStyle w:val="Hyperlink"/>' if web else "") \
                + ('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' if code else "") \
                + ("<w:b/><w:bCs/>" if strong else "")
            run = f'<w:r>{f"<w:rPr>{props}</w:rPr>" if props else ""}<w:t xml:space="preserve">{escape(chunk)}</w:t></w:r>'
            if web:
                rid = self.links.setdefault(target, f"rId{len(self.links) + 4}")
                run = f'<w:hyperlink r:id="{rid}" w:history="1">{run}</w:hyperlink>'
            out.append(run)
        return "".join(out)

    def paragraph(self, text: str, style: str | None = None, num: int | None = None, bold: bool = False) -> str:
        props = (f'<w:pStyle w:val="{style}"/>' if style else "") \
            + (f'<w:numPr><w:ilvl w:val="0"/><w:numId w:val="{num}"/></w:numPr>' if num else "")
        return f'<w:p>{f"<w:pPr>{props}</w:pPr>" if props else ""}{self.runs(text, bold)}</w:p>'

    def table(self, rows: list[list[str]]) -> str:
        widths = column_widths(rows)
        out = [f'<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="{TEXT_WIDTH}" w:type="dxa"/>'
               '<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>',
               "".join(f'<w:gridCol w:w="{width}"/>' for width in widths), "</w:tblGrid>"]
        for index, row in enumerate(rows):
            header = index == 0
            out.append("<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>" if header else "<w:tr>")
            shade = '<w:shd w:val="clear" w:color="auto" w:fill="EEF0F3"/>' if header else ""
            for width, cell in zip(widths, row):
                out.append(f'<w:tc><w:tcPr><w:tcW w:w="{width}" w:type="dxa"/>{shade}</w:tcPr>'
                           f'{self.paragraph(cell, bold=header)}</w:tc>')
            out.append("</w:tr>")
        return "".join(out) + "</w:tbl>"

    def add(self, blocks: list[tuple]) -> None:
        previous = None
        for block in blocks:
            kind = block[0]
            if kind == "heading":
                self.count["标题"] += 1
                self.body.append(self.paragraph(block[2], f"Heading{block[1]}"))
            elif kind == "paragraph":
                self.body.append(self.paragraph(block[1]))
            elif kind == "list":
                if block[1] is None:
                    num = 1
                else:
                    self.numbered.append(block[1])
                    num = len(self.numbered) + 1
                self.count["列表项"] += len(block[2])
                self.body += [self.paragraph(item, "ListParagraph", num) for item in block[2]]
            else:
                if previous == "table":
                    self.body.append("<w:p/>")  # two tables that touch would be merged into one
                self.count["表格"] += 1
                self.body.append(self.table(block[1]))
            previous = kind
        if previous == "table":
            self.body.append("<w:p/>")  # a document cannot end on a table

    def parts(self) -> dict[str, str]:
        rel = lambda rid, kind, target, extra="": f'<Relationship Id="{rid}" Type="{R}/{kind}" Target={quoteattr(target)}{extra}/>'
        document_rels = [rel("rId1", "styles", "styles.xml"), rel("rId2", "numbering", "numbering.xml"),
                         rel("rId3", "settings", "settings.xml")]
        document_rels += [rel(rid, "hyperlink", url, ' TargetMode="External"') for url, rid in self.links.items()]
        level = ('<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="{}"/><w:lvlText w:val="{}"/><w:lvlJc w:val="left"/>'
                 '<w:pPr><w:ind w:left="420" w:hanging="300"/></w:pPr></w:lvl>')
        numbering = [f'<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>{level.format("bullet", "•")}</w:abstractNum>',
                     f'<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>{level.format("decimal", "%1.")}</w:abstractNum>',
                     '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>']
        numbering += [f'<w:num w:numId="{index + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0">'
                      f'<w:startOverride w:val="{start}"/></w:lvlOverride></w:num>' for index, start in enumerate(self.numbered)]
        word = "application/vnd.openxmlformats-officedocument.wordprocessingml"
        package = "http://schemas.openxmlformats.org/package/2006"
        return {
            "[Content_Types].xml": XML + f'<Types xmlns="{package}/content-types">'
            f'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            f'<Default Extension="xml" ContentType="application/xml"/>'
            f'<Override PartName="/word/document.xml" ContentType="{word}.document.main+xml"/>'
            f'<Override PartName="/word/styles.xml" ContentType="{word}.styles+xml"/>'
            f'<Override PartName="/word/numbering.xml" ContentType="{word}.numbering+xml"/>'
            f'<Override PartName="/word/settings.xml" ContentType="{word}.settings+xml"/></Types>',
            "_rels/.rels": XML + f'<Relationships xmlns="{package}/relationships">{rel("rId1", "officeDocument", "word/document.xml")}</Relationships>',
            "word/document.xml": XML + f'<w:document {W} xmlns:r="{R}"><w:body>{"".join(self.body)}'
            '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" '
            'w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>',
            # Without this part Word and Feishu never look at styles.xml, and every heading arrives as plain text.
            "word/_rels/document.xml.rels": XML + f'<Relationships xmlns="{package}/relationships">{"".join(document_rels)}</Relationships>',
            "word/styles.xml": XML + f"<w:styles {W}>{STYLES}</w:styles>",
            "word/numbering.xml": XML + f'<w:numbering {W}>{"".join(numbering)}</w:numbering>',
            "word/settings.xml": XML + f'<w:settings {W}><w:compat><w:compatSetting w:name="compatibilityMode" '
            'w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>',
        }


def heading_style(level: int, size: int, before: int, after: int) -> str:
    # The name "heading N" and the outline level are what Word and importers recognise a heading by.
    return (f'<w:style w:type="paragraph" w:styleId="Heading{level}"><w:name w:val="heading {level}"/><w:basedOn w:val="Normal"/>'
            f'<w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/>'
            f'<w:spacing w:before="{before}" w:after="{after}"/><w:outlineLvl w:val="{level - 1}"/></w:pPr>'
            f'<w:rPr><w:b/><w:bCs/><w:sz w:val="{size}"/><w:szCs w:val="{size}"/></w:rPr></w:style>')


BORDER = "".join(f'<w:{side} w:val="single" w:sz="4" w:space="0" w:color="C9CDD4"/>'
                 for side in ("top", "left", "bottom", "right", "insideH", "insideV"))
STYLES = (
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Microsoft YaHei" w:eastAsia="Microsoft YaHei" '
    'w:hAnsi="Microsoft YaHei" w:cs="Microsoft YaHei"/><w:sz w:val="21"/><w:szCs w:val="21"/>'
    '<w:lang w:val="en-US" w:eastAsia="zh-CN" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>'
    '<w:pPrDefault><w:pPr><w:spacing w:before="60" w:after="120" w:line="324" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + heading_style(1, 40, 240, 240) + heading_style(2, 32, 420, 160) + heading_style(3, 26, 320, 120)
    + heading_style(4, 23, 240, 100) + heading_style(5, 21, 200, 80) + heading_style(6, 21, 200, 80) +
    '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/>'
    '<w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>'
    '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/>'
    '<w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/>'
    '<w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
    '<w:style w:type="numbering" w:default="1" w:styleId="NoList"><w:name w:val="No List"/><w:uiPriority w:val="99"/>'
    '<w:semiHidden/><w:unhideWhenUsed/></w:style>'
    '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="39"/>'
    '<w:pPr><w:spacing w:before="20" w:after="20" w:line="280" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr>'
    f'<w:tblPr><w:tblBorders>{BORDER}</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="108" w:type="dxa"/>'
    '<w:bottom w:w="60" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/>'
    '<w:uiPriority w:val="34"/><w:qFormat/><w:pPr><w:spacing w:before="0" w:after="60"/></w:pPr></w:style>'
    '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/>'
    '<w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>'
)


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__)
        return 2
    source, target = Path(argv[0]), Path(argv[1])
    builder = Builder()
    try:
        builder.add(parse(source.read_text(encoding="utf-8-sig")))
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as package:
            for name, content in builder.parts().items():
                package.writestr(name, content)
    except Unsupported as problem:
        print(f"没有导出：{problem}", file=sys.stderr)
        return 1
    except PermissionError:
        print(f"没有导出：{target.name} 正被其他程序打开，请先关闭它，或换一个输出文件名", file=sys.stderr)
        return 1
    print(f"已导出 {target}")
    print("  " + "，".join(f"{name} {number}" for name, number in builder.count.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
