// @ts-check
/**
 * Hello World 的最小界面登记：两个面、零草稿、零落锤。
 *
 * 「登记是唯一来源」在这个例子里看得最清楚：下面这一段同时派生出
 *
 * - 模型看到的工具 `greet_ui_hello_world` / `greet_ui_hello_person`（名字、意图、参数 schema）；
 * - host 对入参的校验（`required` 由 host 兜，缺了就 400，不靠模型自觉）；
 * - 提示词里那一行「有这个面，能不能落锤不归你管」。
 *
 * 两个面的差别只在**有没有参数**：`hello.world` 零参数，`hello.person` 要一个人名。
 * 参数不是界面自己编的——它由模型从用户那句话里取出，随工具入参进 host 校验，
 * 再交给适配器决定界面显示什么。
 *
 * 想加一个面就只改这里，不在别处写第二份形状。
 *
 * @type {import('../../src/registry.mjs').Surface[]}
 */
export const SURFACES = [
  {
    id: 'hello.world',
    title: 'Hello, world',
    intent: '把一句话转给 UI：界面上只显示 Hello, world，用来验证「会话能打开界面」这条链路。',
    kind: 'view',
    scope: 'page',
    params: [],
    draft: null,
    lands: '只读一面：没有任何落锤动作',
  },
  {
    id: 'hello.person',
    title: '跟某人打个招呼',
    intent:
      '把「Hello，<姓名>」这面转给 workspace：姓名从用户这句话里取，界面只显示问候语；用来验证「面能带参数」。',
    kind: 'view',
    scope: 'page',
    params: [
      {
        name: 'name',
        type: 'string',
        description: '要打招呼的人名，从用户这句话里原样取（例如「张三」）。用户没提人名就别猜。',
        required: true,
        maxLength: 20,
      },
    ],
    draft: null,
    lands: '只读一面：没有任何落锤动作',
  },
]
