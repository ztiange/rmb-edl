from PIL import Image, ImageDraw, ImageFont

SRC = "design/step13-review/deck/assets"
FONT = "/System/Library/Fonts/Hiragino Sans GB.ttc"
RED = (214, 40, 78)
WHITE = (255, 255, 255)


def font(size):
    return ImageFont.truetype(FONT, size)


def annotate(name, boxes, text, size=23):
    img = Image.open(f"{SRC}/{name}").convert("RGB")
    w, h = img.size
    canvas = Image.new("RGB", (w, h + 112), WHITE)
    canvas.paste(img, (0, 0))
    d = ImageDraw.Draw(canvas)
    for xy in boxes:
        d.rounded_rectangle(xy, radius=9, outline=RED, width=3)
    f = font(size)
    lines = text.split("\n")
    pad = 14
    bw = max(d.textlength(line, font=f) for line in lines)
    bh = len(lines) * (size + 6)
    d.rounded_rectangle((18, h + 10, 18 + bw + pad * 2, h + 10 + bh + pad), radius=10,
                        fill=WHITE, outline=RED, width=3)
    for i, line in enumerate(lines):
        d.text((18 + pad, h + 10 + pad // 2 + i * (size + 6)), line, font=f, fill=RED)
    canvas.save(f"{SRC}/{name}")


annotate("d-13-s3-submitted.png",
         [(541, 28, 789, 72), (262, 140, 1394, 232)],
         "s3 同成败：一次提交 → 申请生效（编号 1）+ 往来户开立 + 报销单待审批")

annotate("d-17-s4s5-recognized.png",
         [(983, 218, 1040, 250)],
         "p1 → s4/s5 批准即认账：状态「已认账」，报销 800 定格")

annotate("d-24-s8-matched.png",
         [(593, 14, 850, 58), (262, 300, 1394, 390)],
         "s8 匹配成立：净额 800 = 安排 800，安排标记「已匹配」")

annotate("d-26-s9s10-settled-detail.png",
         [(395, 83, 507, 113), (285, 765, 835, 852)],
         "s9/s10 结清：办理记录保留申请编号 1、轮次 1")

annotate("a-27-p1-first-approve-modal.png",
         [(497, 148, 950, 285)],
         "O1 修复后：备用金报销审批可见公务事由与费用归属名")

annotate("a-28-s4-s5-first-recognized.png",
         [(983, 218, 1040, 250)],
         "s5 第一次认账：本张「已结清」，借款留余额 500（V5）")

annotate("a-34-s1-settlement-balance-200.png",
         [(995, 348, 1125, 384)],
         "d2 往来余额 +200 → 员工需退款；方向列被操作列遮挡（O5）")

annotate("a-35-s3-refund-initiate-modal.png",
         [(620, 230, 955, 355)],
         "s8 退款金额＝余额 200；收款方＝公司账户，不可改")

annotate("a-42-s7-refund-matched.png",
         [(608, 14, 832, 58), (262, 300, 1394, 470)],
         "s9 同页两条：放款 1000 付款 / 退款 200 收款，净额均等于安排")

annotate("a-44-s8-application-economically-settled.png",
         [(862, 216, 940, 252)],
         "s10 退款登记后：原备用金申请「经济结清」")

print("annotated 10 images")
