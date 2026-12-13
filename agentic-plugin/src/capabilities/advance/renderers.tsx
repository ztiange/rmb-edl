import { defineRenderer } from '@agentic-ui/sdk/client'
import registry from '../../../vendor/advance.ts'
import { BusinessPanel } from '../../components/BusinessPanel.tsx'
import { ApplicationEntry } from './components/ApplicationEntry.tsx'
import { ApplicationEditor } from './components/ApplicationEditor.tsx'
import { options, applications, application } from './schema.ts'

const { create, list, detail } = registry
export const advanceRenderers = [
  defineRenderer({
    id: create.id, schema: options,
    examples: [{ surfaceId: create.id, say: '帮我新建一笔备用金申请', args: {} }],
    component: ({ data, sessionId, form }) => <BusinessPanel section="备用金" className="rmb-advance" title={create.title}>
      {form && <ApplicationEditor key={sessionId} data={data} sessionId={sessionId} form={form}/>}
    </BusinessPanel>,
  }),
  defineRenderer({
    id: list.id, schema: applications,
    examples: [{ surfaceId: list.id, queryTool: 'rmb_applications', say: '打开我的备用金申请列表', args: {} }],
    component: ({ data }) => <BusinessPanel section="备用金" className="rmb-advance" title={list.title}>
      {data.items.length ? data.items.map(item => <ApplicationEntry key={item.id} item={item}/>) : <p>本页没有申请。</p>}
      <small>第 {data.page + 1} 页　{data.hasMore && '可在会话中要求查看下一页'}</small>
    </BusinessPanel>,
  }),
  defineRenderer({
    id: detail.id, schema: application,
    component: ({ data }) => <BusinessPanel section="备用金" className="rmb-advance" title={detail.title}><ApplicationEntry item={data}/></BusinessPanel>,
  }),
]
