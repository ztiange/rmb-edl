"""工作区文档提取器：把 xlsx / pdf / docx / pptx 读成纯文本。

由 host 的 `rmb_read_file` 工具通过 `ctx.subprocess` 直接以 argv 调用（没有 shell 层），
参数是 `<format> <绝对路径> <JSON 选项>`，结果以**单个 JSON 对象**写到 stdout：

    {"ok": true, "format": "pdf", "text": "...", "meta": {...}, "truncated": false, "notes": [...]}
    {"ok": false, "code": "doc-parse-failed", "message": "..."}

依赖随 DSH 运行时自带的 python 包（openpyxl / pypdf / python-docx / python-pptx）；
缺包时如实报 `doc-runtime-missing`，不假装读到了内容。
"""

import json
import sys

MAX_COLUMNS = 40


def fail(code, message):
    return {"ok": False, "code": code, "message": message}


def clip(text, max_chars):
    if max_chars is None or len(text) <= max_chars:
        return text, False
    return text[:max_chars], True


def read_xlsx(path, opts):
    from openpyxl import load_workbook

    workbook = load_workbook(path, read_only=True, data_only=True)
    try:
        names = list(workbook.sheetnames)
        if not names:
            return fail("doc-parse-failed", "工作簿里没有任何工作表")
        wanted = opts.get("sheet")
        if wanted is None or wanted == "":
            chosen = names[0]
        elif wanted in names:
            chosen = wanted
        elif wanted.isdigit() and int(wanted) < len(names):
            chosen = names[int(wanted)]
        else:
            return fail(
                "sheet-not-found",
                "工作表 %s 不存在；本文件的工作表：%s" % (wanted, "、".join(names)),
            )
        sheet = workbook[chosen]
        max_rows = opts.get("maxRows")
        lines = []
        rows = 0
        truncated_rows = False
        truncated_cols = False
        for row in sheet.iter_rows(values_only=True):
            if max_rows is not None and rows >= max_rows:
                truncated_rows = True
                break
            cells = row[:MAX_COLUMNS]
            if len(row) > MAX_COLUMNS:
                truncated_cols = True
            values = ["" if cell is None else str(cell) for cell in cells]
            if not any(value.strip() for value in values):
                continue
            lines.append("\t".join(values).rstrip())
            rows += 1
        text, truncated_text = clip("\n".join(lines), opts.get("maxChars"))
        notes = ["公式单元格取的是文件里缓存的计算结果；没有缓存的公式读出来是空。"]
        if truncated_rows:
            notes.append("只读了前 %d 行，更早之外还有数据。" % max_rows)
        if truncated_cols:
            notes.append("每行最多读前 %d 列，其余列未读。" % MAX_COLUMNS)
        return {
            "ok": True,
            "format": "xlsx",
            "text": text,
            "meta": {
                "sheets": names,
                "sheet": chosen,
                "rows": rows,
                "truncatedRows": truncated_rows,
                "truncatedColumns": truncated_cols,
            },
            "truncated": truncated_text or truncated_rows or truncated_cols,
            "notes": notes,
        }
    finally:
        workbook.close()


def parse_pages(spec, total):
    if spec is None or spec == "":
        return 1, total
    parts = spec.split("-")
    if len(parts) == 1 and parts[0].isdigit():
        first = last = int(parts[0])
    elif len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
        first, last = int(parts[0]), int(parts[1])
    else:
        return None
    if first < 1 or last < first or last > total:
        return None
    return first, last


def read_pdf(path, opts):
    from pypdf import PdfReader

    reader = PdfReader(path)
    total = len(reader.pages)
    if total == 0:
        return fail("doc-parse-failed", "PDF 没有任何页")
    span = parse_pages(opts.get("pages"), total)
    if span is None:
        return fail("bad-pages", "页范围 %s 不合法（本文件共 %d 页，页码从 1 开始）" % (opts.get("pages"), total))
    first, last = span
    blocks = []
    extracted = 0
    for number in range(first, last + 1):
        try:
            page_text = reader.pages[number - 1].extract_text() or ""
        except Exception as error:  # 单页抽取失败不该让整份文件读不出来
            page_text = "（这一页抽取失败：%s）" % error
        extracted += len(page_text.strip())
        blocks.append("--- 第 %d 页 ---\n%s" % (number, page_text.strip()))
    text, truncated_text = clip("\n\n".join(blocks), opts.get("maxChars"))
    notes = []
    if extracted == 0:
        notes.append(
            "没有提取到任何文字：这份 PDF 很可能是扫描件或纯图片。"
            "请用 read_image 查看页面图片，或由员工人工核对；不要据此声称文件里没有内容。"
        )
    return {
        "ok": True,
        "format": "pdf",
        "text": text,
        "meta": {"pages": total, "from": first, "to": last},
        "truncated": truncated_text,
        "notes": notes,
    }


def read_docx(path, opts):
    import docx

    document = docx.Document(path)
    blocks = []
    paragraphs = 0
    for paragraph in document.paragraphs:
        text = paragraph.text.strip()
        if text:
            blocks.append(text)
            paragraphs += 1
    tables = 0
    for table in document.tables:
        tables += 1
        rows = []
        for row in table.rows:
            rows.append("\t".join(cell.text.strip() for cell in row.cells))
        blocks.append("--- 表格 %d ---\n%s" % (tables, "\n".join(rows)))
    text, truncated = clip("\n\n".join(blocks), opts.get("maxChars"))
    return {
        "ok": True,
        "format": "docx",
        "text": text,
        "meta": {"paragraphs": paragraphs, "tables": tables},
        "truncated": truncated,
        "notes": ["表格集中排在正文段落之后，与原文的穿插顺序可能不一致。"],
    }


def read_pptx(path, opts):
    from pptx import Presentation

    presentation = Presentation(path)
    blocks = []
    slides = 0
    for index, slide in enumerate(presentation.slides, start=1):
        slides += 1
        texts = []
        for shape in slide.shapes:
            if shape.has_text_frame:
                value = shape.text_frame.text.strip()
                if value:
                    texts.append(value)
        blocks.append("--- 第 %d 页 ---\n%s" % (index, "\n".join(texts)))
    text, truncated = clip("\n\n".join(blocks), opts.get("maxChars"))
    return {
        "ok": True,
        "format": "pptx",
        "text": text,
        "meta": {"slides": slides},
        "truncated": truncated,
        "notes": ["只读文本框里的文字；图片、图表与备注未读。"],
    }


READERS = {
    "xlsx": read_xlsx,
    "pdf": read_pdf,
    "docx": read_docx,
    "pptx": read_pptx,
}


def main(argv):
    if len(argv) != 4:
        print(json.dumps(fail("doc-parse-failed", "用法：documents.py <format> <path> <options-json>")))
        return 0
    fmt, path, raw_opts = argv[1], argv[2], argv[3]
    reader = READERS.get(fmt)
    if reader is None:
        print(json.dumps(fail("unsupported-format", "不支持的格式：%s" % fmt)))
        return 0
    try:
        opts = json.loads(raw_opts) if raw_opts else {}
    except ValueError as error:
        print(json.dumps(fail("doc-parse-failed", "选项不是合法 JSON：%s" % error)))
        return 0
    try:
        result = reader(path, opts)
    except ImportError as error:
        result = fail(
            "doc-runtime-missing",
            "文档解析运行时缺包（%s）。请把 RMB_DOC_PYTHON 指向带 openpyxl / pypdf / "
            "python-docx / python-pptx 的 python3。" % error,
        )
    except Exception as error:  # 文件损坏、加密等一律如实报出，不编内容
        result = fail("doc-parse-failed", "%s: %s" % (type(error).__name__, error))
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
