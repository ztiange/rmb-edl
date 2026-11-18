#!/usr/bin/env python3
"""Render the reviewable UML sources locally into SVG and a standalone atlas."""
from pathlib import Path
import html
import os
import re
import shutil
import subprocess
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent
MODULES = ROOT.parent / "modules"
SOURCES = sorted(
    list(ROOT.glob("[0-9]*.puml")) + list(MODULES.glob("*/uml/[0-9]*.puml")),
    key=lambda path: path.name,
)


def main():
    if not shutil.which("plantuml"):
        raise SystemExit("PlantUML is required on PATH (with Java and Graphviz).")
    # Each diagram renders next to its source; drop stale SVGs per directory first.
    for directory in {path.parent for path in SOURCES}:
        for generated in directory.glob("*.svg"):
            generated.unlink()
    subprocess.run(
        ["plantuml", "-charset", "UTF-8", "-failfast2", "-tsvg"]
        + [str(path) for path in SOURCES], check=True,
        env=dict(os.environ, PLANTUML_INCLUDE_PATH=str(ROOT)),
    )
    cards, nav = [], []
    for source in SOURCES:
        title = next(line.removeprefix("title ") for line in source.read_text().splitlines()
                     if line.startswith("title "))
        path = source.with_suffix(".svg")
        svg = path.read_text()
        tree = ET.fromstring(svg)
        if "Syntax Error" in "".join(tree.itertext()):
            raise RuntimeError(f"UML syntax error: {source}")
        # Source comments stay in the .puml files; avoid duplicate embedded source.
        svg = re.sub(r"<!--.*?-->", "", svg, flags=re.S)
        svg = svg[svg.index("<svg"):]
        root_end = svg.index(">")
        root_tag = re.sub(r'\s(?:height|style)="[^"]*"', "", svg[:root_end])
        root_tag = root_tag.replace('preserveAspectRatio="none"', 'preserveAspectRatio="xMidYMid meet"')
        svg = root_tag + svg[root_end:]
        # Preserve the original viewBox and make each SVG scale to its panel.
        svg = re.sub(r'<svg\b', '<svg class="diagram"', svg, count=1)
        escaped = html.escape(title)
        nav.append(f'<a href="#{source.stem}">{escaped}</a>')
        cards.append(f'<section id="{source.stem}"><h2>{escaped}</h2>'
                     f'<div class="canvas">{svg}</div></section>')
    document = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>报销领域 · UML 概念模型</title>
<style>
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:#eef2f6;color:#172c44;font:16px/1.7 -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif}
header{padding:40px 6vw 24px;background:#142d49;color:#fff}h1{margin:0;font-size:32px}header p{max-width:850px;color:#c9daeb}
nav{display:flex;gap:8px;flex-wrap:wrap;padding:20px 6vw}nav a{font-size:13px;text-decoration:none;border:1px solid #c8d5e2;border-radius:6px;background:#fff;padding:7px 12px;color:#264d73}
main{padding:0 4vw 40px}section{background:#fff;border:1px solid #d5dfe9;border-radius:12px;margin:20px 0;padding:20px;scroll-margin-top:20px}h2{font-size:19px;margin:0 0 16px}
.canvas{overflow:auto;text-align:center}.diagram{max-width:100%;height:auto;min-width:600px}footer{padding:0 6vw 32px;color:#52647a}
@media print{body{background:white}nav{display:none}section{break-before:page;border:0}.diagram{min-width:0}header{background:white;color:black}header p{color:black}}
</style>
<header><h1>报销领域 · UML 概念模型</h1><p>2026-11-17 · 设计提案。六个核心业务模块及一个支持模块，十九张视图。依据已确认需求组织概念、关系、重要属性与职责；业务依据与待决事项维护在设计说明和需求用例中。</p><p>阅读顺序：模块 → 类关系 → 生命周期 → 引用集成。灰色类为跨模块引用；模块不预设部署或聚合边界。</p></header>
""" + "<nav>" + "".join(nav) + "</nav><main>" + "".join(cards) + "</main><footer>模型源文件按模块存放于 ../modules/NN-模块名/uml/，需求追溯、设计取舍与待决项见 README.md。全部图形已内嵌，可离线浏览。</footer></html>"
    (ROOT / "index.html").write_text(document)
    # Check local file links, leaving fragment validity to source-document review.
    for target in re.findall(r"\]\(([^)]+)\)", (ROOT / "README.md").read_text()):
        if "://" not in target:
            local = target.split("#", 1)[0]
            if local and not (ROOT / local).exists():
                raise RuntimeError(f"Broken local link: {target}")
    print(f"Rendered and parsed {len(SOURCES)} UML diagrams; local README links valid.")
    print(ROOT / "index.html")


if __name__ == "__main__":
    main()