#!/usr/bin/env python3
"""生成本轮手工测试的银行流水 xlsx（页面通道「流水导入」上传格式）。

格式与 BankStatementExcelParser 对齐：
  抬头：账号 | 98990078801700003226，账户名称 | 示例公司
  表头：交易日期 交易时间 借方金额 贷方金额 对方账号 对方户名 交易流水号 记录状态 摘要
  借方有值 → payment，贷方有值 → refund；记录状态「正常」才算成功流水。

用法：
  python3 生成流水.py                     # 默认基准日 20261209，输出到本目录 data/
  python3 生成流水.py --date 20261210     # 隔天重跑时改这里
  python3 生成流水.py --invoice 4000      # 换放款金额（默认 4000）
  python3 生成流水.py --refund 3177.60    # 换退款金额（默认 3177.60）
  python3 生成流水.py --out /tmp/xlsx

日期必须等于业务安排的 matchingDate：放款看审批通过当天，退款看发起结清当天。
隔天重跑不重出文件，候选池为空、匹配必然失败——不是实现缺陷。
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
    parser.add_argument("--date", default="20261209", help="交易日期，YYYYMMDD（默认 20261209）")
    parser.add_argument("--invoice", default="4000", help="放款金额（借方）")
    parser.add_argument("--refund", default="3177.60", help="退款金额（贷方）")
    parser.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "data"),
                        help="输出目录（默认本目录 data/）")
    args = parser.parse_args()

    if len(args.date) != 8 or not args.date.isdigit():
        raise SystemExit("--date 需要 8 位数字，如 20261209")

    os.makedirs(args.out, exist_ok=True)
    amount = str(args.invoice)
    refund = str(args.refund)
    fixtures = [
        (f"放款{amount}.xlsx", "101500", amount, None,
         f"WALK-ADV-{amount.replace('.', '')}", "备用金放款"),
        (f"退款{refund}.xlsx", "164500", None, refund,
         f"WALK-ADV-REF-{refund.replace('.', '')}", "备用金退款"),
    ]
    for name, time, debit, credit, bank_ref, memo in fixtures:
        path = os.path.join(args.out, name)
        build(path, args.date, time, debit, credit, bank_ref, memo)
        print(path)


if __name__ == "__main__":
    main()
