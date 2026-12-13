import { object, string } from '@agentic-ui/sdk/schema'

type TextField = { key: string, label: string, maxLength?: number, required: boolean }

// 原工作台按字符串传递文本、选择项代码和十进制金额，SDK 用同一份登记生成字段与建议白名单。
export function textForm(specs: readonly TextField[]) {
  const fields = object(Object.fromEntries(specs.map(field => {
    const text = string().describe(field.label)
    const value = field.maxLength === undefined ? text : text.maxLength(field.maxLength)
    return [field.key, field.required ? value.required() : value]
  })))
  return { fields, names: specs.map(field => field.key) }
}
