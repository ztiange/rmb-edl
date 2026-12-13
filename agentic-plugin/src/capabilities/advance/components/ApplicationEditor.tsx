import { formActions, type FormState } from '@agentic-ui/sdk/client'
import registry from '../../../../vendor/advance.ts'
import { saveId, application, type Options, type FieldName } from '../schema.ts'
import { useEditorState } from './editor-state.ts'
import { ApplicationEntry } from './ApplicationEntry.tsx'

export function ApplicationEditor({ data, sessionId, form }: { data: Options, sessionId: string, form: FormState }) {
  const actions = formActions(sessionId, form)
  const { generation } = form
  const { changes, error, saved, busy, store } = useEditorState(sessionId, generation)
  const offer = form.actions.find(a => a.actionId === saveId)
  const proposal = form.proposal?.payload
  const value = (key: FieldName) => changes[key] ?? String(form.draft[key] ?? '')
  const display = (key: FieldName, raw: unknown) =>
    (key === 'costCenter' && data.costCenters.find(c => c.code === raw)?.name) || String(raw || '未填')
  async function run(send: () => Promise<void>) {
    if (store.get().busy) return
    store.update({ busy: true, error: '', generation, changes, saved: undefined })
    try { await send() }
    catch (e) { store.update({ error: e instanceof Error ? e.message : '操作未完成，请查询申请列表核对。' }) }
    finally { store.update({ busy: false }) }
  }
  async function settle(outcome: 'accepted' | 'dismissed') {
    await actions.settle(outcome)
    if (outcome === 'accepted') store.update({ changes: Object.fromEntries(
      Object.entries(changes).filter(([key]) => !Object.hasOwn(proposal ?? {}, key))) })
  }
  async function save() {
    if (!offer || proposal) return
    for (const field of registry.fields) {
      if (field.required && !value(field.key).trim()) throw Error('请填写' + field.label)
    }
    if (!data.costCenters.some(c => c.code === value('costCenter'))) throw Error('请重新选择费用归属')
    const material = Object.fromEntries(offer.writable.map(k => [k, value(k as FieldName).trim()]))
    const { result } = await actions.submit(offer.actionId, material)
    if (result.state !== 'committed') throw Error(result.reason || '未能确认保存结果，请先查询申请列表。')
    store.update({ saved: application.parse(result.data), changes: {} })
  }
  if (saved && !proposal && !Object.keys(form.draft).length) return <section role="status">
    <strong>已保存业务草稿，尚未提交审批</strong><ApplicationEntry item={saved}/>
    <p>请到系统待办中提交审批。</p>
    <button type="button" className="secondary" onClick={() => store.update({ saved: undefined })}>再建一笔</button>
  </section>
  return <>
    <section>
      <div className="line"><b>{data.employeeName}</b><span>收款账户　{data.accountSuffix ?? '未配置'}</span></div>
      <small>单笔上限　{data.singleLimit ? data.singleLimit + ' 元' : '未提供'}</small>
    </section>
    {!offer && <p role="alert">当前仅可查看，未获得保存草稿权限。</p>}
    <fieldset disabled={busy || !offer}>
      {proposal && <section><strong>助手建议</strong>
        {registry.fields.filter(f => f.key in proposal).map(({ key, label }) =>
          <div key={key}>{label}　{display(key, value(key))} → <b>{display(key, proposal[key])}</b></div>)}
        <small>采用将替换以上字段的当前输入，不会保存业务草稿。</small>
        <footer>
          <button type="button" onClick={() => run(() => settle('accepted'))}>采用并填入</button>
          <button type="button" className="secondary" onClick={() => run(() => settle('dismissed'))}>忽略</button>
        </footer>
      </section>}
      {registry.fields.map(f => {
        const key = f.key
        const props = { name: key, value: value(key), required: f.required,
          disabled: !form.writable.includes(key),
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
            store.update({ generation, changes: { ...changes, [key]: e.target.value }, saved: undefined }) }
        return <label key={key}>{f.label}{f.kind === 'decimal' && '（元）'}
          {f.kind === 'select' ? <select {...props}>
            <option value="">请选择费用归属</option>
            {data.costCenters.map(c => <option key={c.code} value={c.code}>{c.name} · {c.code}</option>)}
          </select> : <input {...props} placeholder={f.placeholder} maxLength={'maxLength' in f ? f.maxLength : undefined}
            inputMode={f.kind === 'decimal' ? 'decimal' : 'text'}/>}
        </label>
      })}
      <p><small>{registry.note}</small></p>
      <footer><button type="button" disabled={!offer || !!proposal} onClick={() => run(save)}>
        {busy ? '处理中…' : offer?.label ?? '保存业务草稿'}</button></footer>
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </>
}
