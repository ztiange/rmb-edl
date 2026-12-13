import { defineAction } from '@agentic-ui/sdk'
import { connectEmployee } from '../../services/api.ts'
import { application, fields, saveId } from './schema.ts'
import { advanceMessage, prepare, project } from './service.ts'

export const save = defineAction({
  id: saveId, label: '保存业务草稿',
  inputFrom: values => fields.parse(values),
  executor: {
    input: fields, output: application,
    async execute(input, ctx) {
      if (ctx.actionId !== saveId || !ctx.submissionId?.trim())
        return { state: 'rejected', reason: '无效的保存请求。' }
      let sent = false
      try {
        const connection = await connectEmployee(ctx.actorId)
        const { data, binding } = await prepare(connection)
        if (!data.canSave || binding.targetRef !== ctx.targetRef)
          return { state: 'rejected', reason: '身份或写入权限已变化。' }
        if (binding.revision !== ctx.expectedRevision)
          return { state: 'conflict', reason: '收款资料或费用归属等已变化，请重新核对。' }
        const material = fields.parse(input)
        if (!/^\d+(?:\.\d{1,2})?$/.test(String(material.amount)) || !/[1-9]/.test(String(material.amount)))
          return { state: 'rejected', reason: '金额应为正数，最多两位小数。' }
        if (!data.costCenters.some(c => c.code === material.costCenter))
          return { state: 'rejected', reason: '请从当前可用的费用归属中选择。' }
        sent = true
        const created = await connection.api.createApplication(material, ctx.submissionId)
        return { state: 'committed', data: project(created.application) }
      } catch (error) {
        const reason = advanceMessage(error)
        return { state: 'rejected', reason: sent ? reason + ' 请先查询申请列表核实保存结果，避免重复建单。' : reason }
      }
    },
  },
})
