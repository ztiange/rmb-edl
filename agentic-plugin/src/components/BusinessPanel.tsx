import type { ReactNode } from 'react'

const styles = `
.rmb-business-panel{font:14px/1.6 system-ui,sans-serif;background:#fff;color:#1b3441;border:1px solid #dae4e6;border-radius:14px;padding:clamp(14px,4%,28px);max-width:650px;margin:12px auto;overflow-wrap:anywhere}
.rmb-business-panel *{box-sizing:border-box}
.rmb-business-panel h2{font-size:21px;margin:3px 0 16px;color:#163743}
.rmb-business-panel small{color:#567079;font-size:13px}
.rmb-business-panel header{color:#08776e;font-weight:600;letter-spacing:.08em;font-size:12px}
.rmb-business-panel section{background:#eff7f6;border-radius:9px;padding:12px 16px;margin:12px 0}
.rmb-business-panel fieldset{border:0;padding:0;margin:0;min-width:0}
.rmb-business-panel label{display:block;font-weight:600;margin-top:15px}
.rmb-business-panel input,.rmb-business-panel select{display:block;width:100%;border:1px solid #bdccce;background:white;color:inherit;border-radius:7px;font:inherit;font-weight:400;padding:10px;margin-top:5px;outline-color:#007369}
.rmb-business-panel button{background:#076b62;color:#fff;border:1px solid #076b62;font:inherit;font-weight:600;border-radius:8px;padding:8px 16px;cursor:pointer}
.rmb-business-panel button:disabled{opacity:.5;cursor:default}
.rmb-business-panel button.secondary{background:white;color:#076b62}
.rmb-business-panel footer{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}
.rmb-business-panel .line{display:flex;gap:12px;justify-content:space-between;flex-wrap:wrap;align-items:baseline}
.rmb-business-panel .entry{border-top:1px solid #dde6e7;padding:14px 0}
.rmb-business-panel strong{color:#076b62;font-variant-numeric:tabular-nums}
.rmb-business-panel [role=alert]{color:#a43218}
.rmb-business-panel .fact-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.rmb-business-panel .fact{border:1px solid #d6e4e3;border-radius:9px;background:#fff;padding:12px}
.rmb-business-panel .fact dt{color:#567079;font-size:12px;font-weight:600}
.rmb-business-panel .fact dd{margin:4px 0 0;font-weight:600}
.rmb-business-panel .fact-table{width:100%;border-collapse:collapse;background:#fff}
.rmb-business-panel .fact-table th,.rmb-business-panel .fact-table td{text-align:left;padding:9px 10px;border-bottom:1px solid #dde6e7;vertical-align:top}
.rmb-business-panel .fact-table th{color:#567079;background:#f7fbfa;font-size:12px;font-weight:600}
.rmb-business-panel .fact-table tr:last-child td{border-bottom:0}
.rmb-business-panel .badge{display:inline-block;border-radius:999px;background:#e5f4f0;color:#076b62;padding:2px 9px;font-size:12px;font-weight:600}
.rmb-business-panel .badge.muted{background:#edf1f1;color:#65767a}
.rmb-business-panel .empty{border:1px dashed #bdccce;border-radius:9px;padding:18px;text-align:center;color:#65767a}
.rmb-business-panel .meta{margin-top:12px}
`
export function BusinessPanel({ section, className, title, children }: {
  section: string, className: string, title: string, children: ReactNode
}) {
  return <article className={`rmb-business-panel ${className}`}><style>{styles}</style>
    <header>报销与资金管理　/　{section}</header><h2>{title}</h2>{children}</article>
}
