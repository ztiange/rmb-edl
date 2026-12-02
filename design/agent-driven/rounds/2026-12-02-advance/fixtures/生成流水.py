#!/usr/bin/env python3
"""生成本轮备用金测试的银行流水 xlsx（页面通道 8081 上传格式）。

格式与 app/web/server/.../BankStatementExcelParser 对齐：
  抬头：账号 | 9899…，账户名称 | 示例公司
  表头：交易日期 交易时间 借方金额 贷方金额 对方账号 对方户名 交易流水号 记录状态 摘要
  借方有值 → payment，贷方有值 → refund；记录状态「正常」才算成功流水。

用法：
  python3 生成流水.py                     # 默认基准日 20261202
  python3 生成流水.py --date 20261205     # 实际跑的那天不是 12-02 时改这里
  python3 生成流水.py --out /tmp/xlsx     # 换个输出目录

为什么日期要能改：模型的匹配条件是「流水自然日 == 安排的 matchingDate」。
放款安排的基准日是审批通过当天，退款安排的基准日是发起结清当天。
隔天重跑必须重出文件，否则候选池为空、匹配必然失败（不是实现缺陷）。
"""

import argparse
import os
from openpyxl import Workbook

ACCOUNT_NO = "98990078801700003226"
ACCOUNT_NAME = "示例公司"
COUNTERPARTY_ACCOUNT = "6222 0202 0000 1234"
COUNTERPARTY_NAME = "张三"

HEADER = ["交易日期", "交易时间", "借方金额", "贷方金额", "对方账号", "对方户名",
          "交易流水号", "记录状态", "摘要"]

# (文件名, 交易时间, 借方, 贷方, 交易流水号, 摘要)
FIXTURES = [
    ("放款错额3400.xlsx", "101400", "3400", None, "WALK-ADV-3400", "备用金放款（错额）"),
    ("放款3500.xlsx", "101500", "3500", None, "WALK-ADV-3500", "备用金放款"),
    ("退款200.xlsx", "163000", None, "200", "WALK-ADV-REF-200", "备用金退款"),
]


def build(path, date, time, debit, credit, bank_ref, memo):
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "流水"
    sheet.append(["账号", ACCOUNT_NO])
    sheet.append(["账户名称", ACCOUNT_NAME])
    sheet.append(HEADER)
    sheet.append([date, time, debit, credit, COUNTERPARTY_ACCOUNT,
                  COUNTERPARTY_NAME, bank_ref, "正常", memo])
    workbook.save(path)


def main():
    parser = argparse.ArgumentParser(description="生成备用金测试流水 xlsx")
    parser.add_argument("--date", default="20261202", help="交易日期，YYYYMMDD（默认 20261202）")
    parser.add_argument("--out", default=os.path.dirname(os.path.abspath(__file__)),
                        help="输出目录（默认脚本所在目录）")
    args = parser.parse_args()

    if len(args.date) != 8 or not args.date.isdigit():
        raise SystemExit("--date 需要 8 位数字，如 20261202")

    os.makedirs(args.out, exist_ok=True)
    for name, time, debit, credit, bank_ref, memo in FIXTURES:
        path = os.path.join(args.out, name)
        build(path, args.date, time, debit, credit, bank_ref, memo)
        print(f"已生成 {path}")


if __name__ == "__main__":
    main()
